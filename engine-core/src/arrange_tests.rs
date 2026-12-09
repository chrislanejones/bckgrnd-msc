//! Night 13 arrangement playback (`docs/ARRANGEMENT_PLAYBACK.md`) against the real
//! engine: every cue kind on its own arrangement step, steps that keep counting past
//! the song's end and around a loop, the end, everything that ends it early, the load
//! refusals, and a render that is the same sample for sample however it is cut up.

use super::*;
use crate::arrange::{cue, refusal, COMPLETE, CUE_WIDTH, ID_BASE};
use crate::fill_tests::fill_track;
use crate::pattern_tests::drum;
use crate::scene_tests::{events_with_serial, render, scene, RATES};
use crate::scheduler::{event, EVENT_WIDTH};

/// The four slots: full, sparse, build, drop, each with its own kick level.
fn scenes() -> Vec<f32> {
    [0.1, 0.3, 0.5, 0.9]
        .iter()
        .flat_map(|&k| scene(k))
        .collect()
}

/// One cue, padded to [`CUE_WIDTH`].
fn c(v: &[f32]) -> [f32; CUE_WIDTH] {
    let mut a = [0.0; CUE_WIDTH];
    a[..v.len()].copy_from_slice(v);
    a
}

const LEN: u32 = 352;

/// One of each, the last past the song's 256 steps:
///
/// | index | cue | ids |
/// |---|---|---|
/// | 0 | scene Sparse at 4 | B |
/// | 1 | bar fill at 16 | B+2 |
/// | 2 | beat fill at 44 (bar 3, beat 4) | B+4 |
/// | 3 | fill into Drop at 64, crash: lands 80 | scene B+6, fill B+7 |
/// | 4 | Rise into Build at 96 over 2 bars, with a fill: lands 128 | build B+8, fill B+9 |
/// | 5 | repeat 1/8 at 160 for 16 steps | token B+10 |
/// | 6 | scene Full at 300 | B+12 |
fn all_kinds() -> Vec<f32> {
    [
        c(&[cue::SCENE as f32, 4.0, 1.0, 0.0]),
        c(&[cue::FILL as f32, 16.0, 0.0, 0.0, -1.0, 0.0]),
        c(&[cue::FILL as f32, 44.0, 0.0, 1.0, -1.0, 0.0]),
        c(&[cue::FILL as f32, 64.0, 0.0, 0.0, 3.0, 1.0]),
        c(&[cue::RISE as f32, 96.0, 2.0, 2.0, 0.0, 0.0, 0.0]),
        c(&[cue::REPEAT as f32, 160.0, 8.0, 16.0]),
        c(&[cue::SCENE as f32, 300.0, 0.0, 0.0]),
    ]
    .concat()
}

/// An engine at `sr` with the fill track, `cues` loaded over `len` steps.
fn loaded(sr: f32, cues: &[f32], len: u32) -> Engine {
    let mut e = Engine::new(sr);
    e.load_track(fill_track());
    assert_eq!(e.arrangement_load(cues, &scenes(), len), refusal::OK);
    e
}

/// An event, with the arrangement step it was raised on.
#[derive(Clone, Copy, Debug)]
struct Seen {
    kind: u8,
    id: u32,
    a: f64,
    b: f64,
    step: i64,
}

/// Play the loaded arrangement in `block`-frame calls until it ends (or `max` frames),
/// draining events after every call, as the worklet does.
fn play(e: &mut Engine, block: usize, max: usize) -> Vec<Seen> {
    let base = e.onset_serial() as i64;
    assert!(e.arrangement_play());
    let mut seen = Vec::new();
    let mut l = vec![0.0f32; block];
    let mut r = vec![0.0f32; block];
    let mut done = 0;
    loop {
        for [k, id, a, b, serial] in events_with_serial(e) {
            seen.push(Seen {
                kind: k as u8,
                id: id as u32,
                a,
                b,
                step: serial as i64 - base - 1,
            });
        }
        if !e.arrangement_playing() || done >= max {
            return seen;
        }
        e.process(&mut l, &mut r);
        done += block;
    }
}

