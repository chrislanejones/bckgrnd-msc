//! Night 13 arrangement playback against the real engine (`docs/NIGHT13_SPEC.md`):
//! every cue on its exact onset, the same events every time, positions that count on
//! past the song's wrap, the loop wrap, every way it can end, its lanes, and the live
//! commands it refuses.

use super::*;
use crate::arrangement::{cue, end_mode, part, request_id};
use crate::fill_tests::fill_track;
use crate::scene_tests::{events_with_serial, scene};
use crate::scheduler::{event, reason, EVENT_WIDTH};

type Ev = [f64; EVENT_WIDTH];

fn header(length: u32, loop_bars: u32, end: u8) -> Vec<f64> {
    vec![
        1.0,
        length as f64,
        200.0,
        0.0,
        loop_bars as f64,
        8.0,
        0.0,
        end as f64,
    ]
}

/// One cue: `[at, kind, event, vector, fillIndex, fillLength, arg, accent]`.
fn c(
    at: u32,
    kind: u8,
    event: u32,
    vector: u32,
    fill_length: u8,
    arg: u32,
    accent: bool,
) -> [f64; 8] {
    [
        at as f64,
        kind as f64,
        event as f64,
        vector as f64,
        0.0,
        fill_length as f64,
        arg as f64,
        if accent { 1.0 } else { 0.0 },
    ]
}

fn flat(cues: &[[f64; 8]]) -> Vec<f64> {
    cues.iter().flatten().copied().collect()
}

/// Initial (kick 0.8), then a scene with kick 0.3, then one with kick 0.5.
fn vectors() -> Vec<f32> {
    [scene(0.8), scene(0.3), scene(0.5)].concat()
}

/// The demo program, 8 bars: a scene at 4 (crash), a fill at bar 2, a Fill into at bar
/// 3 landing at bar 4, a 2-bar Rise + Fill at bar 5 landing at bar 7, and a 1/8 repeat
/// from 100 for 8 steps.
fn demo() -> Vec<[f64; 8]> {
    vec![
        c(4, cue::SCENE, 0, 1, 0, 0, true),
        c(16, cue::FILL, 1, 0, 0, 0, false),
        c(32, cue::FILL_INTO, 2, 2, 0, 0, false),
        c(64, cue::RISE, 3, 1, 0, 2, false),
        c(80, cue::RISE_FILL, 3, 0, 0, 0, false),
        c(100, cue::REPEAT_ON, 4, 0, 0, 8, false),
        c(108, cue::REPEAT_OFF, 4, 0, 0, 0, false),
    ]
}

fn loaded(cues: &[[f64; 8]], length: u32, loop_bars: u32) -> Engine {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    assert_eq!(
        e.arrangement_load(
            &header(length, loop_bars, end_mode::STOP),
            &flat(cues),
            &vectors()
        ),
        reason::OK
    );
    e
}

/// Render in 128-frame blocks, draining after each, until `until` is seen (or
/// `max` blocks), returning every event.
fn run(e: &mut Engine, max: usize, until: impl Fn(&Ev) -> bool) -> Vec<Ev> {
    let mut all = Vec::new();
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    for _ in 0..max {
        e.process(&mut l, &mut r);
        let got = events_with_serial(e);
        let done = got.iter().any(&until);
        all.extend(got);
        if done {
            break;
        }
    }
    all
}

fn is(kind: u8) -> impl Fn(&Ev) -> bool {
    move |e: &Ev| e[0] == kind as f64
}

/// The serial (relative to `start`) of the first event of `kind` for `id`.
fn at(evs: &[Ev], kind: u8, id: u32, start: f64) -> Option<i64> {
    evs.iter()
        .find(|e| e[0] == kind as f64 && e[1] == id as f64)
        .map(|e| (e[4] - start) as i64)
}

/// Play, and return every event to the end plus the serial position 0 fired on.
fn play_through(e: &mut Engine) -> (Vec<Ev>, f64) {
    assert_eq!(e.arrangement_play(false), reason::OK);
    let start = e.onset_serial() + 1.0;
    let evs = run(e, 200_000, is(event::ARRANGEMENT_ENDED));
    (evs, start)
}

