//! Night 14: the arrangement rendered offline (`docs/NIGHT14_SPEC.md`). The offline
//! render is the Night 13 player run in end mode TAIL: no second scheduler. These tests
//! hold the render to what the WAV export promises:
//!
//! - the music is exactly as long as the engine's own clock says, cut on the sample of
//!   the end onset ([`Engine::arrangement_end_offset`]), at 44.1 and 48 kHz, with swing;
//! - the same program renders to the same bytes every time, at any block size, after a
//!   [`Engine::reset_noise`], however much the thread rendered before;
//! - with the tail, the effects ring on after the end; the music before the end sample
//!   is the same whether the tail is kept (TAIL) or cut (STOP);
//! - cues land on their exact positions across the source track's loop boundaries,
//!   whole song passes and an initial loop alike.

use super::*;
use crate::arrangement::{cue, end_mode, part, request_id};
use crate::fill_tests::fill_track;
use crate::scene_tests::{events_with_serial, scene};
use crate::scheduler::{event, reason, EVENT_WIDTH};

type Ev = [f64; EVENT_WIDTH];

fn header(length: u32, bpm: f64, swing: f64, loop_bars: u32, end: u8) -> Vec<f64> {
    vec![
        1.0,
        length as f64,
        bpm,
        swing,
        loop_bars as f64,
        8.0,
        0.0,
        end as f64,
    ]
}

fn c(at: u32, kind: u8, event: u32, vector: u32, arg: u32) -> [f64; 8] {
    [
        at as f64,
        kind as f64,
        event as f64,
        vector as f64,
        0.0,
        0.0,
        arg as f64,
        0.0,
    ]
}

fn flat(cues: &[[f64; 8]]) -> Vec<f64> {
    cues.iter().flatten().copied().collect()
}

fn vectors() -> Vec<f32> {
    [scene(0.8), scene(0.3), scene(0.5)].concat()
}

/// Every cue kind in 8 bars (the Night 13 demo): scene, fill, Fill into, Rise + Fill,
/// a 1/8 repeat.
fn demo() -> Vec<[f64; 8]> {
    vec![
        c(4, cue::SCENE, 0, 1, 0),
        c(16, cue::FILL, 1, 0, 0),
        c(32, cue::FILL_INTO, 2, 2, 0),
        c(64, cue::RISE, 3, 1, 2),
        c(80, cue::RISE_FILL, 3, 0, 0),
        c(100, cue::REPEAT_ON, 4, 0, 8),
        c(108, cue::REPEAT_OFF, 4, 0, 0),
    ]
}

fn engine(rate: f32, header: &[f64], cues: &[[f64; 8]]) -> Engine {
    let mut e = Engine::new(rate);
    e.load_track(fill_track());
    assert_eq!(
        e.arrangement_load(header, &flat(cues), &vectors()),
        reason::OK
    );
    e
}

/// What `renderArrangement` (frontend/lib/arrangement-renderer.ts) does, in blocks of
/// `block`: play, render until the arrangement has ended, note the end sample, then
/// `tail` more frames. Returns the interleaved samples, the music's length in frames
/// and every event.
fn render(e: &mut Engine, block: usize, tail: usize) -> (Vec<f32>, usize, Vec<Ev>) {
    e.reset_noise();
    assert_eq!(e.arrangement_play(false), reason::OK);
    let mut out = Vec::new();
    let mut evs = Vec::new();
    let (mut l, mut r) = (vec![0.0f32; block], vec![0.0f32; block]);
    let mut done = 0usize;
    let mut music: Option<usize> = None;
    loop {
        let want = match music {
            None => block,
            Some(m) => (m + tail).saturating_sub(done).min(block),
        };
        if want == 0 {
            break;
        }
        e.process(&mut l[..want], &mut r[..want]);
        for i in 0..want {
            out.push(l[i]);
            out.push(r[i]);
        }
        evs.extend(events_with_serial(e));
        if music.is_none() && !e.arrangement_active() {
            let at = e.arrangement_end_offset();
            assert!(
                at >= 0 && (at as usize) < want,
                "the end sample is in this block"
            );
            music = Some(done + at as usize);
        }
        done += want;
        assert!(done < 20_000_000, "the arrangement never ended");
    }
    out.truncate((music.unwrap() + tail) * 2);
    (out, music.unwrap(), evs)
}

/// The engine's own clock, alone: the frame the `steps`th onset (0-based) fires on.
fn clock_frames(rate: f32, bpm: f32, swing: f32, steps: usize) -> usize {
    let mut t = Transport::new(bpm, swing, rate);
    t.start();
    let mut fired = 0;
    let mut frame = 0;
    loop {
        if t.tick().is_some() {
            if fired == steps {
                return frame;
            }
            fired += 1;
        }
        frame += 1;
    }
}