fn step_of(seen: &[Seen], kind: u8, id: u32) -> i64 {
    seen.iter()
        .find(|s| s.kind == kind && s.id == id)
        .unwrap_or_else(|| panic!("no event {kind} for id {id:#x}: {seen:?}"))
        .step
}

const B: u32 = ID_BASE;

#[test]
fn every_kind_happens_on_its_own_arrangement_step_at_every_rate() {
    for sr in RATES {
        let mut e = loaded(sr, &all_kinds(), LEN);
        let seen = play(&mut e, 128, sr as usize * 60);
        assert_eq!(step_of(&seen, event::SCENE_APPLIED, B), 4, "{sr}");
        assert_eq!(step_of(&seen, event::FILL_STARTED, B + 2), 16, "{sr}");
        assert_eq!(step_of(&seen, event::FILL_STARTED, B + 4), 44, "{sr}");
        assert_eq!(step_of(&seen, event::FILL_STARTED, B + 7), 64, "{sr}");
        assert_eq!(step_of(&seen, event::SCENE_APPLIED, B + 6), 80, "{sr}");
        assert_eq!(step_of(&seen, event::ACCENT_FIRED, B + 6), 80, "{sr}");
        assert_eq!(step_of(&seen, event::BUILD_STARTED, B + 8), 96, "{sr}");
        assert_eq!(step_of(&seen, event::FILL_STARTED, B + 9), 112, "{sr}");
        assert_eq!(step_of(&seen, event::BUILD_APPLIED, B + 8), 128, "{sr}");
        assert_eq!(step_of(&seen, event::REPEAT_STARTED, B + 10), 160, "{sr}");
        assert_eq!(step_of(&seen, event::REPEAT_ENDED, B + 10), 176, "{sr}");
        // Past the song's end: song step 44, arrangement step 300.
        assert_eq!(step_of(&seen, event::SCENE_APPLIED, B + 12), 300, "{sr}");
        // Nothing refused, and it ends at its length, having played every step.
        assert!(
            !seen.iter().any(|s| s.kind == event::FILL_REJECTED
                || s.kind == event::BUILD_REJECTED
                || s.kind == event::SCENE_REJECTED),
            "{sr}: {seen:?}"
        );
        let end = seen
            .iter()
            .find(|s| s.kind == event::ARRANGEMENT_ENDED)
            .expect("ended");
        assert_eq!((end.a, end.b), (COMPLETE as f64, (LEN - 1) as f64), "{sr}");
        assert!(!e.is_playing(), "{sr}: the deck stops at the end");
        assert_eq!(e.arrangement_step(), -1.0);
    }
}

#[test]
fn the_scene_on_a_step_is_the_slots_mix() {
    let mut e = loaded(48_000.0, &all_kinds(), LEN);
    // Stop right after step 4.
    let base = e.onset_serial() as u64;
    e.arrangement_play();
    let (mut l, mut r) = ([0.0f32; 1], [0.0f32; 1]);
    while e.scheduler.serial() < base + 6 {
        e.process(&mut l, &mut r);
    }
    assert_eq!(e.volumes()[0], 0.3, "Sparse's kick");
}

#[test]
fn steps_keep_counting_around_a_loop() {
    // A one-bar loop: the song plays steps 0-15 over and over, the arrangement counts on.
    let cues = [
        c(&[cue::FILL as f32, 32.0, 0.0, 0.0, -1.0, 0.0]),
        c(&[cue::SCENE as f32, 40.0, 3.0, 0.0]),
        c(&[cue::REPEAT as f32, 52.0, 4.0, 8.0]),
    ]
    .concat();
    let mut e = loaded(48_000.0, &cues, 64);
    e.set_loop(1);
    let seen = play(&mut e, 128, 48_000 * 30);
    assert_eq!(step_of(&seen, event::FILL_STARTED, B), 32);
    assert_eq!(step_of(&seen, event::SCENE_APPLIED, B + 2), 40);
    assert_eq!(step_of(&seen, event::REPEAT_STARTED, B + 4), 52);
    assert_eq!(step_of(&seen, event::REPEAT_ENDED, B + 4), 60);
    let end = seen
        .iter()
        .find(|s| s.kind == event::ARRANGEMENT_ENDED)
        .unwrap();
    assert_eq!((end.a, end.b), (0.0, 63.0));
}