#[test]
fn every_cue_runs_on_its_own_onset_and_the_arrangement_ends_on_its_length() {
    let mut e = loaded(&demo(), 128, 0);
    let (evs, s) = play_through(&mut e);
    let id = |ev, p| request_id(ev, p);
    // The cue events, on their positions.
    for (ev, p, pos) in [
        (0, part::EVENT, 4),
        (1, part::FILL, 16),
        (2, part::SCENE, 32),
        (3, part::EVENT, 64),
        (3, part::FILL, 80),
        (4, part::EVENT, 100),
    ] {
        assert_eq!(
            at(&evs, event::ARRANGEMENT_CUE, id(ev, p), s),
            Some(pos),
            "cue {ev}/{p}"
        );
    }
    assert_eq!(
        at(&evs, event::SCENE_APPLIED, id(0, part::EVENT), s),
        Some(4)
    );
    assert_eq!(
        at(&evs, event::ACCENT_FIRED, id(0, part::EVENT), s),
        Some(4)
    );
    assert_eq!(
        at(&evs, event::FILL_STARTED, id(1, part::FILL), s),
        Some(16)
    );
    assert_eq!(at(&evs, event::FILL_ENDED, id(1, part::FILL), s), Some(32));
    // Fill into: the fill on bar 3, its scene on bar 4's downbeat.
    assert_eq!(
        at(&evs, event::FILL_STARTED, id(2, part::FILL), s),
        Some(32)
    );
    assert_eq!(at(&evs, event::FILL_LINKED, id(2, part::FILL), s), Some(32));
    assert_eq!(
        at(&evs, event::SCENE_APPLIED, id(2, part::SCENE), s),
        Some(48)
    );
    // Rise + Fill: starts on bar 5, its fill plays bar 6, it lands on bar 7.
    assert_eq!(
        at(&evs, event::BUILD_STARTED, id(3, part::EVENT), s),
        Some(64)
    );
    assert_eq!(
        at(&evs, event::FILL_STARTED, id(3, part::FILL), s),
        Some(80)
    );
    assert_eq!(
        at(&evs, event::BUILD_APPLIED, id(3, part::EVENT), s),
        Some(96)
    );
    assert_eq!(at(&evs, event::FILL_ENDED, id(3, part::FILL), s), Some(96));
    // The repeat: engaged on 100, released on 108.
    assert_eq!(
        at(&evs, event::REPEAT_STARTED, id(4, part::EVENT), s),
        Some(100)
    );
    assert_eq!(
        at(&evs, event::REPEAT_ENDED, id(4, part::EVENT), s),
        Some(108)
    );
    // The end, on the onset after the last step, having played to it.
    let end = evs
        .iter()
        .find(|e| e[0] == event::ARRANGEMENT_ENDED as f64)
        .unwrap();
    assert_eq!((end[2], end[3], end[4] - s), (128.0, 0.0, 128.0));
    assert!(!e.is_playing(), "the transport stops with it");
    assert!(!e.arrangement_active());
    assert_eq!(e.arrangement_position(), -1);
    // Nothing refused, nothing cancelled on the way.
    for k in [
        event::FILL_REJECTED,
        event::SCENE_CANCELLED,
        event::BUILD_CANCELLED,
        event::FILL_CANCELLED,
    ] {
        assert!(!evs.iter().any(is(k)), "event {k}");
    }
}

/// Every event, its kind, id, a and b, and its serial counted from position 0.
fn relative(evs: &[Ev], s: f64) -> Vec<[f64; 5]> {
    evs.iter()
        .map(|e| [e[0], e[1], e[2], e[3], e[4] - s])
        .collect()
}

#[test]
fn playing_it_again_gives_the_same_events_on_the_same_onsets() {
    let mut e = loaded(&demo(), 128, 0);
    let (first, s1) = play_through(&mut e);
    let (second, s2) = play_through(&mut e);
    // Restarting while playing: the same again.
    assert_eq!(e.arrangement_play(false), reason::OK);
    run(&mut e, 2_000, |_| false);
    assert_eq!(e.arrangement_play(false), reason::OK);
    // The first run's end and cancels, and the restart's `started`, all before s3.
    events_with_serial(&mut e);
    let s3 = e.onset_serial() + 1.0;
    let third = run(&mut e, 200_000, is(event::ARRANGEMENT_ENDED));
    let strip = |v: Vec<[f64; 5]>| -> Vec<[f64; 5]> {
        v.into_iter()
            .filter(|ev| ev[0] != event::ARRANGEMENT_STARTED as f64)
            .collect()
    };
    let a = strip(relative(&first, s1));
    assert_eq!(a, strip(relative(&second, s2)));
    assert_eq!(a, strip(relative(&third, s3)));
    assert!(a.len() > 20);
}