fn energy(s: &[f32]) -> f64 {
    s.iter().map(|v| (*v as f64) * (*v as f64)).sum::<f64>() / s.len().max(1) as f64
}

#[test]
fn the_music_ends_on_the_end_onsets_sample_at_either_rate_and_with_swing() {
    for (rate, bpm, swing) in [
        (48_000.0f32, 200.0f32, 0.0f32),
        (44_100.0, 200.0, 0.0),
        (48_000.0, 123.0, 0.37),
        (44_100.0, 97.0, 0.22),
    ] {
        let h = header(128, bpm as f64, swing as f64, 0, end_mode::TAIL);
        let mut e = engine(rate, &h, &demo());
        let (_, music, evs) = render(&mut e, 128, 0);
        assert_eq!(
            music,
            clock_frames(rate, bpm, swing, 128),
            "{rate} Hz, {bpm} BPM, swing {swing}"
        );
        // Within a sample a step of the nominal length: 128 steps of a 16th.
        let nominal = 128.0 * 15.0 / bpm as f64 * rate as f64;
        assert!(
            (music as f64 - nominal).abs() <= 128.0,
            "{music} vs nominal {nominal}"
        );
        let end = evs
            .iter()
            .find(|ev| ev[0] == event::ARRANGEMENT_ENDED as f64)
            .expect("ended");
        assert_eq!((end[2], end[3]), (128.0, reason::OK as f64));
    }
}

#[test]
fn a_render_is_the_same_bytes_every_time_and_at_any_block_size() {
    let h = header(128, 200.0, 0.0, 0, end_mode::TAIL);
    let tail = 48_000;
    let (first, m1, _) = render(&mut engine(48_000.0, &h, &demo()), 128, tail);
    // The thread's noise has moved on by a whole render: the reset puts it back.
    let (second, m2, _) = render(&mut engine(48_000.0, &h, &demo()), 128, tail);
    let (odd, m3, _) = render(&mut engine(48_000.0, &h, &demo()), 37, tail);
    let (one, m4, _) = render(&mut engine(48_000.0, &h, &demo()), 4096, tail);
    assert_eq!((m1, m2, m3, m4), (m1, m1, m1, m1));
    assert!(first
        .iter()
        .zip(&second)
        .all(|(a, b)| a.to_bits() == b.to_bits()));
    assert!(first
        .iter()
        .zip(&odd)
        .all(|(a, b)| a.to_bits() == b.to_bits()));
    assert!(first
        .iter()
        .zip(&one)
        .all(|(a, b)| a.to_bits() == b.to_bits()));
    assert_eq!(first.len(), (m1 + tail) * 2);
    assert!(energy(&first) > 1e-6, "it is not silence");
}

#[test]
fn without_the_reset_a_second_render_on_the_thread_differs() {
    // Why the reset exists: the noise stream is the thread's (PARKING_LOT, Night 11).
    let h = header(32, 200.0, 0.0, 0, end_mode::TAIL);
    let (a, _, _) = render(&mut engine(48_000.0, &h, &demo()[..2]), 128, 0);
    let mut e = engine(48_000.0, &h, &demo()[..2]);
    assert_eq!(e.arrangement_play(false), reason::OK);
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    let mut b = Vec::new();
    while e.arrangement_active() {
        e.process(&mut l, &mut r);
        for i in 0..128 {
            b.push(l[i]);
            b.push(r[i]);
        }
    }
    assert!(a.iter().zip(&b).any(|(x, y)| x.to_bits() != y.to_bits()));
}

#[test]
fn the_tail_rings_after_the_end_and_the_music_before_it_is_the_same_either_way() {
    let tail = 48_000;
    let (kept, m1, _) = render(
        &mut engine(
            48_000.0,
            &header(64, 200.0, 0.0, 0, end_mode::TAIL),
            &demo()[..2],
        ),
        128,
        tail,
    );
    let (cut, m2, _) = render(
        &mut engine(
            48_000.0,
            &header(64, 200.0, 0.0, 0, end_mode::STOP),
            &demo()[..2],
        ),
        128,
        tail,
    );
    assert_eq!(m1, m2, "the same end sample");
    let music = m1 * 2;
    assert!(
        kept[..music]
            .iter()
            .zip(&cut[..music])
            .all(|(a, b)| a.to_bits() == b.to_bits()),
        "tail on and off differ only after the end sample"
    );
    // The first quarter second after the end: the kept tail rings, Stop's is cleared.
    let window = 12_000 * 2;
    let rung = energy(&kept[music..music + window]);
    let stopped = energy(&cut[music + 2_400..music + window]);
    assert!(rung > 1e-7, "the effects ring on: {rung}");
    assert!(
        stopped < rung / 100.0,
        "stop clears them: {stopped} vs {rung}"
    );
    // And no new notes start in the tail: it only decays.
    let late = energy(&kept[music + window..]);
    assert!(late < rung, "{late} < {rung}");
}