#[test]
fn step_zero_cues_start_on_the_first_onset() {
    let cues = [
        c(&[cue::SCENE as f32, 0.0, 2.0, 0.0]),
        c(&[cue::FILL as f32, 0.0, 0.0, 0.0, 1.0, 0.0]),
    ]
    .concat();
    let mut e = loaded(44_100.0, &cues, 32);
    let seen = play(&mut e, 37, 44_100 * 20);
    assert_eq!(step_of(&seen, event::SCENE_APPLIED, B), 0);
    assert_eq!(step_of(&seen, event::FILL_STARTED, B + 3), 0);
    assert_eq!(step_of(&seen, event::SCENE_APPLIED, B + 2), 16);
}

#[test]
fn a_long_repeat_outlives_the_gesture_lease() {
    // 64 steps at 200 bpm is 4.8 s, longer than the 3 s lease.
    let cues = c(&[cue::REPEAT as f32, 0.0, 16.0, 64.0]);
    let mut e = loaded(48_000.0, &cues, 80);
    let seen = play(&mut e, 128, 48_000 * 30);
    assert!(
        !seen.iter().any(|s| s.kind == event::GESTURE_EXPIRED),
        "{seen:?}"
    );
    assert_eq!(step_of(&seen, event::REPEAT_ENDED, B), 64);
}

#[test]
fn the_end_step_plays_nothing_and_the_tail_rings_out() {
    let mut e = loaded(48_000.0, &[], 16);
    play(&mut e, 128, 48_000 * 10);
    assert!(!e.is_playing());
    // The echo and reverb were not reset: an end of score, not a Stop.
    let triggers = e
        .trace
        .iter()
        .filter(|t| matches!(t, Trace::Trigger(..)))
        .count();
    assert_eq!(triggers, 16, "steps 0-15, not 16");
}

#[test]
fn anything_that_moves_the_clock_ends_it_with_its_reason() {
    type Act = fn(&mut Engine);
    let cases: [(&str, Act, u8); 6] = [
        ("stop", |e| e.stop(), reason::STOPPED),
        ("panic", |e| e.panic(), reason::PANIC),
        ("seek", |e| e.jump(64), reason::TRANSPORT),
        ("play", |e| e.play(), reason::TRANSPORT),
        ("track", |e| e.load_track(fill_track()), reason::TRACK),
        ("brake", |e| e.brake(), reason::TRANSPORT),
    ];
    for (name, act, why) in cases {
        let mut e = loaded(48_000.0, &all_kinds(), LEN);
        e.arrangement_play();
        render(&mut e, 48_000, 128);
        events_with_serial(&mut e);
        act(&mut e);
        render(&mut e, 4_800, 128);
        let seen = events_with_serial(&mut e);
        let ended: Vec<_> = seen
            .iter()
            .filter(|s| s[0] as u8 == event::ARRANGEMENT_ENDED)
            .collect();
        assert_eq!(ended.len(), 1, "{name}: {seen:?}");
        assert_eq!(ended[0][2], why as f64, "{name}");
        assert!(!e.arrangement_playing(), "{name}");
        // Nothing more of it is asked for.
        render(&mut e, 48_000 * 3, 128);
        let later = events_with_serial(&mut e);
        assert!(
            !later
                .iter()
                .any(|s| s[1] as u32 >= ID_BASE && s[0] as u8 != event::FILL_ENDED),
            "{name}: {later:?}"
        );
    }
}

#[test]
fn a_repeat_cut_short_lets_go_of_its_token() {
    let cues = c(&[cue::REPEAT as f32, 0.0, 8.0, 64.0]);
    let mut e = loaded(48_000.0, &cues, 80);
    e.arrangement_play();
    render(&mut e, 24_000, 128);
    assert!(e.gestures.holds(crate::gesture::kind::BEAT_REPEAT));
    e.jump(0);
    assert!(!e.gestures.holds(crate::gesture::kind::BEAT_REPEAT));
}