#[test]
fn positions_count_on_past_the_songs_wrap() {
    // 20 bars: longer than the 16-bar song. A scene on bar 19 lands on song step 32.
    let cues = vec![
        c(288, cue::SCENE, 0, 1, 0, 0, false),
        c(304, cue::FILL, 1, 0, 0, 0, false),
    ];
    let mut e = loaded(&cues, 320, 0);
    let (evs, s) = play_through(&mut e);
    let applied = evs
        .iter()
        .find(|ev| ev[0] == event::SCENE_APPLIED as f64)
        .unwrap();
    assert_eq!(
        (applied[2], applied[4] - s),
        (32.0, 288.0),
        "song step 32, position 288"
    );
    let fill = evs
        .iter()
        .find(|ev| ev[0] == event::FILL_STARTED as f64)
        .unwrap();
    assert_eq!((fill[2], fill[4] - s), (48.0, 304.0));
    let end = evs
        .iter()
        .find(|ev| ev[0] == event::ARRANGEMENT_ENDED as f64)
        .unwrap();
    assert_eq!(end[4] - s, 320.0);
}

#[test]
fn a_loop_wrap_puts_back_the_initial_state_and_the_song_top() {
    // 2 bars, looping: the initial state at 0, Scene B on 8, and a 1/16 repeat over
    // the last 4 steps that lets go on the end itself.
    let cues = vec![
        c(8, cue::SCENE, 0, 1, 0, 0, false),
        c(28, cue::REPEAT_ON, 1, 0, 0, 16, false),
        c(32, cue::REPEAT_OFF, 1, 0, 0, 0, false),
    ];
    let mut e = loaded(&cues, 32, 0);
    assert_eq!(e.arrangement_play(true), reason::OK);
    let s = e.onset_serial() + 1.0;
    let evs = run(&mut e, 200_000, |ev| {
        ev[0] == event::ARRANGEMENT_WRAPPED as f64 && ev[2] == 3.0
    });
    let wraps: Vec<i64> = evs
        .iter()
        .filter(|ev| ev[0] == event::ARRANGEMENT_WRAPPED as f64)
        .map(|ev| (ev[4] - s) as i64)
        .collect();
    assert_eq!(wraps, [32, 64]);
    let scenes: Vec<(f64, i64)> = evs
        .iter()
        .filter(|ev| ev[0] == event::SCENE_APPLIED as f64)
        .map(|ev| (ev[2], (ev[4] - s) as i64))
        .collect();
    // Song step 8 every pass: the song went back to its top with the arrangement.
    assert_eq!(scenes, [(8.0, 8), (8.0, 40)]);
    let starts: Vec<i64> = evs
        .iter()
        .filter(|ev| ev[0] == event::REPEAT_STARTED as f64)
        .map(|ev| (ev[4] - s) as i64)
        .collect();
    let ends: Vec<i64> = evs
        .iter()
        .filter(|ev| ev[0] == event::REPEAT_ENDED as f64)
        .map(|ev| (ev[4] - s) as i64)
        .collect();
    assert_eq!(starts, [28, 60]);
    assert_eq!(ends, [32, 64], "released on the end, before the wrap");
    // The release is ordered before the wrap on that onset.
    let k = |kind: u8, n: usize| {
        evs.iter()
            .enumerate()
            .filter(|(_, ev)| ev[0] == kind as f64)
            .nth(n)
            .unwrap()
            .0
    };
    assert!(k(event::REPEAT_ENDED, 0) < k(event::ARRANGEMENT_WRAPPED, 0));
    // After the wrap the kick fader is the initial 0.8 again, until Scene B.
    assert!(e.arrangement_active());
    assert_eq!(e.arrangement_pass(), 3);
    assert!(e.arrangement_position() < 8);
    assert!(
        (e.base()[0] - 0.8).abs() < 1e-6,
        "initial kick {}",
        e.base()[0]
    );
    // Loop off now: it ends at the end of this pass.
    e.arrangement_set_loop(false);
    let rest = run(&mut e, 200_000, is(event::ARRANGEMENT_ENDED));
    let end = rest
        .iter()
        .find(|ev| ev[0] == event::ARRANGEMENT_ENDED as f64)
        .unwrap();
    assert_eq!(((end[4] - s) as i64, end[3]), (96, 0.0));
}

