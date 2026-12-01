//! Arrangement playback (Night 13, `docs/NIGHT13_SPEC.md`): a compiled arrangement run
//! on the engine's own onset clock.
//!
//! The host compiles the working arrangement (`frontend/lib/arrangement-player.ts`) into
//! a flat **cue program**: a header, a sorted list of cues and the scene vectors they
//! name, plus the pattern lanes each scene sets. [`Engine::arrangement_load`] checks the
//! whole program and keeps it; [`Engine::arrangement_play`] puts the initial state in
//! place and starts the transport from song step 0. From then on every onset is one
//! arrangement position, counted on and never wrapped with the song, and the cues due on
//! it run inside `process()` through the paths a live performance uses: the one pending
//! scene, the one fill slot, the build slot and Beat Repeat's hold. So a scene, a fill,
//! a Fill into's landing, a Rise and a stutter land on exactly the onset a performer's
//! request would, with the same events, the same order on the onset and the same
//! sound.
//!
//! - **Positions.** The song wraps at 256 steps (or its loop); the arrangement does
//!   not. It starts on song step 0 and every loop is whole bars, so the song's step and
//!   the arrangement's position agree on every bar line and Beat Repeat grid line.
//! - **The initial state** (vector 0, the tempo, swing, loop, Beat Repeat division and
//!   echo latch) is put in place at Play and again at every loop wrap.
//! - **Lanes** move by `std::mem::swap` and every swap is written to a journal. Undoing
//!   the journal in reverse swaps each lane back: the track gets its lanes from before
//!   Play, and every cue gets its own lanes back for the next pass. Nothing is cloned.
//! - **Ending** in any way (the last step, Stop, Restart, Play, Panic, a track load)
//!   undoes the journal and, live, restores the mix, tempo, swing, loop, division and
//!   latch from before Play: playback leaves no trace on the live instrument.
//! - **Live commands are refused** while it plays (reason 12, [`reason::ARRANGEMENT`]).
//!
//! Nothing here allocates on the audio path: the program, its lanes and the journal's
//! full capacity are allocated in the message handlers that load them.

use crate::patterns::{self, LaneData, PatternSet};
use crate::scheduler::{self, event, fill_first, fill_span, reason, walk, Link, SCENE_LEN};
use crate::{gesture, track::Stem, Engine, Voice};

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// Request ids of an arrangement's cues: `ID_BASE + event * 4 + part`. The host's own
/// ids count up from 1, so a host tells the two apart by range.
pub const ID_BASE: u32 = 0x4000_0000;
/// Events an arrangement may have (ids stay under `ID_BASE + 4 * MAX_EVENTS`).
pub const MAX_EVENTS: u32 = 4096;
/// The longest arrangement, in steps: 1024 bars.
pub const MAX_STEPS: u32 = 1024 * 16;
/// The wire format of the program.
pub const VERSION: f64 = 1.0;
/// Numbers in the header: `[version, lengthSteps, bpm, swing, loopBars,
/// repeatDivision, echoLatch, endMode]`.
pub const HEADER_LEN: usize = 8;
/// Numbers per cue: `[at, kind, event, vector, fillIndex, fillLength, arg, accent]`.
pub const CUE_WIDTH: usize = 8;

/// Cue kinds, the second number of each cue.
pub mod cue {
    /// Commit a scene (`vector`, `accent`) and its lanes on this onset.
    pub const SCENE: u8 = 1;
    /// A plain fill (`fillIndex`, `fillLength`) starting on this onset.
    pub const FILL: u8 = 2;
    /// Fill into: the fill starting on this onset and its scene (`vector`, `accent`),
    /// with its lanes, landing on the onset the fill ends.
    pub const FILL_INTO: u8 = 3;
    /// A Rise over `arg` bars to `vector` starting on this onset, its lanes and
    /// `accent` at its landing.
    pub const RISE: u8 = 4;
    /// The fill of a Rise + Fill (`fillIndex`, `fillLength`), on the Rise's last bar,
    /// linked to the Rise of the same `event`.
    pub const RISE_FILL: u8 = 5;
    /// Hold Beat Repeat at division `arg` from this onset.
    pub const REPEAT_ON: u8 = 6;
    /// Let go of it on this onset.
    pub const REPEAT_OFF: u8 = 7;
}

/// The part of an event a request id names.
pub mod part {
    pub const EVENT: u32 = 0;
    pub const FILL: u32 = 1;
    /// A Fill into's scene.
    pub const SCENE: u32 = 2;
}

