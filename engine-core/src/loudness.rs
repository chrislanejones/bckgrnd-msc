//! Loudness metering (Night 25, version 1.1; ADR-039, `contracts/loudness.json`).
//!
//! ITU-R BS.1770-4 with the EBU R128 windows, over a stereo signal somebody else
//! rendered. It **only listens**: nothing here is in the audio path, and an engine that
//! was never asked for a meter runs none of it.
//!
//! - **K-weighting.** The standard's shelf and highpass, designed for the running rate, so
//!   44.1 and 48 kHz read alike.
//! - **Windows.** Momentary 400 ms and short-term 3 s, both moving in 100 ms steps.
//!   Integrated over 400 ms blocks with 75% overlap, gated at -70 LUFS and then 10 LU
//!   under the mean of what is left.
//! - **Integrated memory is constant.** Blocks go into 0.01 LU bins that keep their energy
//!   sum, so the only approximation is which side of the relative gate one bin falls. That
//!   can matter only for a stretch within 0.01 LU of the gate. (ffmpeg's bins are as wide.)
//! - **True peak** by 4x oversampling, on the unweighted signal. It runs about 12 samples
//!   behind; `finish` catches up at the end of a file.
//! - **Real-time safe.** Fixed-size state, no allocation after `new`, no locks, no logging.
//!   A non-finite sample is measured as silence.

use std::f64::consts::PI;
#[cfg(target_arch = "wasm32")]
use wasm_bindgen::prelude::*;

/// Digital silence: the level the other meters report for it too.
pub const SILENCE: f32 = -160.0;
/// The absolute gate, in LUFS.
pub const ABSOLUTE_GATE: f64 = -70.0;
/// The relative gate under the ungated mean, in LU.
pub const RELATIVE_GATE: f64 = -10.0;

/// `read_into`'s order: `contracts/loudness.json` `reading`.
pub const READING_LEN: usize = 5;
pub const MOMENTARY: usize = 0;
pub const SHORT_TERM: usize = 1;
pub const INTEGRATED: usize = 2;
pub const TRUE_PEAK: usize = 3;
pub const SECONDS: usize = 4;

/// 100 ms steps in the momentary and short-term windows.
const MOMENTARY_STEPS: usize = 4;
const SHORT_STEPS: usize = 30;
/// 0.01 LU bins from -70 to +10 LUFS; louder blocks share the last.
const BINS: usize = 8000;
const BINS_PER_LU: f64 = 100.0;

const OVERSAMPLE: usize = 4;
/// Taps per interpolated phase. Phase 0 is the sample itself.
const TAPS: usize = 24;

fn lufs(energy: f64) -> f64 {
    -0.691 + 10.0 * energy.log10()
}
fn energy(lufs: f64) -> f64 {
    10f64.powf((lufs + 0.691) / 10.0)
}

/// Direct form II transposed, in f64: the 38 Hz highpass is too close to the unit circle
/// at 48 kHz for f32 to measure a quiet signal well.
#[derive(Clone, Copy)]
struct Section {
    b: [f64; 3],
    a: [f64; 2],
    z: [[f64; 2]; 2],
}

impl Section {
    fn new(b: [f64; 3], a: [f64; 3]) -> Self {
        Self {
            b: b.map(|v| v / a[0]),
            a: [a[1] / a[0], a[2] / a[0]],
            z: [[0.0; 2]; 2],
        }
    }

    #[inline]
    fn process(&mut self, ch: usize, x: f64) -> f64 {
        let z = &mut self.z[ch];
        let y = self.b[0] * x + z[0];
        z[0] = self.b[1] * x - self.a[0] * y + z[1];
        z[1] = self.b[2] * x - self.a[1] * y;
        y
    }

    /// Drop a tail too small to matter before it turns into slow subnormals.
    fn settle(&mut self) {
        for z in self.z.iter_mut().flatten() {
            if z.abs() < 1e-30 {
                *z = 0.0;
            }
        }
    }
}

