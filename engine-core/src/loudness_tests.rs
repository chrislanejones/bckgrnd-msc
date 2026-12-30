//! The meter against the EBU's published cases (Tech 3341, 3342 signals described in
//! text) and its own promises. Agreement with ffmpeg's `ebur128` on real renders is
//! `tools/check-loudness.mjs`.

use super::*;

const RATES: [f32; 2] = [44_100.0, 48_000.0];

/// (seconds, dBFS peak) stretches of a sine, in both channels.
fn sine(rate: f32, hz: f64, parts: &[(f64, f64)]) -> Vec<f32> {
    let mut out = Vec::new();
    for &(seconds, db) in parts {
        let gain = 10f64.powf(db / 20.0);
        for _ in 0..(seconds * rate as f64).round() as usize {
            let n = out.len() as f64;
            out.push((gain * (2.0 * PI * hz * n / rate as f64).sin()) as f32);
        }
    }
    out
}

fn read(m: &LoudnessMeter) -> [f32; READING_LEN] {
    let mut out = [0.0; READING_LEN];
    m.read_into(&mut out);
    out
}

fn measure(rate: f32, x: &[f32]) -> [f32; READING_LEN] {
    let mut m = LoudnessMeter::new(rate);
    for block in x.chunks(128) {
        m.process(block, block);
    }
    read(&m)
}

#[track_caller]
fn near(got: f32, want: f32, within: f32) {
    assert!(
        (got - want).abs() <= within,
        "{got} is not {want} ±{within}"
    );
}

#[test]
fn steady_tones_read_their_level_in_every_window() {
    // Tech 3341 cases 1 and 2: 1 kHz stereo at -23 and -33 dBFS.
    for rate in RATES {
        for level in [-23.0, -33.0] {
            let r = measure(rate, &sine(rate, 1000.0, &[(20.0, level)]));
            for window in [MOMENTARY, SHORT_TERM, INTEGRATED] {
                near(r[window], level as f32, 0.1);
            }
            near(r[SECONDS], 20.0, 0.001);
        }
    }
}

#[test]
fn the_relative_gate_drops_quiet_stretches() {
    // Cases 3, 4 and 5.
    let cases: [&[(f64, f64)]; 3] = [
        &[(10.0, -36.0), (60.0, -23.0), (10.0, -36.0)],
        &[
            (10.0, -72.0),
            (10.0, -36.0),
            (60.0, -23.0),
            (10.0, -36.0),
            (10.0, -72.0),
        ],
        &[(20.0, -26.0), (20.1, -20.0), (20.0, -26.0)],
    ];
    for rate in RATES {
        for parts in cases {
            near(
                measure(rate, &sine(rate, 1000.0, parts))[INTEGRATED],
                -23.0,
                0.1,
            );
        }
    }
}

#[test]
fn levels_either_side_of_the_relative_gate_are_told_apart() {
    // The gate lands between two quiet stretches 0.08 dB apart. Worked out block by block:
    // the louder one counts, the quieter one doesn't.
    for rate in RATES {
        let x = sine(
            rate,
            1000.0,
            &[(30.0, -40.09), (30.0, -40.01), (6.0, -19.96)],
        );
        near(measure(rate, &x)[INTEGRATED], -27.606, 0.1);
    }
}

#[test]
fn k_weighting_matches_the_printed_coefficients_at_48k() {
    let [shelf, highpass] = k_weighting(48_000.0);
    let near = |a: f64, b: f64| assert!((a - b).abs() < 1e-8, "{a} {b}");
    for (a, b) in shelf
        .b
        .iter()
        .zip([1.53512485958697, -2.69169618940638, 1.19839281085285])
    {
        near(*a, b);
    }
    for (a, b) in shelf.a.iter().zip([-1.69065929318241, 0.73248077421585]) {
        near(*a, b);
    }
    for (a, b) in highpass.b.iter().zip([1.0, -2.0, 1.0]) {
        near(*a, b);
    }
    for (a, b) in highpass.a.iter().zip([-1.99004745483398, 0.99007225036621]) {
        near(*a, b);
    }
}