/// What happens when the last step has played (the header's `endMode`).
pub mod end_mode {
    /// As Stop: release, clear the tails, and restore the state from before Play.
    pub const STOP: u8 = 0;
    /// As `end_score`: release and keep the tails, restore nothing (an offline render).
    pub const TAIL: u8 = 1;
}

/// The request id of `part` of arrangement event `event`.
pub fn request_id(event: u32, part: u32) -> u32 {
    ID_BASE + event * 4 + part
}

/// Whether `id` is one of an arrangement's.
pub fn is_arrangement_id(id: u32) -> bool {
    id >= ID_BASE
}

/// One cue, as loaded.
pub(crate) struct Cue {
    at: u32,
    kind: u8,
    event: u32,
    vector: u32,
    fill_index: u32,
    fill_length: u8,
    arg: u32,
    accent: bool,
    /// The lanes a `SCENE`, `FILL_INTO` or `RISE` sets. Between a swap and its undo this
    /// holds the lanes the track had instead.
    lanes: Option<PatternSet>,
}

/// A loaded program.
pub(crate) struct Program {
    length: u32,
    bpm: f32,
    swing: f32,
    loop_bars: u32,
    division: u8,
    echo: bool,
    end_mode: u8,
    vectors: Vec<[f32; SCENE_LEN]>,
    cues: Vec<Cue>,
}

/// What Play found, put back when it ends.
#[derive(Clone, Copy)]
pub(crate) struct Restore {
    base: [f32; SCENE_LEN],
    bpm: f32,
    swing: f32,
    loop_steps: usize,
    loop_start: usize,
    division: u8,
    echo: bool,
}

/// The player's state.
#[derive(Default)]
pub(crate) struct Player {
    program: Option<Program>,
    /// Playing now.
    pub(crate) active: bool,
    loop_on: bool,
    /// The position of the next onset.
    pos: u32,
    /// The position of the last onset, -1 before the first and when not playing.
    last: i32,
    /// The pass playing, 1 from Play, up by one at each loop wrap.
    pass: u32,
    /// The first cue not yet run this pass.
    next: usize,
    /// Every lane swapped in this pass, `(cue, lane)`, in order. Capacity for every lane
    /// of every cue is reserved when the lanes are loaded.
    journal: Vec<(u32, u8)>,
    restore: Option<Restore>,
    /// A scene cue to commit in this onset's scene step.
    scene_now: Option<u32>,
    /// Lanes waiting for their request to commit: `(request id, cue)`. The scene
    /// committed on this onset, a Fill into's landing, and a Rise's.
    lanes_now: Option<(u32, u32)>,
    lanes_landing: Option<(u32, u32)>,
    lanes_build: Option<(u32, u32)>,
    /// The Beat Repeat the arrangement holds: its request id.
    pub(crate) repeat: Option<u32>,
    /// Where, in the `process()` call that ended it, the last arrangement played ended
    /// on its own: the index of the end onset's sample, the first sample after the
    /// music. None since Play until then. An offline render reads it to cut the music
    /// at exactly that sample (Night 14, `docs/NIGHT14_SPEC.md`).
    pub(crate) ended_at: Option<u32>,
}

impl Player {
    /// Stop counting, if playing: true if it was. The held repeat goes with it, so the
    /// caller's release of the overrides lets go of the stutter.
    pub(crate) fn take_active(&mut self) -> bool {
        let was = self.active;
        self.active = false;
        self.repeat = None;
        self.scene_now = None;
        self.lanes_now = None;
        self.lanes_landing = None;
        self.lanes_build = None;
        self.last = -1;
        was
    }
}