/// The standard's two stages from their analogue prototypes. At 48 kHz these are the
/// coefficients it prints.
fn k_weighting(rate: f64) -> [Section; 2] {
    let k = (PI * 1681.974450955533 / rate).tan();
    let q = 0.7071752369554196;
    let vh = 10f64.powf(3.999843853973347 / 20.0);
    let vb = vh.powf(0.4996667741545416);
    let shelf = Section::new(
        [
            vh + vb * k / q + k * k,
            2.0 * (k * k - vh),
            vh - vb * k / q + k * k,
        ],
        [
            1.0 + k / q + k * k,
            2.0 * (k * k - 1.0),
            1.0 - k / q + k * k,
        ],
    );
    let k = (PI * 38.13547087602444 / rate).tan();
    let q = 0.5003270373238773;
    let a0 = 1.0 + k / q + k * k;
    // The standard's numerator is 1, -2, 1 as printed, not divided by a0.
    let highpass = Section::new(
        [a0, -2.0 * a0, a0],
        [a0, 2.0 * (k * k - 1.0), 1.0 - k / q + k * k],
    );
    [shelf, highpass]
}

/// Blackman-Harris windowed sinc for the three points between two samples.
fn interpolator() -> [[f32; TAPS]; OVERSAMPLE - 1] {
    let mut out = [[0.0; TAPS]; OVERSAMPLE - 1];
    for (p, taps) in out.iter_mut().enumerate() {
        let offset = (p + 1) as f64 / OVERSAMPLE as f64;
        let mut row = [0.0f64; TAPS];
        for (i, tap) in row.iter_mut().enumerate() {
            let x = i as f64 - (TAPS / 2 - 1) as f64 - offset;
            let w = 2.0 * PI * (x / TAPS as f64 + 0.5);
            let window =
                0.35875 - 0.48829 * w.cos() + 0.14128 * (2.0 * w).cos() - 0.01168 * (3.0 * w).cos();
            *tap = window * (PI * x).sin() / (PI * x);
        }
        let sum: f64 = row.iter().sum();
        for (tap, v) in taps.iter_mut().zip(row) {
            *tap = (v / sum) as f32;
        }
    }
    out
}

/// One stereo meter.
#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
pub struct LoudnessMeter {
    rate: f64,
    filters: [Section; 2],
    step_frames: usize,
    step_at: usize,
    step_energy: f64,
    /// Mean square of each of the last 3 s of steps, a ring.
    steps: [f64; SHORT_STEPS],
    steps_seen: u64,
    counts: [u32; BINS],
    sums: [f64; BINS],
    taps: [[f32; TAPS]; OVERSAMPLE - 1],
    /// Written twice, `TAPS` apart, so the newest `TAPS` samples are always contiguous.
    history: [[f32; TAPS * 2]; 2],
    history_at: usize,
    peak: f32,
    frames: u64,
}

#[cfg_attr(target_arch = "wasm32", wasm_bindgen)]
impl LoudnessMeter {
    /// Measure one block. The slices are read, never written.
    pub fn process(&mut self, left: &[f32], right: &[f32]) {
        for (&l, &r) in left.iter().zip(right) {
            let mut sum = 0.0;
            self.advance();
            for (ch, x) in [l, r].into_iter().enumerate() {
                let x = if x.is_finite() { x } else { 0.0 };
                let y = self.filters[0].process(ch, x as f64);
                let y = self.filters[1].process(ch, y);
                sum += y * y;
                self.track_peak(ch, x);
            }
            self.step_energy += sum;
            self.step_at += 1;
            if self.step_at == self.step_frames {
                self.finish_step();
            }
        }
        self.frames += left.len().min(right.len()) as u64;
    }

    /// Momentary, short-term and integrated LUFS, the true peak in dBTP and the seconds
    /// measured. NaN is "no reading yet" (a window not filled, nothing over the gate);
    /// `SILENCE` is a measured silence.
    /// The end of a file: include what its last samples still do to the true peak, as if
    /// silence followed. The time, the windows and the integrated reading don't move.
    pub fn finish(&mut self) {
        for _ in 0..TAPS {
            self.advance();
            self.track_peak(0, 0.0);
            self.track_peak(1, 0.0);
        }
    }