#[test]
fn cues_land_exactly_across_the_source_tracks_loop_boundaries() {
    // 52 bars over a 16-bar song: 3¼ passes of the source. Cues on the last step of a
    // pass, the first of the next, and one past it; fills on the pass lines.
    let cues = vec![
        c(255, cue::SCENE, 0, 1, 0),
        c(256, cue::FILL, 1, 0, 0),
        c(257, cue::SCENE, 2, 2, 0),
        c(511, cue::SCENE, 3, 1, 0),
        c(512, cue::FILL, 4, 0, 0),
        c(768, cue::REPEAT_ON, 5, 0, 8),
        c(776, cue::REPEAT_OFF, 5, 0, 0),
        c(820, cue::SCENE, 6, 2, 0),
    ];
    for (loop_bars, song) in [(0u32, 256u32), (4, 64)] {
        let h = header(832, 200.0, 0.0, loop_bars, end_mode::TAIL);
        let mut e = engine(48_000.0, &h, &cues);
        e.reset_noise();
        assert_eq!(e.arrangement_play(false), reason::OK);
        let s = e.onset_serial() + 1.0;
        let mut evs = Vec::new();
        let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
        while e.arrangement_active() {
            e.process(&mut l, &mut r);
            evs.extend(events_with_serial(&mut e));
        }
        for (ev, p, pos) in [
            (0, part::EVENT, 255u32),
            (1, part::FILL, 256),
            (2, part::EVENT, 257),
            (3, part::EVENT, 511),
            (4, part::FILL, 512),
            (5, part::EVENT, 768),
            (6, part::EVENT, 820),
        ] {
            let id = request_id(ev, p);
            let cue = evs
                .iter()
                .find(|x| x[0] == event::ARRANGEMENT_CUE as f64 && x[1] == id as f64)
                .unwrap_or_else(|| panic!("cue {ev} with loop {loop_bars}"));
            assert_eq!(cue[2], pos as f64, "position");
            assert_eq!(cue[4] - s, pos as f64, "on its own onset");
        }
        // Each scene applies on its position, on the song step the source is at.
        for (ev, pos) in [(0u32, 255u32), (2, 257), (3, 511), (6, 820)] {
            let id = request_id(ev, part::EVENT);
            let applied = evs
                .iter()
                .find(|x| x[0] == event::SCENE_APPLIED as f64 && x[1] == id as f64)
                .unwrap_or_else(|| panic!("scene {ev} with loop {loop_bars}"));
            assert_eq!(
                (applied[2], applied[4] - s),
                ((pos % song) as f64, pos as f64),
                "scene {ev}, loop {loop_bars}"
            );
        }
        // Each fill starts on its position, on the source's bar line.
        for (ev, pos) in [(1u32, 256u32), (4, 512)] {
            let id = request_id(ev, part::FILL);
            let fill = evs
                .iter()
                .find(|x| x[0] == event::FILL_STARTED as f64 && x[1] == id as f64)
                .unwrap_or_else(|| panic!("fill {ev}"));
            assert_eq!((fill[2], fill[4] - s), ((pos % song) as f64, pos as f64));
        }
        let end = evs
            .iter()
            .find(|x| x[0] == event::ARRANGEMENT_ENDED as f64)
            .expect("ended");
        assert_eq!(end[4] - s, 832.0);
    }
}

#[test]
fn the_end_offset_is_minus_one_until_it_ends_and_again_from_the_next_play() {
    let h = header(16, 200.0, 0.0, 0, end_mode::TAIL);
    let mut e = engine(48_000.0, &h, &[]);
    assert_eq!(e.arrangement_end_offset(), -1);
    let (_, music, _) = render(&mut e, 128, 0);
    assert!(e.arrangement_end_offset() >= 0);
    assert_eq!(music, clock_frames(48_000.0, 200.0, 0.0, 16));
    assert_eq!(e.arrangement_play(false), reason::OK);
    assert_eq!(e.arrangement_end_offset(), -1);
    // Stopped by hand, it never reached its end: still -1.
    assert!(e.arrangement_stop());
    assert_eq!(e.arrangement_end_offset(), -1);
}