#[test]
fn load_refuses_malformed_cues_and_keeps_what_it_had() {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    let s = scenes();
    let bad: [(&str, Vec<f32>, u32); 14] = [
        ("no length", vec![], 0),
        ("too long", vec![], 1024 * 16 + 1),
        ("ragged", vec![1.0; 5], 16),
        ("unknown kind", c(&[9.0, 0.0]).to_vec(), 16),
        ("kind 257", c(&[257.0, 0.0, 0.0, 0.0]).to_vec(), 16),
        ("past the end", c(&[1.0, 16.0, 0.0, 0.0]).to_vec(), 16),
        ("slot 4", c(&[1.0, 0.0, 4.0, 0.0]).to_vec(), 16),
        (
            "bar fill off the bar",
            c(&[2.0, 4.0, 0.0, 0.0, -1.0, 0.0]).to_vec(),
            32,
        ),
        (
            "beat fill off beat 4",
            c(&[2.0, 16.0, 0.0, 1.0, -1.0, 0.0]).to_vec(),
            32,
        ),
        (
            "landing at the end",
            c(&[2.0, 0.0, 0.0, 0.0, 1.0, 0.0]).to_vec(),
            16,
        ),
        (
            "rise of 3 bars",
            c(&[3.0, 0.0, 0.0, 3.0, -1.0, 0.0, 0.0]).to_vec(),
            64,
        ),
        (
            "rise landing at the end",
            c(&[3.0, 0.0, 0.0, 2.0, -1.0, 0.0, 0.0]).to_vec(),
            32,
        ),
        ("repeat off its grid", c(&[4.0, 1.0, 8.0, 4.0]).to_vec(), 16),
        (
            "out of order",
            [c(&[1.0, 8.0, 0.0, 0.0]), c(&[1.0, 4.0, 0.0, 0.0])].concat(),
            16,
        ),
    ];
    assert_eq!(e.arrangement_load(&all_kinds(), &s, LEN), refusal::OK);
    for (name, cues, len) in bad {
        assert_eq!(
            e.arrangement_load(&cues, &s, len),
            refusal::INVALID,
            "{name}"
        );
        assert_eq!(e.arrangement_length(), LEN, "{name}: the earlier one stays");
    }
    let no_fill = c(&[2.0, 0.0, 5.0, 0.0, -1.0, 0.0]);
    assert_eq!(e.arrangement_load(&no_fill, &s, 32), refusal::FILL);
    assert_eq!(e.arrangement_load(&[], &s[..10], 16), refusal::INVALID);
    e.arrangement_play();
    assert_eq!(e.arrangement_load(&[], &s, 16), refusal::BUSY);
}

/// The output of `cues` from a fresh engine on a fresh thread (the noise stream is per
/// thread), cut into `block`-frame calls.
fn rendered(sr: f32, block: usize) -> Vec<f32> {
    std::thread::spawn(move || {
        let mut e = loaded(sr, &all_kinds(), LEN);
        e.arrangement_play();
        let mut out = Vec::new();
        let mut l = vec![0.0f32; block];
        let mut r = vec![0.0f32; block];
        // Until it ends, then a second of tail.
        let mut tail = sr as usize;
        while tail > 0 {
            e.process(&mut l, &mut r);
            for i in 0..block {
                out.push(l[i]);
                out.push(r[i]);
            }
            if !e.is_playing() {
                tail = tail.saturating_sub(block);
            }
            let mut drain = [0.0f64; 64 * EVENT_WIDTH];
            e.take_events_into(&mut drain);
        }
        out
    })
    .join()
    .unwrap()
}

#[test]
fn a_render_is_the_same_sample_for_sample_however_it_is_cut_up() {
    let a = rendered(48_000.0, 128);
    let b = rendered(48_000.0, 128);
    assert_eq!(a, b, "the same render twice");
    let c = rendered(48_000.0, 37);
    let n = a.len().min(c.len());
    // Up to the end of the shorter one, every sample is the same.
    assert!(a[..n] == c[..n], "128-frame and 37-frame blocks differ");
    assert!(a.iter().any(|v| v.abs() > 0.01), "it is not silence");
}

