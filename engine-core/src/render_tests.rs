//! Night 14: the arrangement rendered offline (`docs/NIGHT14_SPEC.md`), on the Night 13
//! cue player (`arrange.rs`): no second scheduler. These tests hold the render to what
//! the WAV export promises:
//!
//! - the music is exactly as long as the engine's own clock says, cut on the sample of
//!   the end onset ([`Engine::arrangement_end_offset`]), at 44.1 and 48 kHz, with swing;
//! - the same arrangement renders to the same bytes every time, at any block size, after
//!   a [`Engine::reset_noise`], however much the thread rendered before;
//! - after the end, the effects ring on and only decay: no new notes;
//! - the end offset is -1 until the arrangement plays to its end, and when anything else
//!   ends it.

use super::*;
use crate::arrange::{cue, refusal, COMPLETE, CUE_WIDTH};
use crate::fill_tests::fill_track;
use crate::scene_tests::{events_with_serial, scene};
use crate::scheduler::{event, EVENT_WIDTH};

type Ev = [f64; EVENT_WIDTH];

fn scenes() -> Vec<f32> {
    [0.1, 0.3, 0.5, 0.9]
        .iter()
        .flat_map(|&k| scene(k))
        .collect()
}

fn c(v: &[f32]) -> [f32; CUE_WIDTH] {
    let mut a = [0.0; CUE_WIDTH];
    a[..v.len()].copy_from_slice(v);
    a
}

/// One of every cue kind in 8 bars: a scene, a bar fill, a Fill into Drop, a Rise into
/// Build with a fill, a 1/8 repeat.
fn demo() -> Vec<f32> {
    [
        c(&[cue::SCENE as f32, 4.0, 1.0, 0.0]),
        c(&[cue::FILL as f32, 16.0, 0.0, 0.0, -1.0, 0.0]),
        c(&[cue::FILL as f32, 32.0, 0.0, 0.0, 3.0, 1.0]),
        c(&[cue::RISE as f32, 64.0, 2.0, 2.0, 0.0, 0.0, 0.0]),
        c(&[cue::REPEAT as f32, 100.0, 8.0, 8.0]),
    ]
    .concat()
}

/// The first `n` cues of [`demo`].
fn first(n: usize) -> Vec<f32> {
    demo()[..n * CUE_WIDTH].to_vec()
}

fn engine(rate: f32, bpm: f32, swing: f32, cues: &[f32], len: u32) -> Engine {
    let mut e = Engine::new(rate);
    e.load_track(fill_track());
    e.set_bpm(bpm);
    e.set_swing(swing);
    assert_eq!(e.arrangement_load(cues, &scenes(), len), refusal::OK);
    e
}

/// What `renderArrangement` (frontend/lib/arrangement-renderer.ts) does, in blocks of
/// `block`: reset the noise, play, render until the arrangement has ended, note the end
/// sample, then `tail` more frames. Returns the interleaved samples, the music's length
/// in frames and every event.
fn render(e: &mut Engine, block: usize, tail: usize) -> (Vec<f32>, usize, Vec<Ev>) {
    e.reset_noise();
    assert!(e.arrangement_play());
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
        if music.is_none() && !e.arrangement_playing() {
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

fn same(a: &[f32], b: &[f32]) -> bool {
    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| x.to_bits() == y.to_bits())
}

#[test]
fn the_music_ends_on_the_end_onsets_sample_at_either_rate_and_with_swing() {
    for (rate, bpm, swing) in [
        (48_000.0f32, 200.0f32, 0.0f32),
        (44_100.0, 200.0, 0.0),
        (48_000.0, 123.0, 0.37),
        (44_100.0, 97.0, 0.22),
    ] {
        let mut e = engine(rate, bpm, swing, &demo(), 128);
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
        assert_eq!(
            (end[2], end[3]),
            (COMPLETE as f64, 127.0),
            "played to its end, last step 127"
        );
    }
}

#[test]
fn a_render_is_the_same_bytes_every_time_and_at_any_block_size() {
    let tail = 48_000;
    let (one, m1, _) = render(&mut engine(48_000.0, 200.0, 0.0, &demo(), 128), 128, tail);
    // The thread's noise has moved on by a whole render: the reset puts it back.
    let (two, m2, _) = render(&mut engine(48_000.0, 200.0, 0.0, &demo(), 128), 128, tail);
    let (odd, m3, _) = render(&mut engine(48_000.0, 200.0, 0.0, &demo(), 128), 37, tail);
    let (big, m4, _) = render(&mut engine(48_000.0, 200.0, 0.0, &demo(), 128), 4096, tail);
    assert_eq!((m2, m3, m4), (m1, m1, m1));
    assert!(same(&one, &two), "the same bytes twice on one thread");
    assert!(same(&one, &odd), "the same bytes in 37-frame blocks");
    assert!(same(&one, &big), "the same bytes in 4096-frame blocks");
    assert_eq!(one.len(), (m1 + tail) * 2);
    assert!(energy(&one) > 1e-6, "it is not silence");
}

#[test]
fn without_the_reset_a_second_render_on_the_thread_differs() {
    // Why the reset exists: the noise stream is the thread's (PARKING_LOT, Night 11).
    let (a, _, _) = render(&mut engine(48_000.0, 200.0, 0.0, &first(2), 32), 128, 0);
    let mut e = engine(48_000.0, 200.0, 0.0, &first(2), 32);
    assert!(e.arrangement_play());
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    let mut b = Vec::new();
    while e.arrangement_playing() {
        e.process(&mut l, &mut r);
        for i in 0..128 {
            b.push(l[i]);
            b.push(r[i]);
        }
    }
    assert!(a.iter().zip(&b).any(|(x, y)| x.to_bits() != y.to_bits()));
}

#[test]
fn the_tail_rings_after_the_end_and_only_decays() {
    let tail = 96_000;
    let (kept, m1, _) = render(&mut engine(48_000.0, 200.0, 0.0, &first(2), 64), 128, tail);
    let (cut, m2, _) = render(&mut engine(48_000.0, 200.0, 0.0, &first(2), 64), 128, 0);
    assert_eq!(m1, m2, "the same end sample with and without the tail");
    let music = m1 * 2;
    assert!(
        same(&kept[..music], &cut),
        "with and without the tail differ only after the end sample"
    );
    // The first quarter second after the end rings; the last quarter second of the two
    // is quieter: no new notes start in the tail.
    let window = 12_000 * 2;
    let rung = energy(&kept[music..music + window]);
    let late = energy(&kept[kept.len() - window..]);
    assert!(rung > 1e-9, "the effects ring on: {rung}");
    assert!(late < rung, "it only decays: {late} < {rung}");
}

#[test]
fn the_end_offset_is_minus_one_until_it_ends_and_again_from_the_next_play() {
    let mut e = engine(48_000.0, 200.0, 0.0, &[], 16);
    assert_eq!(e.arrangement_end_offset(), -1);
    let (_, music, _) = render(&mut e, 128, 0);
    assert!(e.arrangement_end_offset() >= 0);
    assert_eq!(music, clock_frames(48_000.0, 200.0, 0.0, 16));
    assert!(e.arrangement_play());
    assert_eq!(e.arrangement_end_offset(), -1);
    // Stopped by hand, it never reached its end: still -1.
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    e.process(&mut l, &mut r);
    e.stop();
    assert!(!e.arrangement_playing());
    assert_eq!(e.arrangement_end_offset(), -1);
}