/// Pre-play state: a mix of kick 0.42, 150 bpm, swing 0.3, a 4-bar loop, division 16.
fn live_state(e: &mut Engine) {
    let mut v = scene(0.42);
    v[1] = 0.25;
    e.set_scene(&v);
    e.set_bpm(150.0);
    e.set_swing(0.3);
    e.set_loop(4);
    e.set_repeat_division(16);
}

fn assert_live_state(e: &Engine) {
    assert!((e.base()[0] - 0.42).abs() < 1e-6, "kick {}", e.base()[0]);
    assert!((e.base()[1] - 0.25).abs() < 1e-6);
    assert_eq!(e.transport.bpm, 150.0);
    assert!((e.transport.swing - 0.3).abs() < 1e-6);
    assert_eq!(e.transport.loop_steps, 64);
    assert_eq!(e.repeat_division(), 16);
}

#[test]
fn every_way_of_ending_says_why_and_puts_the_live_state_back() {
    type End = fn(&mut Engine);
    let ends: [(&str, End, u8); 5] = [
        ("stop", |e| e.stop(), reason::STOPPED),
        (
            "arrangement stop",
            |e| assert!(e.arrangement_stop()),
            reason::USER,
        ),
        ("panic", |e| e.panic(), reason::PANIC),
        ("play", |e| e.play(), reason::TRANSPORT),
        ("track", |e| e.load_track(fill_track()), reason::TRACK),
    ];
    for (name, end, why) in ends {
        let mut e = loaded(&demo(), 128, 0);
        live_state(&mut e);
        assert_eq!(e.arrangement_play(false), reason::OK);
        assert_eq!(e.transport.bpm, 200.0);
        // Into the Rise (and its fill): something is running when it ends.
        run(&mut e, 200_000, |ev| {
            ev[0] == event::FILL_STARTED as f64 && ev[1] == request_id(3, part::FILL) as f64
        });
        assert_eq!(e.active_build(), Some(request_id(3, part::EVENT)), "{name}");
        end(&mut e);
        let evs = events_with_serial(&mut e);
        let ended = evs
            .iter()
            .find(|ev| ev[0] == event::ARRANGEMENT_ENDED as f64);
        assert_eq!(ended.map(|ev| ev[3]), Some(why as f64), "{name}");
        assert!(!e.arrangement_active(), "{name}");
        assert_eq!(e.active_build(), None, "{name}: the Rise is cancelled");
        assert!(
            evs.iter().any(|ev| ev[0] == event::BUILD_CANCELLED as f64),
            "{name}"
        );
        if why == reason::TRACK {
            // The new track brings its own faders and tempo, as any load does.
            assert_eq!(e.transport.bpm, fill_track().bpm, "{name}");
        } else {
            assert_live_state(&e);
        }
        // Play plays on, and a load keeps the transport as it was; the rest stop.
        assert_eq!(
            e.is_playing(),
            why == reason::TRANSPORT || why == reason::TRACK,
            "{name}"
        );
    }
}