/// `v` as a whole number in `0..=max`, or None.
fn whole(v: f64, max: u32) -> Option<u32> {
    (v.is_finite() && v >= 0.0 && v.fract() == 0.0 && v <= max as f64).then_some(v as u32)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Engine {
    /// Load a compiled arrangement (`docs/NIGHT13_SPEC.md`, The cue program). Returns 0
    /// when it is kept, otherwise 1 (invalid) and nothing changes. Everything is checked
    /// first: the header's ranges, every vector as a scene, cues sorted by position and
    /// inside the length, each on its kind's grid, every fill on the loaded track, every
    /// Rise and Fill into landing before the end. An arrangement playing now ends first
    /// (reason 10) and the new one replaces it. Its lanes follow, one
    /// [`Engine::arrangement_lanes`] call per cue that has them.
    pub fn arrangement_load(&mut self, header: &[f64], cues: &[f64], vectors: &[f32]) -> u8 {
        let Some(program) = self.parse_program(header, cues, vectors) else {
            return reason::INVALID;
        };
        self.end_arrangement(reason::USER, true);
        let player = &mut self.player;
        player.program = Some(program);
        player.journal = Vec::new();
        reason::OK
    }

    /// The lanes cue `index` sets, as a pattern payload (`docs/NIGHT4_PROTOCOL.md`).
    /// False (nothing changed) for a payload that does not parse, a cue that is not a
    /// scene, a Fill into or a Rise, no program, or while it plays.
    pub fn arrangement_lanes(&mut self, index: u32, data: &[f32]) -> bool {
        if self.player.active {
            return false;
        }
        let Some(program) = self.player.program.as_mut() else {
            return false;
        };
        let Some(c) = program.cues.get_mut(index as usize) else {
            return false;
        };
        if !matches!(c.kind, cue::SCENE | cue::FILL_INTO | cue::RISE) {
            return false;
        }
        let Some(set) = PatternSet::parse(data) else {
            return false;
        };
        c.lanes = Some(set);
        let lanes: usize = program
            .cues
            .iter()
            .filter_map(|c| c.lanes.as_ref())
            .map(|s| s.lanes.iter().filter(|l| l.is_some()).count())
            .sum();
        self.player.journal = Vec::with_capacity(lanes);
        true
    }

    /// Play the loaded arrangement from bar 1, looping at its end with `loop_on`. Returns
    /// 0, or 1 with nothing loaded, 3 during a scratch, brake or backspin. Playing one
    /// already restarts it (`arrangement ended`, reason 10, then `started`).
    ///
    /// Whatever was queued is cancelled (reason 3) and held gestures are let go, as Play
    /// from the top would. The mix, tempo, swing, loop, division and latch are kept to
    /// put back at the end; the initial state goes in; the transport starts on song
    /// step 0, voices released and tails cleared first so every start is the same.
    pub fn arrangement_play(&mut self, loop_on: bool) -> u8 {
        if self.player.program.is_none() {
            return reason::INVALID;
        }
        if self.transport.in_gesture() {
            return reason::TRANSPORT;
        }
        self.end_arrangement(reason::USER, true);
        self.interrupt(reason::TRANSPORT);
        self.release_overrides(gesture::repeat_ended::STOP);
        // A clean start: what still sounds is released and the tails go.
        for v in self.voices.iter_mut().flatten() {
            v.release();
        }
        self.transitions.release();
        for c in self.channels.iter_mut() {
            c.duck = 1.0;
        }
        self.master.reset();
        self.player.restore = Some(Restore {
            base: self.base(),
            bpm: self.transport.bpm,
            swing: self.transport.swing,
            loop_steps: self.transport.loop_steps,
            loop_start: self.transport.loop_start,
            division: self.repeat.division(),
            echo: self.echo_latch,
        });
        let (length, loop_bars) = {
            let p = self.player.program.as_ref().expect("checked above");
            (p.length, p.loop_bars)
        };
        self.transport.start();
        self.transitions.reset();
        self.put_initial();
        self.transport.set_loop(loop_bars);
        let player = &mut self.player;
        player.active = true;
        player.loop_on = loop_on;
        player.pos = 0;
        player.last = -1;
        player.pass = 1;
        player.next = 0;
        player.ended_at = None;
        self.scheduler.events.push(
            event::ARRANGEMENT_STARTED,
            ID_BASE,
            length as f64,
            if loop_on { 1.0 } else { 0.0 },
        );
        reason::OK
    }

    /// Stop the arrangement playing (`arrangement ended`, reason 10): the transport stops
    /// as for Stop, and the state from before Play comes back. False if none is playing.
    pub fn arrangement_stop(&mut self) -> bool {
        if !self.player.active {
            return false;
        }
        self.player.take_active();
        self.stop_transport();
        self.finish_arrangement(reason::USER, true);
        true
    }

    /// Loop at the end, or not, from now on. Kept for the next Play too.
    pub fn arrangement_set_loop(&mut self, on: bool) {
        self.player.loop_on = on;
    }

    /// The sample, in the `process()` call during which the arrangement playing reached
    /// its end (its last step played, no loop), of the end onset: the first sample after
    /// the music. -1 until it has, and again from the next Play. An offline render
    /// (Night 14) counts the frames it rendered before that call and adds this, so the
    /// music's length in samples is the engine's own, never a second clock's estimate.
    pub fn arrangement_end_offset(&self) -> i32 {
        self.player.ended_at.map_or(-1, |i| i as i32)
    }

    /// Put the thread's noise stream (hats, claps, the riser) back to where a fresh
    /// thread starts it, so an offline render that calls this first is byte-for-byte
    /// repeatable on a thread that rendered before (Night 14). The stream is shared by
    /// every engine on the thread: never call it while another engine plays live.
    pub fn reset_noise(&mut self) {
        crate::dsp::reset_noise();
    }

    /// Whether an arrangement is playing.
    pub fn arrangement_active(&self) -> bool {
        self.player.active
    }

    /// The position of the onset sounding now, in steps from bar 1; -1 when none is
    /// playing or before its first onset. For the playhead.
    pub fn arrangement_position(&self) -> i32 {
        if self.player.active {
            self.player.last
        } else {
            -1
        }
    }

    /// The pass playing: 1 from Play, up by one at each loop wrap; 0 when none plays.
    pub fn arrangement_pass(&self) -> u32 {
        if self.player.active {
            self.player.pass
        } else {
            0
        }
    }

    /// The loaded arrangement's length in steps, 0 with none.
    pub fn arrangement_length(&self) -> u32 {
        self.player.program.as_ref().map_or(0, |p| p.length)
    }
}

/// The player's part of the engine, off the exported API.
impl Engine {
    fn parse_program(&self, header: &[f64], cues: &[f64], vectors: &[f32]) -> Option<Program> {
        if header.len() != HEADER_LEN || header[0] != VERSION {
            return None;
        }
        let length = whole(header[1], MAX_STEPS).filter(|&n| n > 0)?;
        let bpm = header[2];
        let swing = header[3];
        if !(bpm.is_finite() && (40.0..=200.0).contains(&bpm)) {
            return None;
        }
        if !(swing.is_finite() && (0.0..=1.0).contains(&swing)) {
            return None;
        }
        let loop_bars = whole(header[4], 16)?;
        let division = whole(header[5], 16)? as u8;
        if !crate::repeat::DIVISIONS.contains(&division) {
            return None;
        }
        let echo = whole(header[6], 1)? == 1;
        let end_mode = whole(header[7], 1)? as u8;
        if vectors.is_empty() || !vectors.len().is_multiple_of(SCENE_LEN) {
            return None;
        }
        let mut vs = Vec::with_capacity(vectors.len() / SCENE_LEN);
        for chunk in vectors.chunks_exact(SCENE_LEN) {
            if !scheduler::valid(chunk) {
                return None;
            }
            let mut v = [0.0f32; SCENE_LEN];
            v.copy_from_slice(chunk);
            vs.push(v);
        }
        if !cues.len().is_multiple_of(CUE_WIDTH) || cues.len() / CUE_WIDTH > 4 * MAX_EVENTS as usize
        {
            return None;
        }
        let mut list = Vec::with_capacity(cues.len() / CUE_WIDTH);
        let mut last_at = 0u32;
        for raw in cues.chunks_exact(CUE_WIDTH) {
            let at = whole(raw[0], length)?;
            let kind = whole(raw[1], 7)? as u8;
            let event = whole(raw[2], MAX_EVENTS - 1)?;
            let vector = whole(raw[3], u32::MAX)?;
            let fill_index = whole(raw[4], u32::MAX)?;
            let fill_length = whole(raw[5], 1)? as u8;
            let arg = whole(raw[6], MAX_STEPS)?;
            let accent = whole(raw[7], 1)? == 1;
            if at < last_at {
                return None;
            }
            last_at = at;
            // Only a repeat's release may sit on the end; everything else plays before it.
            if at == length && kind != cue::REPEAT_OFF {
                return None;
            }
            let has_vector = (vector as usize) < vs.len();
            let fill_ok = || {
                self.fill_args_ok(fill_index, 0, fill_length)
                    && at as usize % 16 == fill_first(fill_length)
            };
            let ok = match kind {
                cue::SCENE => has_vector,
                cue::FILL | cue::RISE_FILL => fill_ok(),
                // Its scene lands on the fill's end, the next bar line, before the end.
                cue::FILL_INTO => has_vector && fill_ok() && at - at % 16 + 16 < length,
                cue::RISE => {
                    has_vector
                        && crate::build::BUILD_BARS.contains(&arg)
                        && at.is_multiple_of(16)
                        && at + arg * 16 < length
                }
                cue::REPEAT_ON => {
                    let div = u8::try_from(arg).unwrap_or(0);
                    crate::repeat::DIVISIONS.contains(&div) && at.is_multiple_of(16 / arg)
                }
                cue::REPEAT_OFF => true,
                _ => false,
            };
            if !ok {
                return None;
            }
            list.push(Cue {
                at,
                kind,
                event,
                vector,
                fill_index,
                fill_length,
                arg,
                accent,
                lanes: None,
            });
        }
        Some(Program {
            length,
            bpm: bpm as f32,
            swing: swing as f32,
            loop_bars,
            division,
            echo,
            end_mode,
            vectors: vs,
            cues: list,
        })
    }

    /// The initial state: vector 0, the tempo and swing, the division and the latch.
    /// The loop is the caller's: Play sets it after the transport starts on step 0.
    fn put_initial(&mut self) {
        let Some(p) = self.player.program.as_ref() else {
            return;
        };
        let (initial, bpm, swing, division, echo) =
            (p.vectors[0], p.bpm, p.swing, p.division, p.echo);
        self.replace_build(0);
        self.commit_targets(&initial);
        self.set_bpm(bpm);
        self.transport.swing = swing;
        self.repeat.set_division(division);
        self.echo_latch = echo;
        self.apply_overrides(gesture::repeat_ended::RELEASE);
    }

    /// The arrangement's part of an onset on `step`, run right after the onset is
    /// counted: the cues due here, then the loop wrap or the end. Returns the song step
    /// this onset plays (song step 0 again after a loop wrap), or None when the
    /// arrangement has just ended, the transport stopped with it, and nothing else on
    /// this onset should run.
    #[inline(never)]
    pub(crate) fn arrangement_onset(&mut self, step: usize) -> Option<usize> {
        let pos = self.player.pos;
        self.player.last = pos as i32;
        self.run_cues(pos);
        let (length, end) = match self.player.program.as_ref() {
            Some(p) => (p.length, p.end_mode),
            None => return Some(step),
        };
        let mut step = step;
        if pos >= length {
            if self.player.loop_on {
                // The song goes back to its top with the arrangement, so every pass
                // plays the same music under the same cues.
                step = self.transport.loop_start;
                self.transport.step = self.transport.following(step);
                self.transport.visual_step = step as i32;
                self.transitions.release();
                self.wrap_arrangement();
                self.player.last = 0;
                self.run_cues(0);
            } else {
                // A fill that played its last step ends as it would have.
                self.scheduler.finish_fill(step);
                self.player.take_active();
                if end == end_mode::TAIL {
                    self.end_score_transport();
                    self.finish_arrangement(reason::OK, false);
                } else {
                    self.stop_transport();
                    self.finish_arrangement(reason::OK, true);
                }
                return None;
            }
        }
        self.player.pos = self.player.last as u32 + 1;
        Some(step)
    }

    /// Run every cue at `pos` not yet run this pass, in program order.
    fn run_cues(&mut self, pos: u32) {
        loop {
            let next = self.player.next;
            let Some(c) = self
                .player
                .program
                .as_ref()
                .and_then(|p| p.cues.get(next))
                .filter(|c| c.at == pos)
            else {
                return;
            };
            let (kind, ev, fill_index, fill_length, arg, vector, accent, lanes) = (
                c.kind,
                c.event,
                c.fill_index,
                c.fill_length,
                c.arg,
                c.vector,
                c.accent,
                c.lanes.is_some(),
            );
            self.player.next = next + 1;
            let main = request_id(ev, part::EVENT);
            let fill_id = request_id(ev, part::FILL);
            let shown = match kind {
                cue::FILL | cue::RISE_FILL => fill_id,
                cue::FILL_INTO => request_id(ev, part::SCENE),
                _ => main,
            };
            self.scheduler
                .events
                .push(event::ARRANGEMENT_CUE, shown, pos as f64, kind as f64);
            match kind {
                cue::SCENE => self.player.scene_now = Some(next as u32),
                cue::FILL => {
                    self.place_fill(fill_id, fill_index, fill_length, Link::None);
                }
                cue::FILL_INTO => {
                    let scene_id = request_id(ev, part::SCENE);
                    let span = fill_span(fill_length);
                    let values = self.vector(vector);
                    let due = self.scheduler.serial() + span as u64;
                    if self.place_fill(fill_id, fill_index, fill_length, Link::Scene(scene_id)) {
                        self.scheduler.queue_linked(scene_id, &values, due, accent);
                        if lanes {
                            self.player.lanes_landing = Some((scene_id, next as u32));
                        }
                        // The landing step: the onset after the fill's last, this one first.
                        let land = walk(&self.transport, span - 1);
                        self.scheduler.events.push(
                            event::FILL_LINKED,
                            fill_id,
                            scene_id as f64,
                            land as f64,
                        );
                    }
                }
                cue::RISE => {
                    let values = self.vector(vector);
                    self.arrangement_build(main, arg, &values, accent);
                    if lanes {
                        self.player.lanes_build = Some((main, next as u32));
                    }
                }
                cue::RISE_FILL => {
                    if self.active_build() == Some(main) {
                        self.place_fill(fill_id, fill_index, fill_length, Link::Build(main));
                    } else {
                        self.scheduler.events.push(
                            event::FILL_REJECTED,
                            fill_id,
                            reason::LINKED as f64,
                            0.0,
                        );
                    }
                }
                cue::REPEAT_ON => {
                    self.repeat.set_division(arg as u8);
                    self.player.repeat = Some(main);
                    self.apply_overrides(gesture::repeat_ended::RELEASE);
                }
                cue::REPEAT_OFF if self.player.repeat == Some(main) => {
                    self.player.repeat = None;
                    self.apply_overrides(gesture::repeat_ended::RELEASE);
                }
                _ => {}
            }
        }
    }

    /// Vector `index` of the program, copied.
    fn vector(&self, index: u32) -> [f32; SCENE_LEN] {
        self.player
            .program
            .as_ref()
            .and_then(|p| p.vectors.get(index as usize))
            .copied()
            .unwrap_or([0.0; SCENE_LEN])
    }

    /// Put a fill due on this onset in the one fill slot. False (reported as `fill
    /// rejected`, reason 8) if one is already waiting there.
    fn place_fill(&mut self, id: u32, index: u32, length: u8, link: Link) -> bool {
        if self.scheduler.place_fill(id, index, length, link) {
            return true;
        }
        self.scheduler.events.push(
            event::FILL_REJECTED,
            id,
            reason::ALREADY_PLAYING as f64,
            0.0,
        );
        false
    }

    /// The scene step of an onset: commit the scene cue run on it, with its lanes.
    #[inline(never)]
    pub(crate) fn arrangement_scene(&mut self, step: usize) {
        let Some(index) = self.player.scene_now.take() else {
            return;
        };
        let Some((ev, vector, accent, lanes)) = self
            .player
            .program
            .as_ref()
            .and_then(|p| p.cues.get(index as usize))
            .map(|c| (c.event, c.vector, c.accent, c.lanes.is_some()))
        else {
            return;
        };
        let id = request_id(ev, part::EVENT);
        let values = self.vector(vector);
        if lanes {
            self.player.lanes_now = Some((id, index));
        }
        self.commit_scene(id, &values, step as i32, accent);
    }

    /// Request `id` just committed on `step` (a scene, a Fill into's landing, a Rise's
    /// landing): the lanes it sets swap in, after its targets and before the notes, as
    /// a scene's linked lanes do.
    #[inline(never)]
    pub(crate) fn arrangement_landed(&mut self, id: u32, step: i32) {
        if !self.player.active || !is_arrangement_id(id) {
            return;
        }
        let p = &mut self.player;
        let cue = [&mut p.lanes_now, &mut p.lanes_landing, &mut p.lanes_build]
            .into_iter()
            .find(|slot| slot.is_some_and(|(at, _)| at == id))
            .and_then(|slot| slot.take())
            .map(|(_, cue)| cue);
        if let Some(cue) = cue {
            self.swap_cue_lanes(cue, true);
            self.scheduler
                .events
                .push(event::PATTERNS_APPLIED, id, step as f64, 0.0);
        }
    }

    /// Swap cue `index`'s lanes with the track's, releasing notes a changed lane no
    /// longer plays. With `journal`, write each swap down so it can be undone.
    fn swap_cue_lanes(&mut self, index: u32, journal: bool) {
        let Some(c) = self
            .player
            .program
            .as_mut()
            .and_then(|p| p.cues.get_mut(index as usize))
        else {
            return;
        };
        let Some(set) = c.lanes.as_mut() else { return };
        for (lane, data) in set.lanes.iter_mut().enumerate() {
            let Some(data) = data.as_mut() else { continue };
            swap_lane(&mut self.track, &mut self.voices, lane, data);
            if journal && self.player.journal.len() < self.player.journal.capacity() {
                self.player.journal.push((index, lane as u8));
            }
        }
    }

    /// Undo every lane swap this pass, newest first: the track gets back the lanes it had
    /// before Play, and each cue its own.
    fn undo_lanes(&mut self) {
        while let Some((index, lane)) = self.player.journal.pop() {
            let Some(data) = self
                .player
                .program
                .as_mut()
                .and_then(|p| p.cues.get_mut(index as usize))
                .and_then(|c| c.lanes.as_mut())
                .and_then(|s| s.lanes[lane as usize].as_mut())
            else {
                continue;
            };
            swap_lane(&mut self.track, &mut self.voices, lane as usize, data);
        }
    }

    /// The loop wrap, on the onset after the last step: lanes back, the initial state
    /// again, the cues from the top.
    fn wrap_arrangement(&mut self) {
        self.undo_lanes();
        self.put_initial();
        let p = &mut self.player;
        p.next = 0;
        p.pos = 0;
        p.pass += 1;
        let pass = p.pass;
        self.scheduler
            .events
            .push(event::ARRANGEMENT_WRAPPED, ID_BASE, pass as f64, 0.0);
    }

    /// End the arrangement playing, if one is, for `why`, the transport left as it is
    /// (the caller stops or plays it). True if one was playing.
    pub(crate) fn end_arrangement(&mut self, why: u8, restore: bool) -> bool {
        if !self.player.take_active() {
            return false;
        }
        // Whatever the cues left queued goes, so it can't land on the live instrument.
        self.interrupt(why);
        self.release_overrides(match why {
            reason::TRACK => gesture::repeat_ended::TRACK,
            reason::PANIC => gesture::repeat_ended::PANIC,
            _ => gesture::repeat_ended::STOP,
        });
        self.finish_arrangement(why, restore);
        true
    }

    /// After the player stopped counting: lanes back, the state from before Play with
    /// `restore`, and `arrangement ended` with `why`.
    pub(crate) fn finish_arrangement(&mut self, why: u8, restore: bool) {
        self.undo_lanes();
        let at = self.player.pos;
        if let Some(r) = self.player.restore.take().filter(|_| restore) {
            self.replace_build(0);
            self.commit_targets(&r.base);
            self.set_bpm(r.bpm);
            self.transport.swing = r.swing;
            self.transport.loop_steps = r.loop_steps;
            self.transport.loop_start = r.loop_start;
            self.repeat.set_division(r.division);
            self.echo_latch = r.echo;
            self.apply_overrides(gesture::repeat_ended::STOP);
        }
        self.scheduler
            .events
            .push(event::ARRANGEMENT_ENDED, ID_BASE, at as f64, why as f64);
    }

    /// Whether a live command must be refused because an arrangement is playing.
    #[inline]
    pub(crate) fn arranging(&self) -> bool {
        self.player.active
    }
}

/// Swap `data` (the lanes for `lane`) with the track's lane, releasing every tone voice
/// on that lane whose note is gone or now sounds different. Pointers only: allocates and
/// frees nothing.
fn swap_lane(
    track: &mut crate::Track,
    voices: &mut [Option<Voice>],
    lane: usize,
    data: &mut LaneData,
) {
    match data {
        LaneData::Drum(v) => {
            let slot = match lane {
                0 => &mut track.kick,
                1 => &mut track.clap,
                2 => &mut track.hat,
                _ => &mut track.hat_open,
            };
            std::mem::swap(slot, v);
        }
        LaneData::Notes(v) => {
            let Some(stem) = patterns::note_stem(lane) else {
                return;
            };
            let slot = match stem {
                Stem::Bass => &mut track.bass,
                Stem::Stab => &mut track.stab,
                Stem::Lead => &mut track.lead,
                Stem::Pad => &mut track.pad,
                _ => &mut track.arp,
            };
            std::mem::swap(slot, v);
            crate::release_replaced(voices, stem, v, slot);
        }
    }
}
