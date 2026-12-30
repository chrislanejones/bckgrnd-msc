//! Night 13 arrangement playback (`docs/ARRANGEMENT_PLAYBACK.md`): a compiled
//! arrangement's cues fired on the onsets they name, through the same request paths a
//! performer's presses take.
//!
//! - **One clock.** Arrangement step `k` is the `k`-th onset since
//!   [`Engine::arrangement_play`], counted on the scheduler's onset serial. It never
//!   wraps: a loop or the song's end repeats song steps, never arrangement steps.
//! - **Two phases per onset.** A fill, a Fill into, a Rise and a repeat's start are
//!   *asked for* right after the onset before theirs (`k - 1`), through
//!   [`Engine::queue_fill_at`], [`Engine::queue_fill_into`],
//!   [`Engine::queue_build_with_length`] and [`Engine::gesture_begin`], exactly as a
//!   press would, so each starts on the next eligible onset: theirs. Step 0's are asked
//!   for by `arrangement_play` itself, before the first onset. A scene and a repeat's
//!   end happen *on* their onset: the scene commits where a due scene does (after a
//!   pattern edit, before a build moves and before the notes), and the repeat lets go
//!   before the stutter would capture again.
//! - **The end.** On the onset at the arrangement's length, nothing of that step plays:
//!   new events stop, notes release and the echo and reverb ring out, as an offline
//!   render's end of score. `arrangement ended` (71) says why, with `a` = 0.
//! - **Anything that moves the clock ends it.** Stop, Panic, Play, a seek or cue, a
//!   scratch, brake or backspin, a track load or a mix handover: they all go through
//!   `interrupt`, which ends the arrangement with that reason (`arrangement ended`,
//!   `a` = the reason code). The arrangement can't be followed once the bar lines move.
//! - **Live and offline are the same code.** An export renders this engine with these
//!   cues; there is no second scheduler.
//!
//! The cues and the four scene vectors are copied in once by
//! [`Engine::arrangement_load`] (a message, not the audio path). On the audio path the
//! player only reads them and moves two cursors: nothing here allocates.
//!
//! **A scene's pattern lanes** (Night 17) come in with the cues through
//! [`Engine::arrangement_load_lanes`] and land with the scene, as a launch's do: a
//! scene cue's after its targets, a Fill into's on its landing, a Rise's on the onset it
//! lands. Lanes move into the track when they land, so every cue that lands a slot with
//! lanes gets its own copy, made by [`Engine::arrangement_play`] (a message). When it
//! lands, the lanes it replaces take its copy's place, so the audio path neither
//! allocates nor frees; the next Play or load drops them.
//!
//! **Sweeps** (Night 26, ADR-040) move one control from step `at` to `at + length`,
//! straight in the control's own space, one value per onset with the engine's usual
//! smoothing between, as a Rise does ([`crate::build::value_at`]). On each onset:
//! sweeps ending there write their target first, then the scene and the Rise do their
//! part, then the running sweeps write over them, and the ones starting read where the
//! control now is. So a scene on a sweep's last step wins, and one inside a sweep moves
//! everything except the swept control. A control the performer moves is theirs: its
//! sweep lets go. One slot has at most one sweep, so they live in a fixed array.

use crate::build::{bit, BUILD_BARS};
use crate::gesture;
use crate::patterns::PatternSet;
use crate::scheduler::{self, event, reason, slot_kind, SlotKind, SCENE_LEN};
use crate::Engine;

#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// Numbers per cue on the wire.
pub const CUE_WIDTH: usize = 8;

/// The scene slots, in order: full, sparse, build, drop.
pub const SLOTS: usize = 4;

/// The longest arrangement, in steps: 1024 bars (`contracts/arrangement.json`).
pub const MAX_STEPS: u32 = 1024 * 16;

/// The most cues one arrangement holds (`contracts/arrangement.json`, `maxItems`).
pub const MAX_CUES: usize = 10_000;