#[test]
fn live_commands_are_refused_while_it_plays_and_work_again_after() {
    let mut e = loaded(&demo(), 128, 0);
    assert_eq!(e.arrangement_play(false), reason::OK);
    run(&mut e, 4, |_| false);
    let v = scene(0.1);
    assert_eq!(e.queue_scene(1, 2, &v), reason::ARRANGEMENT);
    assert_eq!(e.queue_fill_at(2, 0, 0, 0), reason::ARRANGEMENT);
    assert_eq!(e.queue_fill_into(3, 0, 0, 0, 4, &v, 0), reason::ARRANGEMENT);
    assert_eq!(e.queue_build(5, 2, &v, &[]), reason::ARRANGEMENT);
    let lanes: Vec<f32> = [vec![1.0, 0.0, 0.0, 256.0], vec![0.0; 256]].concat();
    assert_eq!(e.queue_patterns(6, 2, 0, &lanes), reason::ARRANGEMENT);
    assert!(!e.gesture_begin(7, crate::perform::kind::BEAT_REPEAT));
    assert!(!e.cancel_pending(reason::TRACK));
    assert!(!e.cancel_scene(request_id(0, part::EVENT)));
    assert!(!e.cancel_fill(request_id(1, part::FILL)));
    let pos = e.arrangement_position();
    e.jump(200);
    e.set_loop(1);
    e.brake();
    e.backspin();
    e.scratch_start();
    run(&mut e, 60, |_| false);
    assert!(e.arrangement_active());
    assert!(e.arrangement_position() > pos, "the clock ran on, unmoved");
    assert_eq!(e.transport.loop_steps, 0);
    assert!(!e.transport.in_gesture());
    e.stop();
    e.play();
    assert_eq!(e.queue_scene(1, 2, &v), reason::OK);
    assert_eq!(e.queue_fill_at(2, 0, 0, 0), reason::OK);
}

#[test]
fn a_scenes_lanes_swap_in_on_its_onset_and_back_out_at_the_end_and_the_wrap() {
    let mut e = loaded(&[c(16, cue::SCENE, 0, 1, 0, 0, false)], 32, 0);
    let before = e.track.kick.clone();
    // The scene's kick lane: one hit on every step.
    let lanes: Vec<f32> = [vec![1.0, 0.0, 0.0, 256.0], vec![0.9; 256]].concat();
    assert!(e.arrangement_lanes(0, &lanes));
    assert!(!e.arrangement_lanes(0, &[1.0]), "a bad payload is refused");
    assert_eq!(e.arrangement_play(true), reason::OK);
    let s = e.onset_serial() + 1.0;
    e.trace.clear();
    let evs = run(&mut e, 200_000, |ev| {
        ev[0] == event::ARRANGEMENT_WRAPPED as f64 && ev[2] == 3.0
    });
    let applied: Vec<i64> = evs
        .iter()
        .filter(|ev| ev[0] == event::PATTERNS_APPLIED as f64)
        .map(|ev| (ev[4] - s) as i64)
        .collect();
    assert_eq!(applied, [16, 48], "every pass");
    // Kicks: the groove's (every 4th step) for bar 1 of each pass, every step in bar 2.
    let kicks: Vec<usize> = e
        .trace
        .iter()
        .filter_map(|t| match *t {
            Trace::Drum(0, step, _) => Some(step),
            _ => None,
        })
        .collect();
    let pass: Vec<usize> = (0..16).step_by(4).chain(16..32).collect();
    assert_eq!(&kicks[..pass.len()], &pass[..]);
    assert_eq!(
        &kicks[pass.len()..2 * pass.len()],
        &pass[..],
        "the second pass the same"
    );
    assert_eq!(
        e.track.kick, before,
        "bar 1 of the third pass: the track's own lane"
    );
    e.stop();
    assert_eq!(e.track.kick, before);
    events_with_serial(&mut e);
    // Played again, the lanes are the cue's again.
    let (evs, _) = play_through(&mut e);
    assert!(evs.iter().any(is(event::PATTERNS_APPLIED)));
    assert_eq!(e.track.kick, before);
}