// ---- Night 17: a scene's pattern lanes ------------------------------------------------

/// The four slots' lanes on the wire: each slot that sets any, a kick lane with one hit
/// on its own step; `None` sets none.
fn lanes(kicks: [Option<usize>; 4]) -> Vec<f32> {
    kicks
        .iter()
        .flat_map(|k| match k {
            Some(step) => {
                let p = drum(0, &[(*step, 0.8)]);
                let mut out = vec![p.len() as f32];
                out.extend(p);
                out
            }
            None => vec![0.0],
        })
        .collect()
}

/// The steps the engine's kick lane hits on.
fn kicks(e: &Engine) -> Vec<usize> {
    (0..e.track.kick.len())
        .filter(|&s| e.track.kick[s] > 0.0)
        .collect()
}

fn index_of(seen: &[Seen], kind: u8, id: u32) -> usize {
    seen.iter()
        .position(|s| s.kind == kind && s.id == id)
        .unwrap_or_else(|| panic!("no event {kind} for id {id:#x}: {seen:?}"))
}

#[test]
fn a_slots_lanes_land_with_every_cue_that_lands_it() {
    // Sparse, Build and Drop set the kick; Full sets nothing.
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    let wire = lanes([None, Some(3), Some(7), Some(5)]);
    assert_eq!(
        e.arrangement_load_lanes(&all_kinds(), &scenes(), &wire, LEN),
        refusal::OK
    );
    let before = kicks(&e);
    let seen = play(&mut e, 128, 48_000 * 60);
    // The scene cue, the Fill into's landing and the Rise's landing, on their steps,
    // each just before the scene (or build) it comes with, as a launch's lanes.
    for (id, step, then) in [
        (B, 4, event::SCENE_APPLIED),
        (B + 6, 80, event::SCENE_APPLIED),
        (B + 8, 128, event::BUILD_APPLIED),
    ] {
        assert_eq!(step_of(&seen, event::PATTERNS_APPLIED, id), step, "{id:#x}");
        assert!(
            index_of(&seen, event::PATTERNS_APPLIED, id) < index_of(&seen, then, id),
            "{id:#x}: lanes before the scene"
        );
    }
    // Full sets none: its cue lands its mix only.
    assert!(!seen
        .iter()
        .any(|s| s.kind == event::PATTERNS_APPLIED && s.id == B + 12));
    assert_ne!(before, vec![7]);
    assert_eq!(
        kicks(&e),
        vec![7],
        "Build's kick, the last lanes to land, stays"
    );
}

#[test]
fn the_same_slot_lands_its_lanes_every_time_and_again_on_the_next_play() {
    let cues = [
        c(&[cue::SCENE as f32, 0.0, 1.0, 0.0]),
        c(&[cue::SCENE as f32, 16.0, 3.0, 0.0]),
        c(&[cue::SCENE as f32, 32.0, 1.0, 0.0]),
    ]
    .concat();
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    let wire = lanes([None, Some(3), None, Some(5)]);
    assert_eq!(
        e.arrangement_load_lanes(&cues, &scenes(), &wire, 40),
        refusal::OK
    );
    for round in 0..2 {
        let base = e.onset_serial() as u64;
        assert!(e.arrangement_play());
        let (mut l, mut r) = ([0.0f32; 1], [0.0f32; 1]);
        for (step, want) in [(0u64, 3usize), (16, 5), (32, 3)] {
            while e.scheduler.serial() < base + step + 2 {
                e.process(&mut l, &mut r);
            }
            assert_eq!(kicks(&e), vec![want], "round {round}, step {step}");
        }
        while e.arrangement_playing() {
            e.process(&mut l, &mut r);
        }
    }
}