/// The most memory the landing cues' own copies of their slots' lanes may take, all
/// together (Night 17). A slot's kick lane is 1 KiB, so real arrangements are far under
/// it; one that would go over is refused at load ([`refusal::LANES`]), before Play copies.
pub const LANE_COPY_BYTES: usize = 64 << 20;

/// Request ids and gesture tokens the player uses: this base plus twice the cue's
/// index (plus one for a linked fill). A host counts up from 1, so these never meet
/// its own, and it can tell the arrangement's events from its own by the id.
pub const ID_BASE: u32 = 0xA000_0000;

/// Cue kinds on the wire: the first number of each cue.
pub mod cue {
    /// `[1, at, slot, crash]`.
    pub const SCENE: u8 = 1;
    /// `[2, at, fill index, length (0 bar, 1 beat), into slot or -1, crash]`.
    pub const FILL: u8 = 2;
    /// `[3, at, slot, bars, fill index or -1, crash, fill length]`.
    pub const RISE: u8 = 3;
    /// `[4, at, division, length in steps]`.
    pub const REPEAT: u8 = 4;
    /// `[5, at, scene vector index, length in steps, to, 1 with a start value else 0,
    /// start value]` (Night 26). Continuous controls only.
    pub const SWEEP: u8 = 5;
}

/// `a` of `arrangement ended` (71) when it played to its end. Otherwise `a` is the
/// [`reason`] that ended it: 2 Stop, 3 the transport (Play, seek, scratch, brake,
/// backspin), 4 a track load, 5 Panic, 6 a mix.
pub const COMPLETE: u8 = 0;

/// What `arrangement_load` refuses with (`0` accepted).
pub mod refusal {
    pub const OK: u8 = 0;
    /// A cue, a scene vector or the length is malformed.
    pub const INVALID: u8 = 1;
    /// A fill index the loaded track doesn't have.
    pub const FILL: u8 = 2;
    /// Already playing an arrangement: Stop first.
    pub const BUSY: u8 = 3;
    /// Its cues land the slots' lanes so often that the copies would pass
    /// [`LANE_COPY_BYTES`](super::LANE_COPY_BYTES).
    pub const LANES: u8 = 4;
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) enum Kind {
    Scene {
        slot: u8,
        crash: bool,
    },
    Fill {
        index: u32,
        length: u8,
        into: Option<u8>,
        crash: bool,
    },
    Rise {
        slot: u8,
        bars: u32,
        fill: Option<(u32, u8)>,
        crash: bool,
    },
    Repeat {
        division: u8,
        length: u32,
    },
    Sweep {
        slot: u8,
        length: u32,
        to: f32,
        from: Option<f32>,
    },
}