#[test]
#[allow(clippy::type_complexity)]
fn a_program_is_checked_whole_before_it_is_kept() {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    let h = header(64, 0, end_mode::STOP);
    let v = vectors();
    let ok = flat(&[c(4, cue::SCENE, 0, 1, 0, 0, false)]);
    assert_eq!(e.arrangement_load(&h, &ok, &v), reason::OK);
    let bad: Vec<(&str, Vec<f64>, Vec<f64>, Vec<f32>)> = vec![
        (
            "version",
            {
                let mut h = h.clone();
                h[0] = 2.0;
                h
            },
            ok.clone(),
            v.clone(),
        ),
        (
            "length 0",
            {
                let mut h = h.clone();
                h[1] = 0.0;
                h
            },
            ok.clone(),
            v.clone(),
        ),
        (
            "bpm",
            {
                let mut h = h.clone();
                h[2] = 500.0;
                h
            },
            ok.clone(),
            v.clone(),
        ),
        (
            "division",
            {
                let mut h = h.clone();
                h[5] = 3.0;
                h
            },
            ok.clone(),
            v.clone(),
        ),
        ("short header", h[..7].to_vec(), ok.clone(), v.clone()),
        ("no vectors", h.clone(), ok.clone(), Vec::new()),
        ("bad vector", h.clone(), ok.clone(), {
            let mut v = v.clone();
            v[0] = 2.0;
            v
        }),
        (
            "vector index",
            h.clone(),
            flat(&[c(4, cue::SCENE, 0, 9, 0, 0, false)]),
            v.clone(),
        ),
        (
            "unsorted",
            h.clone(),
            flat(&[
                c(8, cue::SCENE, 0, 1, 0, 0, false),
                c(4, cue::SCENE, 1, 1, 0, 0, false),
            ]),
            v.clone(),
        ),
        (
            "past the end",
            h.clone(),
            flat(&[c(64, cue::SCENE, 0, 1, 0, 0, false)]),
            v.clone(),
        ),
        (
            "fill off its bar",
            h.clone(),
            flat(&[c(4, cue::FILL, 0, 0, 0, 0, false)]),
            v.clone(),
        ),
        (
            "beat fill off beat 4",
            h.clone(),
            flat(&[c(16, cue::FILL, 0, 0, 1, 0, false)]),
            v.clone(),
        ),
        (
            "no such fill",
            h.clone(),
            flat(&[[16.0, 2.0, 0.0, 0.0, 5.0, 0.0, 0.0, 0.0]]),
            v.clone(),
        ),
        (
            "Fill into landing on the end",
            h.clone(),
            flat(&[c(48, cue::FILL_INTO, 0, 1, 0, 0, false)]),
            v.clone(),
        ),
        (
            "Rise landing on the end",
            h.clone(),
            flat(&[c(32, cue::RISE, 0, 1, 0, 2, false)]),
            v.clone(),
        ),
        (
            "Rise of 3 bars",
            h.clone(),
            flat(&[c(0, cue::RISE, 0, 1, 0, 3, false)]),
            v.clone(),
        ),
        (
            "repeat off its grid",
            h.clone(),
            flat(&[c(3, cue::REPEAT_ON, 0, 0, 0, 4, false)]),
            v.clone(),
        ),
        (
            "unknown kind",
            h.clone(),
            flat(&[c(4, 9, 0, 1, 0, 0, false)]),
            v.clone(),
        ),
        ("ragged cues", h.clone(), ok[..7].to_vec(), v.clone()),
    ];
    for (name, h, cues, v) in bad {
        assert_eq!(e.arrangement_load(&h, &cues, &v), reason::INVALID, "{name}");
    }
    // The good one is still loaded.
    assert_eq!(e.arrangement_length(), 64);
    assert_eq!(e.arrangement_play(false), reason::OK);
}

#[test]
fn ordinary_playback_reports_no_arrangement() {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    e.play();
    let evs = run(&mut e, 400, |_| false);
    assert!(evs
        .iter()
        .all(|ev| ev[0] < event::ARRANGEMENT_STARTED as f64
            || ev[0] > event::ARRANGEMENT_ENDED as f64));
    assert_eq!(e.arrangement_position(), -1);
    assert_eq!(e.arrangement_pass(), 0);
    assert!(!e.arrangement_stop());
    assert_eq!(e.arrangement_play(false), reason::INVALID, "nothing loaded");
    assert!(e.is_playing());
}

#[test]
fn a_render_ends_with_its_tails_and_restores_nothing() {
    let mut e = Engine::new(48_000.0);
    e.load_track(fill_track());
    live_state(&mut e);
    let cues = flat(&[c(4, cue::SCENE, 0, 1, 0, 0, false)]);
    assert_eq!(
        e.arrangement_load(&header(16, 0, end_mode::TAIL), &cues, &vectors()),
        reason::OK
    );
    assert_eq!(e.arrangement_play(false), reason::OK);
    run(&mut e, 200_000, is(event::ARRANGEMENT_ENDED));
    assert!(!e.is_playing());
    assert_eq!(e.transport.bpm, 200.0, "left as the arrangement played it");
    assert!((e.base()[0] - 0.3).abs() < 1e-6);
}