    pub fn read_into(&self, out: &mut [f32]) {
        let values = [
            self.window(MOMENTARY_STEPS),
            self.window(SHORT_STEPS),
            self.integrated(),
            if self.peak > 0.0 {
                (20.0 * self.peak.log10()).max(SILENCE)
            } else {
                SILENCE
            },
            (self.frames as f64 / self.rate) as f32,
        ];
        for (o, v) in out.iter_mut().zip(values) {
            *o = v;
        }
    }

    /// Start again, as new.
    pub fn reset(&mut self) {
        *self = Self {
            filters: k_weighting(self.rate),
            taps: self.taps,
            ..Self::blank(self.rate)
        };
    }
}

impl LoudnessMeter {
    pub fn new(sample_rate: f32) -> Self {
        let rate = sample_rate as f64;
        Self {
            taps: interpolator(),
            ..Self::blank(rate)
        }
    }

    fn blank(rate: f64) -> Self {
        Self {
            rate,
            filters: k_weighting(rate),
            step_frames: ((rate / 10.0).round() as usize).max(1),
            step_at: 0,
            step_energy: 0.0,
            steps: [0.0; SHORT_STEPS],
            steps_seen: 0,
            counts: [0; BINS],
            sums: [0.0; BINS],
            taps: [[0.0; TAPS]; OVERSAMPLE - 1],
            history: [[0.0; TAPS * 2]; 2],
            history_at: 0,
            peak: 0.0,
            frames: 0,
        }
    }

    /// Make room for the next sample of each channel.
    #[inline]
    fn advance(&mut self) {
        self.history_at += 1;
        if self.history_at == TAPS {
            self.history_at = 0;
        }
    }

    #[inline]
    fn track_peak(&mut self, ch: usize, x: f32) {
        let at = self.history_at;
        let history = &mut self.history[ch];
        history[at] = x;
        history[at + TAPS] = x;
        let mut peak = self.peak.max(x.abs());
        let recent = &history[at + 1..at + 1 + TAPS];
        for taps in &self.taps {
            let v: f32 = taps.iter().zip(recent).map(|(t, s)| t * s).sum();
            peak = peak.max(v.abs());
        }
        self.peak = peak;
    }

    fn finish_step(&mut self) {
        let mean = self.step_energy / self.step_frames as f64;
        self.steps[(self.steps_seen % SHORT_STEPS as u64) as usize] = mean;
        self.steps_seen += 1;
        self.step_at = 0;
        self.step_energy = 0.0;
        self.filters.iter_mut().for_each(Section::settle);
        if let Some(block) = self.window_energy(MOMENTARY_STEPS) {
            let level = lufs(block);
            if level > ABSOLUTE_GATE {
                let bin = ((level - ABSOLUTE_GATE) * BINS_PER_LU) as usize;
                let bin = bin.min(BINS - 1);
                self.counts[bin] = self.counts[bin].saturating_add(1);
                self.sums[bin] += block;
            }
        }
    }

    /// Mean square over the last `n` steps, or `None` before there are that many.
    fn window_energy(&self, n: usize) -> Option<f64> {
        if self.steps_seen < n as u64 {
            return None;
        }
        let sum: f64 = (1..=n as u64)
            .map(|back| self.steps[((self.steps_seen - back) % SHORT_STEPS as u64) as usize])
            .sum();
        Some(sum / n as f64)
    }

    fn window(&self, n: usize) -> f32 {
        match self.window_energy(n) {
            None => f32::NAN,
            Some(e) if e > 0.0 => (lufs(e) as f32).max(SILENCE),
            Some(_) => SILENCE,
        }
    }

    fn integrated(&self) -> f32 {
        let mean = |gate: f64| {
            let (mut count, mut sum) = (0u64, 0.0);
            for (&n, &e) in self.counts.iter().zip(&self.sums) {
                if n > 0 && e / n as f64 > gate {
                    count += n as u64;
                    sum += e;
                }
            }
            (count > 0).then(|| sum / count as f64)
        };
        match mean(0.0).and_then(|all| mean(energy(lufs(all) + RELATIVE_GATE))) {
            Some(e) => lufs(e) as f32,
            None => f32::NAN,
        }
    }
}

#[cfg(test)]
#[path = "loudness_tests.rs"]
mod tests;