#[test]
fn no_lanes_plays_exactly_as_before() {
    // `arrangement_load` is `arrangement_load_lanes` with none; all-zero counts are none too.
    let render = |wire: Option<Vec<f32>>| {
        let mut e = Engine::new(48_000.0);
        e.load_track(fill_track());
        let ok = match wire {
            None => e.arrangement_load(&all_kinds(), &scenes(), LEN),
            Some(w) => e.arrangement_load_lanes(&all_kinds(), &scenes(), &w, LEN),
        };
        assert_eq!(ok, refusal::OK);
        e.reset_noise();
        assert!(e.arrangement_play());
        let mut out = Vec::new();
        let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
        while e.arrangement_playing() {
            e.process(&mut l, &mut r);
            out.extend_from_slice(&l);
            out.extend_from_slice(&r);
        }
        out
    };
    let plain = render(None);
    assert_eq!(plain, render(Some(Vec::new())));
    assert_eq!(plain, render(Some(vec![0.0; 4])));
}

#[test]
fn load_refuses_malformed_lanes_and_keeps_what_it_had() {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    let s = scenes();
    let good = lanes([None, Some(3), None, None]);
    assert_eq!(
        e.arrangement_load_lanes(&all_kinds(), &s, &good, LEN),
        refusal::OK
    );
    let mut trailing = good.clone();
    trailing.push(0.0);
    let mut short = good.clone();
    short.pop();
    let mut bad_payload = good.clone();
    bad_payload[2] = 99.0; // the lane count inside Sparse's payload
    let bad: [(&str, Vec<f32>); 6] = [
        ("three slots", vec![0.0; 3]),
        ("five slots", vec![0.0; 5]),
        ("a count past the end", vec![0.0, 9.0, 0.0, 0.0]),
        ("a negative count", vec![0.0, -1.0, 0.0, 0.0]),
        ("trailing numbers", trailing),
        ("a short payload", short),
    ];
    for (name, wire) in bad
        .into_iter()
        .chain([("a malformed payload", bad_payload)])
    {
        assert_eq!(
            e.arrangement_load_lanes(&c(&[1.0, 0.0, 0.0, 0.0]), &s, &wire, 16),
            refusal::INVALID,
            "{name}"
        );
        assert_eq!(e.arrangement_length(), LEN, "{name}: the earlier one stays");
    }
}

#[test]
fn load_refuses_lane_copies_past_the_budget_before_play_makes_them() {
    use crate::arrange::LANE_COPY_BYTES;
    use crate::patterns::{PatternSet, LANES, NOTE_WIDTH};
    // The biggest slot there is: every note lane full, six pitches on every step.
    let mut big = vec![(LANES - 4) as f32];
    for index in 4..LANES {
        big.extend([index as f32, 1.0, STEPS as f32]);
        for step in 0..STEPS {
            let mut e = vec![step as f32, 1.0, 0.8, 0.0, 6.0];
            e.extend([60.0, 62.0, 64.0, 65.0, 67.0, 69.0]);
            assert_eq!(e.len(), NOTE_WIDTH);
            big.extend(e);
        }
    }
    let per_copy = PatternSet::parse(&big).expect("valid").heap_bytes();
    let over = LANE_COPY_BYTES / per_copy + 1;
    let wire = |payload: &[f32]| -> Vec<f32> {
        let mut out = vec![0.0, payload.len() as f32];
        out.extend_from_slice(payload);
        out.extend([0.0, 0.0]);
        out
    };
    let cues: Vec<f32> = (0..over)
        .flat_map(|i| c(&[cue::SCENE as f32, i as f32, 1.0, 0.0]))
        .collect();
    let len = over as u32 + 16;
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    assert_eq!(
        e.arrangement_load(&all_kinds(), &scenes(), LEN),
        refusal::OK
    );
    assert_eq!(
        e.arrangement_load_lanes(&cues, &scenes(), &wire(&big), len),
        refusal::LANES,
        "{over} copies of {per_copy} B"
    );
    assert_eq!(e.arrangement_length(), LEN, "the earlier one stays");
    // The same cues landing a kick lane are nowhere near it.
    let kick = drum(0, &[(0, 0.8)]);
    assert_eq!(
        e.arrangement_load_lanes(&cues, &scenes(), &wire(&kick), len),
        refusal::OK
    );
}