#[test]
fn true_peak_sees_between_the_samples() {
    // A quarter-rate sine at 45 degrees: every sample is 3 dB under the wave's peak.
    for rate in RATES {
        let n = rate as usize;
        let x: Vec<f32> = (0..n)
            .map(|i| {
                // Fade in and out: an abrupt start really does overshoot.
                let fade = (i.min(n - 1 - i) as f64 / 2000.0).min(1.0);
                (0.5 * fade * (PI / 2.0 * i as f64 + PI / 4.0).sin()) as f32
            })
            .collect();
        let sample_peak = x.iter().fold(0.0f32, |a, v| a.max(v.abs()));
        near(20.0 * sample_peak.log10(), -9.03, 0.01);
        near(measure(rate, &x)[TRUE_PEAK], -6.02, 0.1);
    }
}

#[test]
fn finish_sees_a_peak_after_the_last_samples() {
    for rate in RATES {
        let mut x = vec![0.0f32; rate as usize];
        x.extend([0.9, 0.9]);
        let mut m = LoudnessMeter::new(rate);
        m.process(&x, &x);
        let before = read(&m);
        near(before[TRUE_PEAK], -0.915, 0.01);
        m.finish();
        let after = read(&m);
        near(after[TRUE_PEAK], 1.097, 0.05);
        assert_eq!(after[SECONDS], before[SECONDS]);
        assert_eq!(after[SHORT_TERM].to_bits(), before[SHORT_TERM].to_bits());
        assert_eq!(after[INTEGRATED].to_bits(), before[INTEGRATED].to_bits());
    }
}

#[test]
fn no_reading_is_not_silence_and_silence_is_not_a_level() {
    let mut m = LoudnessMeter::new(48_000.0);
    let r = read(&m);
    assert!(r[MOMENTARY].is_nan() && r[SHORT_TERM].is_nan() && r[INTEGRATED].is_nan());
    assert_eq!(r[TRUE_PEAK], SILENCE);
    let zeros = vec![0.0; 48_000 * 4];
    m.process(&zeros, &zeros);
    let r = read(&m);
    assert_eq!([r[MOMENTARY], r[SHORT_TERM], r[TRUE_PEAK]], [SILENCE; 3]);
    assert!(r[INTEGRATED].is_nan(), "all of it is under the gate");
}

#[test]
fn block_size_does_not_matter_and_reset_is_new() {
    let x = sine(44_100.0, 440.0, &[(2.0, -12.0), (2.0, -30.0)]);
    let whole = {
        let mut m = LoudnessMeter::new(44_100.0);
        m.process(&x, &x);
        read(&m).map(f32::to_bits)
    };
    for size in [1, 7, 128, 4096] {
        let mut m = LoudnessMeter::new(44_100.0);
        m.process(&[0.9; 5000], &[-0.9; 5000]);
        m.reset();
        x.chunks(size).for_each(|b| m.process(b, b));
        assert_eq!(read(&m).map(f32::to_bits), whole, "blocks of {size}");
    }
}

#[test]
fn channels_add_and_bad_samples_are_silence() {
    let x = sine(48_000.0, 1000.0, &[(2.0, -20.0)]);
    let quiet = vec![0.0; x.len()];
    let mut one = LoudnessMeter::new(48_000.0);
    one.process(&x, &quiet);
    near(
        read(&one)[INTEGRATED],
        measure(48_000.0, &x)[INTEGRATED] - 3.01,
        0.05,
    );

    let mut m = LoudnessMeter::new(48_000.0);
    m.process(
        &[f32::NAN, f32::INFINITY, 0.1],
        &[f32::NEG_INFINITY, 0.1, f32::NAN],
    );
    m.process(&x, &x);
    let r = read(&m);
    assert!(
        r.iter().all(|v| v.is_finite() || v.is_nan()) && r[INTEGRATED].is_finite(),
        "{r:?}"
    );
    near(r[TRUE_PEAK], -20.0, 0.1);
}

#[test]
fn an_overload_past_the_last_bin_still_reads() {
    let x = vec![100.0f32; 48_000];
    let alternating: Vec<f32> = x
        .iter()
        .enumerate()
        .map(|(i, v)| if i % 40 < 20 { *v } else { -v })
        .collect();
    let r = measure(48_000.0, &alternating);
    assert!(r[INTEGRATED] > 30.0 && r[INTEGRATED].is_finite(), "{r:?}");
}