/// A sweep under way on one slot.
#[derive(Clone, Copy, Debug)]
struct Sweep {
    id: u32,
    start: u32,
    length: u32,
    from: f32,
    to: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Cue {
    pub at: u32,
    pub kind: Kind,
}

impl Cue {
    /// One cue off the wire, or `None` when malformed. `len` is the arrangement's
    /// length in steps; every cue, span and landing fits before it.
    fn parse(c: &[f32], len: u32) -> Option<Self> {
        let int = |v: f32| -> Option<i64> {
            (v.is_finite() && v.fract() == 0.0 && v.abs() < 1e7).then_some(v as i64)
        };
        let flag = |v: f32| -> Option<bool> {
            match int(v)? {
                0 => Some(false),
                1 => Some(true),
                _ => None,
            }
        };
        let slot = |v: f32| -> Option<u8> {
            let s = int(v)?;
            (0..SLOTS as i64).contains(&s).then_some(s as u8)
        };
        let at = u32::try_from(int(c[1])?).ok()?;
        if at >= len {
            return None;
        }
        let code = int(c[0])?;
        if !(1..=5).contains(&code) {
            return None;
        }
        let kind = match code as u8 {
            cue::SCENE => Kind::Scene {
                slot: slot(c[2])?,
                crash: flag(c[3])?,
            },
            cue::FILL => {
                let length = int(c[3])?;
                if !(0..=1).contains(&length) {
                    return None;
                }
                let first = scheduler::fill_first(length as u8) as u32;
                // A bar fill starts on a bar line, a beat fill on beat 4; either ends
                // on the next bar line, where a Fill into lands.
                if at % 16 != first || at - first + 16 > len - u32::from(int(c[4])? >= 0) {
                    return None;
                }
                let into = match int(c[4])? {
                    -1 => None,
                    _ => Some(slot(c[4])?),
                };
                Kind::Fill {
                    index: u32::try_from(int(c[2])?).ok()?,
                    length: length as u8,
                    into,
                    crash: flag(c[5])?,
                }
            }
            cue::RISE => {
                let bars = u32::try_from(int(c[3])?).ok()?;
                // A Rise starts on a bar line and lands before the end.
                if !BUILD_BARS.contains(&bars) || at % 16 != 0 || at + bars * 16 >= len {
                    return None;
                }
                let fill = match int(c[4])? {
                    -1 => None,
                    i => {
                        let length = int(c[6])?;
                        if !(0..=1).contains(&length) {
                            return None;
                        }
                        Some((u32::try_from(i).ok()?, length as u8))
                    }
                };
                Kind::Rise {
                    slot: slot(c[2])?,
                    bars,
                    fill,
                    crash: flag(c[5])?,
                }
            }
            cue::REPEAT => {
                let division = int(c[2])?;
                let length = u32::try_from(int(c[3])?).ok()?;
                let grid = match division {
                    4 => 4,
                    8 => 2,
                    16 => 1,
                    _ => return None,
                };
                if length == 0 || at % grid != 0 || at + length > len {
                    return None;
                }
                Kind::Repeat {
                    division: division as u8,
                    length,
                }
            }
            cue::SWEEP => {
                let slot = usize::try_from(int(c[2])?).ok()?;
                let length = u32::try_from(int(c[3])?).ok()?;
                let Some(SlotKind::Range { min, max }) = slot_kind(slot) else {
                    return None;
                };
                let value = |v: f32| (v >= min && v <= max).then_some(v);
                if length == 0 || length > len || at + length > len {
                    return None;
                }
                Kind::Sweep {
                    slot: slot as u8,
                    length,
                    to: value(c[4])?,
                    from: if flag(c[5])? {
                        Some(value(c[6])?)
                    } else {
                        None
                    },
                }
            }
            _ => return None,
        };
        Some(Self { at, kind })
    }

    fn fill_index(&self) -> Option<u32> {
        match self.kind {
            Kind::Fill { index, .. } => Some(index),
            Kind::Rise {
                fill: Some((index, _)),
                ..
            } => Some(index),
            _ => None,
        }
    }
}

/// One cue's own copy of the lanes its scene sets.
pub(crate) struct CueLanes {
    /// The slot's lanes until they land; then the lanes they replaced.
    set: PatternSet,
    landed: bool,
}

/// The loaded arrangement and where playback has got to.
pub(crate) struct Player {
    pub cues: Vec<Cue>,
    pub scenes: [[f32; SCENE_LEN]; SLOTS],
    /// The lanes each slot sets, `None` for a slot that sets none.
    lanes: [Option<PatternSet>; SLOTS],
    /// Per cue, in cue order: its own copy of its slot's lanes, for a cue that lands a
    /// slot with lanes (a scene, a Fill into, a Rise). Made by Play.
    cue_lanes: Vec<Option<CueLanes>>,
    /// The length in steps: the onset at this step ends it.
    pub len: u32,
    /// Playing: the onset serial just before its step 0, so step `k` is serial
    /// `base + 1 + k`.
    pub base: Option<u64>,
    /// The next cue to ask for ahead of its onset (fills, Rises, repeat starts).
    lead: usize,
    /// The next cue to apply on its onset (scenes).
    on: usize,
    /// The repeat holding now: its token, and the step it lets go on.
    pub repeat: Option<(u32, u32)>,
    /// The next sweep to start on its onset.
    sweep: usize,
    /// The sweep on each scene-vector slot, and the slots that have one.
    sweeps: [Option<Sweep>; SCENE_LEN],
    sweeping: u64,
    /// Slots a sweep wrote since the host last read them.
    swept: u64,
    /// The last arrangement step played, -1 before the first.
    pub step: i64,
    /// Where, in the `process()` call that reached it, the last arrangement played to
    /// its end ended: the index of the end onset's sample, the first sample after the
    /// music. None from Play until then, and when it ended any other way. An offline
    /// render reads it to cut the music at exactly that sample (Night 14).
    pub ended_at: Option<u32>,
}

impl Player {
    pub fn new() -> Self {
        Self {
            cues: Vec::new(),
            scenes: [[0.0; SCENE_LEN]; SLOTS],
            lanes: Default::default(),
            cue_lanes: Vec::new(),
            len: 0,
            base: None,
            lead: 0,
            on: 0,
            repeat: None,
            sweep: 0,
            sweeps: [None; SCENE_LEN],
            sweeping: 0,
            swept: 0,
            step: -1,
            ended_at: None,
        }
    }

    /// The slots a sweep is moving now, a bit each.
    #[inline]
    pub fn sweeping(&self) -> u64 {
        self.sweeping
    }

    /// The slots in `mask` were moved by hand: their sweeps let go. The host reads those
    /// once more, now the hand's own value, whatever it had from before.
    #[inline]
    pub fn release_sweeps(&mut self, mask: u64) {
        self.swept |= self.sweeping & mask;
        self.sweeping &= !mask;
    }
}

#[inline]
fn id_for(index: usize) -> u32 {
    ID_BASE + 2 * index as u32
}

/// The slot whose scene cue `c` lands, if it lands one.
fn landing_slot(c: &Cue) -> Option<u8> {
    match c.kind {
        Kind::Scene { slot, .. } | Kind::Rise { slot, .. } => Some(slot),
        Kind::Fill { into, .. } => into,
        Kind::Repeat { .. } | Kind::Sweep { .. } => None,
    }
}

/// The four slots' lanes off the wire: for each slot in order, a count `n` then `n`
/// numbers of pattern payload (`docs/NIGHT4_PROTOCOL.md`), `n` = 0 for a slot that sets
/// no lanes. Empty: no slot sets any. `None` when malformed.
fn parse_lanes(data: &[f32]) -> Option<[Option<PatternSet>; SLOTS]> {
    let mut out: [Option<PatternSet>; SLOTS] = Default::default();
    if data.is_empty() {
        return Some(out);
    }
    let mut k = 0usize;
    for slot in out.iter_mut() {
        let n = *data.get(k)?;
        if !n.is_finite() || n.fract() != 0.0 || n < 0.0 || n as usize > data.len() {
            return None;
        }
        let n = n as usize;
        k += 1;
        if n > 0 {
            *slot = Some(PatternSet::parse(data.get(k..k + n)?)?);
            k += n;
        }
    }
    (k == data.len()).then_some(out)
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl Engine {
    /// Load a compiled arrangement (`docs/ARRANGEMENT_PLAYBACK.md`): `cues`, [`CUE_WIDTH`]
    /// numbers each, sorted by step; `scenes`, the four slots' 44-value vectors (full,
    /// sparse, build, drop); and its length in steps. Returns 0 when loaded, otherwise
    /// a [`refusal`] code, and keeps whatever was loaded before. Nothing plays until
    /// [`Engine::arrangement_play`]. Refused with 3 while one is playing.
    ///
    /// Message handler only: this copies the cues in, the one allocation.
    pub fn arrangement_load(&mut self, cues: &[f32], scenes: &[f32], length_steps: u32) -> u8 {
        self.arrangement_load_lanes(cues, scenes, &[], length_steps)
    }

    /// [`Engine::arrangement_load`] with the lanes each slot's scene sets (Night 17):
    /// for each slot, full to drop, a count `n` then `n` numbers of pattern payload
    /// (`docs/NIGHT4_PROTOCOL.md`), 0 for a slot that sets none; empty when none does.
    /// They land with the scene, as a launch's do. Refused as invalid (1) when malformed.
    pub fn arrangement_load_lanes(
        &mut self,
        cues: &[f32],
        scenes: &[f32],
        lanes: &[f32],
        length_steps: u32,
    ) -> u8 {
        if self.arrangement.base.is_some() {
            return refusal::BUSY;
        }
        let Some(lanes) = parse_lanes(lanes) else {
            return refusal::INVALID;
        };
        if length_steps == 0
            || length_steps > MAX_STEPS
            || !cues.len().is_multiple_of(CUE_WIDTH)
            || cues.len() / CUE_WIDTH > MAX_CUES
            || scenes.len() != SLOTS * SCENE_LEN
        {
            return refusal::INVALID;
        }
        let mut vectors = [[0.0f32; SCENE_LEN]; SLOTS];
        for (slot, values) in scenes.as_chunks::<SCENE_LEN>().0.iter().enumerate() {
            if !scheduler::valid(values) {
                return refusal::INVALID;
            }
            vectors[slot] = *values;
        }
        let mut parsed = Vec::with_capacity(cues.len() / CUE_WIDTH);
        let mut last = 0;
        for c in cues.as_chunks::<CUE_WIDTH>().0 {
            let Some(cue) = Cue::parse(c, length_steps) else {
                return refusal::INVALID;
            };
            if cue.at < last {
                return refusal::INVALID;
            }
            last = cue.at;
            if cue
                .fill_index()
                .is_some_and(|i| i as usize >= self.track.fills.len())
            {
                return refusal::FILL;
            }
            parsed.push(cue);
        }
        // Every landing cue gets its own copy at Play: refuse here what that would make too big.
        let sizes = lanes
            .each_ref()
            .map(|l| l.as_ref().map_or(0, PatternSet::heap_bytes));
        let copies: usize = parsed
            .iter()
            .filter_map(landing_slot)
            .map(|s| sizes[s as usize])
            .sum();
        if copies > LANE_COPY_BYTES {
            return refusal::LANES;
        }
        let p = &mut self.arrangement;
        p.cues = parsed;
        p.scenes = vectors;
        p.lanes = lanes;
        p.cue_lanes = Vec::new();
        p.len = length_steps;
        p.step = -1;
        refusal::OK
    }

    /// Play the loaded arrangement from its step 0: Play (from song step 0), then ask
    /// for step 0's fills, Rise and repeat, so they start on the first onset. The host
    /// sets the initial mix, tempo, swing and loop first. Returns false (nothing
    /// changed) when none is loaded. Posts `arrangement started` (70, `a` = the length
    /// in steps). Playing again starts over.
    pub fn arrangement_play(&mut self) -> bool {
        if self.arrangement.len == 0 {
            return false;
        }
        // Play interrupts whatever was playing, this arrangement included, first.
        self.play();
        let p = &mut self.arrangement;
        // Every cue that lands a slot with lanes gets its own copy: the lanes move into
        // the track when they land. Made here, a message, never on the audio path.
        p.cue_lanes = if p.lanes.iter().any(Option::is_some) {
            p.cues
                .iter()
                .map(|c| {
                    let set = p.lanes[landing_slot(c)? as usize].clone()?;
                    Some(CueLanes { set, landed: false })
                })
                .collect()
        } else {
            Vec::new()
        };
        p.base = Some(self.scheduler.serial());
        p.lead = 0;
        p.on = 0;
        p.repeat = None;
        p.sweep = 0;
        p.sweeping = 0;
        p.swept = 0;
        p.step = -1;
        p.ended_at = None;
        let len = p.len;
        self.scheduler
            .events
            .push(event::ARRANGEMENT_STARTED, 0, len as f64, 0.0);
        self.arrangement_lead(0);
        true
    }

    /// The sample, in the `process()` call during which the arrangement playing reached
    /// its end, of the end onset: the first sample after the music. -1 until it has,
    /// when it ended any other way, and again from the next Play. An offline render
    /// (Night 14, `docs/NIGHT14_SPEC.md`) counts the frames it rendered before that call
    /// and adds this, so the music's length in samples is the engine's own, never a
    /// second clock's estimate.
    pub fn arrangement_end_offset(&self) -> i32 {
        self.arrangement.ended_at.map_or(-1, |i| i as i32)
    }

    /// Put the thread's noise stream (hats, claps, the riser) back to where a fresh
    /// thread starts it, so an offline render that calls this first is byte-for-byte
    /// repeatable on a thread that rendered before (Night 14). The stream is shared by
    /// every engine on the thread: never call it while another engine plays live.
    pub fn reset_noise(&mut self) {
        crate::dsp::reset_noise();
    }

    /// Whether an arrangement is playing.
    pub fn arrangement_playing(&self) -> bool {
        self.arrangement.base.is_some()
    }

    /// The arrangement step of the last onset played, -1 before the first or when none
    /// is playing. For the playhead.
    pub fn arrangement_step(&self) -> f64 {
        if self.arrangement.base.is_some() {
            self.arrangement.step as f64
        } else {
            -1.0
        }
    }

    /// Where sweeps have moved the base since the last call: `[scene vector index, value]`
    /// per slot, as many as fit in `out`. Returns how many. Read for the host's knobs and
    /// faders; a sweep taken over by hand is in it once more, with the hand's value.
    /// Allocates nothing.
    pub fn arrangement_sweeps_into(&mut self, out: &mut [f32]) -> u32 {
        if self.arrangement.swept == 0 {
            return 0;
        }
        let base = self.base();
        let mut n = 0;
        for pair in out.as_chunks_mut::<2>().0 {
            if self.arrangement.swept == 0 {
                break;
            }
            let i = self.arrangement.swept.trailing_zeros() as usize;
            self.arrangement.swept &= !bit(i);
            *pair = [i as f32, base[i]];
            n += 1;
        }
        n
    }

    /// The loaded arrangement's length in steps, 0 when none is loaded.
    pub fn arrangement_length(&self) -> u32 {
        self.arrangement.len
    }
}

/// The player's part of the engine, off the exported API.
impl Engine {
    /// On an onset, before the serial counts it: whether this onset is the
    /// arrangement's end. If it is, the arrangement ends here (an end of score: new
    /// events stop, notes release, tails ring out) and nothing of the step plays.
    #[inline]
    pub(crate) fn arrangement_ends_here(&mut self) -> bool {
        let Some(base) = self.arrangement.base else {
            return false;
        };
        if self.scheduler.serial() - base < self.arrangement.len as u64 {
            return false;
        }
        // A sweep to the very end gets there, so a fade-out's tail rings at its last level.
        self.arrangement_sweeps_finish(self.arrangement.len);
        self.arrangement.step = self.arrangement.len as i64 - 1;
        self.arrangement_end(COMPLETE);
        true
    }

    /// On an onset, once the serial has counted it: the arrangement step it is, or
    /// `None` when no arrangement is playing. A repeat ending here lets go now.
    #[inline]
    pub(crate) fn arrangement_onset(&mut self) -> Option<u32> {
        let base = self.arrangement.base?;
        let k = (self.scheduler.serial() - base - 1) as u32;
        self.arrangement.step = k as i64;
        // A repeat lets go on its end step, before the stutter would capture again, and
        // its lease is renewed on every other onset it holds.
        if let Some((token, until)) = self.arrangement.repeat {
            if k >= until {
                self.arrangement.repeat = None;
                if self.gestures.end(token) {
                    self.apply_overrides(gesture::repeat_ended::RELEASE);
                }
            } else {
                self.gestures.renew(token);
            }
        }
        // Before the scene or the Rise of this step, which start from where they end.
        self.arrangement_sweeps_finish(k);
        Some(k)
    }

    /// Sweeps ending on step `k` write their target, exactly, and are done.
    #[inline]
    fn arrangement_sweeps_finish(&mut self, k: u32) {
        if self.arrangement.sweeping == 0 {
            return;
        }
        let mut values = [0.0f32; SCENE_LEN];
        let mut done = 0u64;
        let mut left = self.arrangement.sweeping;
        while left != 0 {
            let i = left.trailing_zeros() as usize;
            left &= !bit(i);
            if let Some(s) = self.arrangement.sweeps[i].filter(|s| k >= s.start + s.length) {
                values[i] = s.to;
                done |= bit(i);
                self.scheduler
                    .events
                    .push(event::SWEEP_ENDED, s.id, i as f64, s.to as f64);
            }
        }
        if done != 0 {
            self.write_base(&values, !done);
            self.arrangement.sweeping &= !done;
            self.arrangement.swept |= done;
        }
    }

    /// The sweeps' part of step `k`, after its scene and Rise and before its notes: the
    /// ones starting read where their control now is (or their own start value), and
    /// every one running writes its value for the step.
    #[inline]
    pub(crate) fn arrangement_sweeps(&mut self, k: u32) {
        let mut base = None;
        while let Some(&c) = self.arrangement.cues.get(self.arrangement.sweep) {
            if c.at > k {
                break;
            }
            let id = id_for(self.arrangement.sweep);
            self.arrangement.sweep += 1;
            let Kind::Sweep {
                slot,
                length,
                to,
                from,
            } = c.kind
            else {
                continue;
            };
            if c.at < k {
                continue;
            }
            let i = slot as usize;
            let from = from.unwrap_or_else(|| base.get_or_insert_with(|| self.base())[i]);
            self.arrangement.sweeps[i] = Some(Sweep {
                id,
                start: k,
                length,
                from,
                to,
            });
            self.arrangement.sweeping |= bit(i);
            self.scheduler
                .events
                .push(event::SWEEP_STARTED, id, i as f64, from as f64);
        }
        let running = self.arrangement.sweeping;
        if running == 0 {
            return;
        }
        let mut values = [0.0f32; SCENE_LEN];
        let mut left = running;
        while left != 0 {
            let i = left.trailing_zeros() as usize;
            left &= !bit(i);
            if let Some(s) = &self.arrangement.sweeps[i] {
                let p = (k - s.start) as f32 / s.length as f32;
                values[i] = s.from + (s.to - s.from) * p;
            }
        }
        self.write_base(&values, !running);
        self.arrangement.swept |= running;
    }

    /// The lanes the arrangement's request `request_id` lands, if it has any: a scene
    /// cue's or a Fill into's scene, or a Rise's build, as it applies on `step`. Called
    /// where a launch's lanes land, so they follow the same order. Swaps them into the
    /// track; the lanes they replace stay in the cue's copy, so nothing is freed.
    pub(crate) fn arrangement_lanes(&mut self, request_id: u32, step: i32) {
        let Some(offset) = request_id.checked_sub(ID_BASE) else {
            return;
        };
        if offset % 2 != 0 {
            return;
        }
        let index = (offset / 2) as usize;
        let Some(mut lanes) = self
            .arrangement
            .cue_lanes
            .get_mut(index)
            .and_then(Option::take)
        else {
            return;
        };
        if !lanes.landed {
            lanes.landed = true;
            self.swap_lanes(&mut lanes.set);
            self.scheduler
                .events
                .push(event::PATTERNS_APPLIED, request_id, step as f64, 0.0);
        }
        self.arrangement.cue_lanes[index] = Some(lanes);
    }

    /// The scenes due on arrangement step `k` (onset `step`), committed whole where a due
    /// scene commits. Validation makes sure there is at most one.
    #[inline]
    pub(crate) fn arrangement_scenes(&mut self, k: u32, step: usize) {
        while let Some(&c) = self.arrangement.cues.get(self.arrangement.on) {
            if c.at > k {
                break;
            }
            let index = self.arrangement.on;
            self.arrangement.on += 1;
            if let (true, Kind::Scene { slot, crash }) = (c.at == k, c.kind) {
                let values = self.arrangement.scenes[slot as usize];
                self.commit_scene(id_for(index), &values, step as i32, crash);
            }
        }
    }

    /// Ask for every fill, Rise and repeat that starts on arrangement step `k`, through
    /// the requests a press uses, so each starts on the next eligible onset. Called right
    /// after onset `k - 1` (or by `arrangement_play` for step 0). A refusal (a fill the
    /// performer queued meanwhile, say) is posted as that request's own rejection.
    pub(crate) fn arrangement_lead(&mut self, k: u32) {
        if self.arrangement.base.is_none() {
            return;
        }
        while let Some(&c) = self.arrangement.cues.get(self.arrangement.lead) {
            if c.at > k {
                break;
            }
            let index = self.arrangement.lead;
            self.arrangement.lead += 1;
            if c.at < k {
                continue;
            }
            let id = id_for(index);
            match c.kind {
                Kind::Scene { .. } | Kind::Sweep { .. } => {}
                Kind::Fill {
                    index: fill,
                    length,
                    into: None,
                    ..
                } => {
                    self.queue_fill_at(id, fill, 0, length);
                }
                Kind::Fill {
                    index: fill,
                    length,
                    into: Some(slot),
                    crash,
                } => {
                    let values = self.arrangement.scenes[slot as usize];
                    self.queue_fill_into(id + 1, fill, 0, length, id, &values, crash as u8);
                }
                Kind::Rise {
                    slot,
                    bars,
                    fill,
                    crash,
                } => {
                    let target = self.arrangement.scenes[slot as usize];
                    let (fill_id, fill_index, fill_length) = match fill {
                        Some((i, l)) => (id + 1, i, l),
                        None => (0, 0, 0),
                    };
                    self.queue_build_with_length(
                        id,
                        bars,
                        &target,
                        &[],
                        fill_id,
                        fill_index,
                        crash as u8,
                        fill_length,
                    );
                }
                Kind::Repeat { division, length } => {
                    // Validation keeps repeats apart; a stray one still holding goes first.
                    if let Some((token, _)) = self.arrangement.repeat.take() {
                        self.gestures.end(token);
                    }
                    self.set_repeat_division(division);
                    if self.gesture_begin(id, gesture::kind::BEAT_REPEAT) {
                        self.arrangement.repeat = Some((id, c.at + length));
                    }
                }
            }
        }
    }

    /// End the playing arrangement, if any, reporting `why` (`arrangement ended`, 71:
    /// `a` = [`COMPLETE`] or the reason, `b` = the last step played). Played to its end,
    /// the deck stops as an offline end of score does: notes release, tails ring out.
    /// Ended by anything else, the caller is already stopping, seeking or panicking;
    /// only the player's own repeat is let go here.
    pub(crate) fn arrangement_end(&mut self, why: u8) {
        if self.arrangement.base.take().is_none() {
            return;
        }
        // Sweeps stop where they are, as scenes stay where they landed.
        self.arrangement.sweeping = 0;
        let step = self.arrangement.step;
        if let Some((token, _)) = self.arrangement.repeat.take() {
            if self.gestures.end(token) {
                self.apply_overrides(gesture::repeat_ended::RELEASE);
            }
        }
        self.scheduler
            .events
            .push(event::ARRANGEMENT_ENDED, 0, why as f64, step as f64);
        if why == COMPLETE {
            self.end_score();
        }
    }
}

// Reason codes are the scheduler's; COMPLETE must not collide with one.
const _: () = assert!(COMPLETE != reason::STOPPED && COMPLETE != reason::TRANSPORT);
