//! The mix bus compressor (Night 23, version 1.1; ADR-037, `contracts/dynamics.json`).
//!
//! A user-facing stage on the master, separate from the fixed glue compressor that is
//! part of the instrument's voicing (`Master::comp`, before the saturator). It sits
//! after the EQ and the tape filter and before the master level, so turning the master
//! down does not change how hard it works, and the output limiter stays the last stage.
//!
//! - **Feed-forward, zero lookahead, stereo-linked.** One detector reads the louder of
//!   the two channels; one gain goes to both, so the image does not move.
//! - **Shares the glue compressor's gain curve** ([`knee_reduction_db`]): one soft-knee
//!   rule in the engine, not two.
//! - **Ballistics on the gain reduction**, in dB: the reduction moves toward the curve's
//!   value with the attack time constant when it deepens and the release one when it
//!   recovers, `exp(-1 / (t * sample_rate))`, so the times are the same at any rate.
//! - **Bypass is identity.** Off and settled, [`BusCompressor::idle`] is true and the
//!   master does not call it at all, so a project without dynamics renders bit for bit
//!   as it did before this stage existed. Turning it on or off crossfades over
//!   [`BYPASS_GLIDE`], except before an engine's first sample, where there is nothing to
//!   fade from ([`BusCompressor::settle`]); threshold, ratio, knee, makeup and mix glide over
//!   [`PARAM_GLIDE`]; attack and release take effect at once (they are rates, so a
//!   change cannot step the signal).
//! - **Real-time safe.** Fixed-size state, no allocation, no locks, no logging. A
//!   non-finite input is treated as silence while the stage runs; a refused setting
//!   changes nothing.

use crate::dsp::{flush, knee_reduction_db, Smoothed};

/// The order of [`BusCompressor::set`]'s values: `contracts/dynamics.json` `vector`.
pub const VECTOR_LEN: usize = 8;
pub const ENABLED: usize = 0;
pub const THRESHOLD_DB: usize = 1;
pub const RATIO: usize = 2;
pub const ATTACK_MS: usize = 3;
pub const RELEASE_MS: usize = 4;
pub const KNEE_DB: usize = 5;
pub const MAKEUP_DB: usize = 6;
pub const MIX: usize = 7;

/// Each value's range, in vector order (`enabled` is 0 or 1).
pub const RANGES: [(f32, f32); VECTOR_LEN] = [
    (0.0, 1.0),
    (-60.0, 0.0),
    (1.0, 20.0),
    (0.1, 100.0),
    (20.0, 1000.0),
    (0.0, 12.0),
    (0.0, 12.0),
    (0.0, 1.0),
];

/// Off, with the settings a fresh project starts from (`contracts/dynamics.json`
/// `default`).
pub const DEFAULT: [f32; VECTOR_LEN] = [0.0, -18.0, 2.0, 12.0, 140.0, 6.0, 0.0, 1.0];

/// Time constant of the bypass crossfade, in seconds.
pub const BYPASS_GLIDE: f32 = 0.01;
/// Time constant of the threshold, ratio, knee, makeup and mix glides, in seconds.
pub const PARAM_GLIDE: f32 = 0.02;
/// The detector's floor for silence, in dB: far under any threshold.
pub(crate) const SILENCE_DB: f32 = -160.0;

/// Whether `values` is a complete, finite, in-range setting. `enabled` must be
/// exactly 0 or 1. The same rule the project readers apply; nothing is clamped.
pub fn valid(values: &[f32]) -> bool {
    values.len() == VECTOR_LEN
        && values.iter().all(|v| v.is_finite())
        && (values[ENABLED] == 0.0 || values[ENABLED] == 1.0)
        && values
            .iter()
            .zip(RANGES.iter())
            .all(|(v, (lo, hi))| *lo <= *v && *v <= *hi)
}

#[inline]
pub(crate) fn db_to_gain(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}

/// One-pole coefficient for a time constant in milliseconds.
#[inline]
pub(crate) fn ballistic(ms: f32, sample_rate: f32) -> f32 {
    (-1.0 / ((ms * 0.001).max(1e-6) * sample_rate)).exp()
}

/// One sample of the ballistics: the reduction (dB, 0 or negative) moves toward `target`
/// at the attack rate when it deepens and at the release rate when it recovers. Shared
/// with the kick ducker (`sidechain.rs`).
#[inline]
pub(crate) fn follow(reduction: f32, target: f32, attack: f32, release: f32) -> f32 {
    let coef = if target < reduction { attack } else { release };
    flush(target + coef * (reduction - target)).min(0.0)
}

#[derive(Clone, Debug)]
pub struct BusCompressor {
    sample_rate: f32,
    enabled: bool,
    /// 0 bypassed, 1 fully in. Gliding.
    blend: Smoothed,
    threshold: Smoothed,
    /// `1 / ratio - 1`, glided rather than the ratio so the curve moves evenly.
    slope: Smoothed,
    knee: Smoothed,
    makeup: Smoothed,
    mix: Smoothed,
    attack_coef: f32,
    release_coef: f32,
    /// The gain reduction being applied, in dB (0 or negative).
    reduction: f32,
    /// The deepest reduction since the last [`BusCompressor::take_reduction`].
    deepest: f32,
    /// Whether the stage ran since the last [`BusCompressor::take_reduction`].
    ran: bool,
    /// The one gain the last frame got.
    gain: f32,
    /// The setting as last accepted, in vector order.
    values: [f32; VECTOR_LEN],
}

impl BusCompressor {
    pub fn new(sample_rate: f32) -> Self {
        let sr = if sample_rate > 0.0 {
            sample_rate
        } else {
            48_000.0
        };
        let mut c = Self {
            sample_rate: sr,
            enabled: false,
            blend: Smoothed::new(0.0, BYPASS_GLIDE, sr),
            threshold: Smoothed::new(0.0, PARAM_GLIDE, sr),
            slope: Smoothed::new(0.0, PARAM_GLIDE, sr),
            knee: Smoothed::new(0.0, PARAM_GLIDE, sr),
            makeup: Smoothed::new(0.0, PARAM_GLIDE, sr),
            mix: Smoothed::new(0.0, PARAM_GLIDE, sr),
            attack_coef: 0.0,
            release_coef: 0.0,
            reduction: 0.0,
            deepest: 0.0,
            gain: 1.0,
            ran: false,
            values: DEFAULT,
        };
        c.settle_to(&DEFAULT);
        c
    }

    /// Take a new setting (`contracts/dynamics.json` `vector`). Refused, changing
    /// nothing, unless [`valid`]. While the stage is idle the new values apply at once
    /// (nothing is audible to glide from) and the detector starts from no reduction;
    /// while it runs they glide, and the detector carries on.
    pub fn set(&mut self, values: &[f32]) -> bool {
        if !valid(values) {
            return false;
        }
        let was_idle = self.idle();
        if was_idle {
            self.settle_to(values);
        } else {
            self.threshold.set(values[THRESHOLD_DB]);
            self.slope.set(1.0 / values[RATIO] - 1.0);
            self.knee.set(values[KNEE_DB]);
            self.makeup.set(values[MAKEUP_DB]);
            self.mix.set(values[MIX]);
        }
        self.attack_coef = ballistic(values[ATTACK_MS], self.sample_rate);
        self.release_coef = ballistic(values[RELEASE_MS], self.sample_rate);
        self.enabled = values[ENABLED] == 1.0;
        self.blend.set(if self.enabled { 1.0 } else { 0.0 });
        self.values.copy_from_slice(values);
        true
    }

    /// Jump every glide to `values` and clear the detector. The bypass blend is left
    /// where it is.
    fn settle_to(&mut self, values: &[f32]) {
        let sr = self.sample_rate;
        self.threshold = Smoothed::new(values[THRESHOLD_DB], PARAM_GLIDE, sr);
        self.slope = Smoothed::new(1.0 / values[RATIO] - 1.0, PARAM_GLIDE, sr);
        self.knee = Smoothed::new(values[KNEE_DB], PARAM_GLIDE, sr);
        self.makeup = Smoothed::new(values[MAKEUP_DB], PARAM_GLIDE, sr);
        self.mix = Smoothed::new(values[MIX], PARAM_GLIDE, sr);
        self.attack_coef = ballistic(values[ATTACK_MS], sr);
        self.release_coef = ballistic(values[RELEASE_MS], sr);
        self.reduction = 0.0;
    }

    /// Finish every fade and glide at once. For an engine that has rendered nothing yet
    /// ([`crate::Engine::set_dynamics`]): an export's first kick is then compressed as the
    /// same kick is live, where the fade was over long before Play.
    pub fn settle(&mut self) {
        let values = self.values;
        self.settle_to(&values);
        self.blend.settle();
    }

    /// The setting as last accepted.
    pub fn values(&self) -> [f32; VECTOR_LEN] {
        self.values
    }

    /// Off and fully faded out: the master skips the stage, so its output is its input.
    #[inline]
    pub fn idle(&self) -> bool {
        !self.enabled && self.blend.settled()
    }

    /// Stop and Panic: the meter's reading is cleared, so the next read is NaN
    /// (bypassed) or a fresh value, never a stale one. The sound is left exactly where
    /// it is: Stop lets the voices' release tails run through the master, so the gain
    /// reduction, a bypass fade in either direction and any parameter glide all carry
    /// on. Snapping any of them would step the tails' level. The release time brings
    /// the reduction back to 0 over the silence that follows, and a fade to bypass
    /// still ends idle. The setting itself is the project's and is kept.
    pub fn reset(&mut self) {
        self.deepest = 0.0;
        self.ran = false;
    }

    /// Compress one stereo frame.
    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        if self.idle() {
            return (left, right);
        }
        let blend = self.blend.next();
        let threshold = self.threshold.next();
        let slope = self.slope.next();
        let knee = self.knee.next();
        let makeup = self.makeup.next();
        let mix = self.mix.next();

        let l = if left.is_finite() { left } else { 0.0 };
        let r = if right.is_finite() { right } else { 0.0 };
        let peak = l.abs().max(r.abs());
        let level_db = if peak > 1e-8 {
            20.0 * peak.log10()
        } else {
            SILENCE_DB
        };
        let target = knee_reduction_db(level_db - threshold, knee, slope).min(0.0);
        self.reduction = follow(self.reduction, target, self.attack_coef, self.release_coef);
        self.ran = true;
        if self.reduction < self.deepest {
            self.deepest = self.reduction;
        }

        // Dry/wet and the bypass crossfade fold into one gain for both channels:
        // dry * (1 - mix) + dry * comp * mix, faded in by `blend`.
        let comp = db_to_gain(self.reduction + makeup);
        let gain = 1.0 + blend * mix * (comp - 1.0);
        self.gain = gain;

        if !self.enabled && self.blend.settled() {
            // The fade out just finished: the next frame is the identity path.
            self.reduction = 0.0;
        }
        (l * gain, r * gain)
    }

    /// The gain the last compressed frame got. Meaningless while [`BusCompressor::idle`].
    #[inline]
    pub fn last_gain(&self) -> f32 {
        self.gain
    }

    /// The deepest gain reduction since the last call, in dB (0 or negative), or NaN
    /// if the stage did not run (bypassed): a meter never shows a reading it did not get.
    pub fn take_reduction(&mut self) -> f32 {
        let out = if self.ran { self.deepest } else { f32::NAN };
        self.ran = false;
        self.deepest = 0.0;
        out
    }

    /// The gain reduction applied on the last frame, in dB.
    #[cfg(test)]
    pub fn reduction_db(&self) -> f32 {
        self.reduction
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SR: f32 = 48_000.0;

    fn on(values: [f32; VECTOR_LEN]) -> [f32; VECTOR_LEN] {
        let mut v = values;
        v[ENABLED] = 1.0;
        v
    }

    /// A setting: threshold, ratio, attack, release, knee, makeup, mix; on.
    fn setting(t: f32, ratio: f32, a: f32, rel: f32, knee: f32, makeup: f32, mix: f32) -> [f32; 8] {
        [1.0, t, ratio, a, rel, knee, makeup, mix]
    }

    fn running(sr: f32, v: [f32; 8]) -> BusCompressor {
        let mut c = BusCompressor::new(sr);
        assert!(c.set(&v));
        c
    }

    /// Feed a constant level for `seconds`, returning the last output gain.
    fn hold(c: &mut BusCompressor, level: f32, seconds: f32, sr: f32) -> f32 {
        let n = (seconds * sr) as usize;
        let mut g = 1.0;
        for _ in 0..n {
            let (l, _) = c.process(level, level);
            g = l / level;
        }
        g
    }

    fn db(x: f32) -> f32 {
        20.0 * x.log10()
    }

    #[test]
    fn a_fresh_stage_is_off_and_idle_and_passes_every_bit() {
        let mut c = BusCompressor::new(SR);
        assert!(c.idle());
        assert_eq!(c.values(), DEFAULT);
        for x in [0.0f32, 1e-30, -0.3, 0.999, 3.0, f32::MIN_POSITIVE, -1.0e-41] {
            let (l, r) = c.process(x, -x);
            assert_eq!(l.to_bits(), x.to_bits());
            assert_eq!(r.to_bits(), (-x).to_bits());
        }
        // Even non-finite input is untouched: the identity path does nothing at all.
        let (l, _) = c.process(f32::NAN, 0.0);
        assert!(l.is_nan());
        assert!(
            c.take_reduction().is_nan(),
            "a bypassed stage reported a reading"
        );
    }

    #[test]
    fn below_threshold_is_unity() {
        // Hard knee, so nothing under the threshold is touched at all.
        let mut c = running(SR, setting(-18.0, 4.0, 1.0, 50.0, 0.0, 0.0, 1.0));
        let level = db_to_gain(-24.0);
        let g = hold(&mut c, level, 0.5, SR);
        assert!((g - 1.0).abs() < 1e-6, "gain {g} under the threshold");
        assert_eq!(c.take_reduction(), 0.0);
    }

    #[test]
    fn above_threshold_follows_the_ratio() {
        for ratio in [2.0f32, 4.0, 10.0, 20.0] {
            let mut c = running(SR, setting(-20.0, ratio, 1.0, 50.0, 0.0, 0.0, 1.0));
            let input_db = -8.0; // 12 dB over
            let g = hold(&mut c, db_to_gain(input_db), 0.5, SR);
            let out_db = input_db + db(g);
            let want = -20.0 + 12.0 / ratio;
            assert!(
                (out_db - want).abs() < 0.05,
                "ratio {ratio}: {out_db} dB, want {want}"
            );
        }
    }

    #[test]
    fn ratio_one_never_reduces() {
        let mut c = running(SR, setting(-60.0, 1.0, 0.1, 20.0, 12.0, 0.0, 1.0));
        let g = hold(&mut c, 0.9, 0.2, SR);
        assert!((g - 1.0).abs() < 1e-6);
    }

    #[test]
    fn the_knee_is_continuous_and_meets_both_straight_lines() {
        let slope = 1.0 / 4.0 - 1.0;
        for knee in [0.5f32, 3.0, 6.0, 12.0] {
            let half = knee / 2.0;
            let mut prev = knee_reduction_db(-half - 1.0, knee, slope);
            assert_eq!(prev, 0.0);
            let mut over = -half - 1.0;
            while over < half + 1.0 {
                over += 0.001;
                let r = knee_reduction_db(over, knee, slope);
                assert!(
                    (r - prev).abs() < 0.002,
                    "a step at {over} dB over (knee {knee})"
                );
                assert!(r <= 0.0);
                prev = r;
            }
            assert!((knee_reduction_db(-half, knee, slope)).abs() < 1e-6);
            assert!((knee_reduction_db(half, knee, slope) - slope * half).abs() < 1e-5);
        }
        // A hard knee is never NaN on the threshold itself.
        assert_eq!(knee_reduction_db(0.0, 0.0, slope), 0.0);
        assert!((knee_reduction_db(1.0, 0.0, slope) - slope).abs() < 1e-6);
    }

    /// The reduction reaches 1 - 1/e of its final value after one attack time, and
    /// recovers by the same fraction after one release time, at 44.1 and 48 kHz.
    #[test]
    fn attack_and_release_follow_their_times_at_either_rate() {
        for sr in [44_100.0f32, 48_000.0] {
            let (attack, release) = (10.0, 200.0);
            let mut c = running(sr, setting(-30.0, 4.0, attack, release, 0.0, 0.0, 1.0));
            let loud = db_to_gain(-10.0); // 20 dB over: 15 dB of reduction at 4:1
            let full = -15.0;
            let n = (attack * 0.001 * sr).round() as usize;
            for _ in 0..n {
                c.process(loud, loud);
            }
            let frac = c.reduction_db() / full;
            assert!(
                (frac - 0.632).abs() < 0.01,
                "{sr} Hz attack: {frac} after one time constant"
            );
            hold(&mut c, loud, 0.3, sr);
            assert!((c.reduction_db() - full).abs() < 0.01);
            let n = (release * 0.001 * sr).round() as usize;
            for _ in 0..n {
                c.process(0.0, 0.0);
            }
            let frac = c.reduction_db() / full;
            assert!(
                (frac - 0.368).abs() < 0.01,
                "{sr} Hz release: {frac} left after one time constant"
            );
        }
    }

    #[test]
    fn the_same_setting_sounds_the_same_at_44_1_and_48_khz() {
        let v = setting(-20.0, 3.0, 5.0, 100.0, 6.0, 2.0, 1.0);
        let settle = |sr: f32| {
            let mut c = running(sr, v);
            hold(&mut c, 0.5, 0.5, sr)
        };
        assert!((db(settle(44_100.0)) - db(settle(48_000.0))).abs() < 0.01);
    }

    #[test]
    fn both_channels_get_one_gain() {
        let mut c = running(SR, setting(-24.0, 6.0, 1.0, 80.0, 6.0, 0.0, 1.0));
        for i in 0..20_000 {
            let left = if i % 2 == 0 { 0.9 } else { 0.1 };
            let (l, r) = c.process(left, 0.05);
            let (gl, gr) = (l / left, r / 0.05);
            assert!(
                (gl - gr).abs() < 1e-5,
                "left {gl} and right {gr} differ at {i}"
            );
        }
        // A loud left pulls the right down too: the image holds still.
        let (_, r) = c.process(0.9, 0.05);
        assert!(r < 0.05 * 0.9);
    }

    #[test]
    fn mix_endpoints_are_dry_and_fully_wet() {
        let loud = 0.8;
        let v = setting(-30.0, 8.0, 1.0, 100.0, 0.0, 0.0, 0.0);
        let mut dry = running(SR, v);
        assert!(
            (hold(&mut dry, loud, 0.3, SR) - 1.0).abs() < 1e-6,
            "mix 0 changed the signal"
        );
        assert!(
            dry.take_reduction() < -10.0,
            "the detector still runs at mix 0, for the meter"
        );

        let mut wet = running(SR, on(setting(-30.0, 8.0, 1.0, 100.0, 0.0, 0.0, 1.0)));
        let full = hold(&mut wet, loud, 0.3, SR);
        let mut half = running(SR, setting(-30.0, 8.0, 1.0, 100.0, 0.0, 0.0, 0.5));
        let g = hold(&mut half, loud, 0.3, SR);
        assert!(
            (g - (0.5 + 0.5 * full)).abs() < 1e-5,
            "mix 0.5 is not halfway: {g} vs {full}"
        );
    }

    #[test]
    fn makeup_lifts_by_its_db() {
        let mut c = running(SR, setting(0.0, 2.0, 1.0, 50.0, 0.0, 6.0, 1.0));
        let g = hold(&mut c, 0.1, 0.2, SR);
        assert!((db(g) - 6.0).abs() < 0.01);
    }

    #[test]
    fn bypass_fades_out_to_exact_identity_and_back_in_without_a_step() {
        let mut c = running(SR, setting(-30.0, 8.0, 1.0, 100.0, 0.0, 0.0, 1.0));
        let x = 0.5;
        hold(&mut c, x, 0.2, SR);
        let mut off = c.values();
        off[ENABLED] = 0.0;
        assert!(c.set(&off));
        let mut prev = c.process(x, x).0;
        let mut frames = 0;
        while !c.idle() {
            let (l, _) = c.process(x, x);
            assert!((l - prev).abs() < 0.01, "a step while fading out");
            prev = l;
            frames += 1;
            assert!(frames < 48_000, "never reached idle");
        }
        let (l, r) = c.process(x, -x);
        assert_eq!((l, r), (x, -x), "not the identity once faded out");
        // And back in: starts at unity, no click.
        let mut back = off;
        back[ENABLED] = 1.0;
        assert!(c.set(&back));
        let (first, _) = c.process(x, x);
        assert!((first - x).abs() < 0.01, "a step when turning on: {first}");
    }

    #[test]
    fn parameter_changes_glide() {
        let mut c = running(SR, setting(-10.0, 2.0, 1.0, 50.0, 0.0, 0.0, 1.0));
        let x = 0.5;
        hold(&mut c, x, 0.3, SR);
        let before = c.process(x, x).0;
        assert!(c.set(&setting(-40.0, 20.0, 1.0, 50.0, 0.0, 12.0, 1.0)));
        let mut prev = before;
        for _ in 0..(SR as usize) {
            let (l, _) = c.process(x, x);
            assert!(
                (db(l) - db(prev)).abs() < 0.2,
                "a jump of {} dB",
                db(l) - db(prev)
            );
            prev = l;
        }
    }

    #[test]
    fn extremes_silence_and_non_finite_input_stay_finite() {
        let extremes = [
            setting(-60.0, 20.0, 0.1, 20.0, 0.0, 12.0, 1.0),
            setting(0.0, 1.0, 100.0, 1000.0, 12.0, 0.0, 0.0),
            setting(-60.0, 20.0, 0.1, 1000.0, 12.0, 12.0, 0.5),
        ];
        for v in extremes {
            let mut c = running(SR, v);
            for i in 0..48_000 {
                let x = match i % 7 {
                    0 => f32::NAN,
                    1 => f32::INFINITY,
                    2 => 0.0,
                    3 => 1e-38,
                    4 => 8.0,
                    5 => -8.0,
                    _ => 0.3,
                };
                let (l, r) = c.process(x, -x);
                assert!(
                    l.is_finite() && r.is_finite(),
                    "{v:?} gave {l}, {r} for {x}"
                );
            }
            for _ in 0..96_000 {
                let (l, _) = c.process(0.0, 0.0);
                assert_eq!(l, 0.0);
            }
            assert!(
                c.reduction_db() == 0.0 || c.reduction_db().is_normal(),
                "denormal reduction"
            );
        }
    }

    #[test]
    fn refused_settings_change_nothing() {
        let mut c = running(SR, setting(-20.0, 4.0, 10.0, 100.0, 6.0, 0.0, 1.0));
        let before = c.values();
        let bad: [&[f32]; 9] = [
            &[1.0, -20.0, 4.0],
            &[0.5, -20.0, 4.0, 10.0, 100.0, 6.0, 0.0, 1.0],
            &[1.0, -61.0, 4.0, 10.0, 100.0, 6.0, 0.0, 1.0],
            &[1.0, -20.0, 0.9, 10.0, 100.0, 6.0, 0.0, 1.0],
            &[1.0, -20.0, 4.0, 0.0, 100.0, 6.0, 0.0, 1.0],
            &[1.0, -20.0, 4.0, 10.0, 1001.0, 6.0, 0.0, 1.0],
            &[1.0, -20.0, 4.0, 10.0, 100.0, 6.0, 13.0, 1.0],
            &[1.0, -20.0, 4.0, 10.0, 100.0, 6.0, 0.0, f32::NAN],
            &[1.0, -20.0, 4.0, 10.0, 100.0, 6.0, 0.0, 1.0, 0.0],
        ];
        for v in bad {
            assert!(!c.set(v), "accepted {v:?}");
            assert_eq!(c.values(), before);
        }
    }

    #[test]
    fn reset_keeps_the_applied_gain_clears_the_reading_and_keeps_the_setting() {
        let v = setting(-30.0, 8.0, 1.0, 500.0, 0.0, 0.0, 1.0);
        let mut c = running(SR, v);
        hold(&mut c, 0.9, 0.2, SR);
        let before = c.reduction_db();
        assert!(before < -10.0);
        let (pre, _) = c.process(0.9, 0.9);
        c.reset();
        assert_eq!(c.values(), v);
        assert!(!c.idle());
        assert!(
            c.take_reduction().is_nan(),
            "a reset leaves no reading behind"
        );
        // The release tail right after Stop keeps its level: no step up in gain.
        let (post, _) = c.process(0.9, 0.9);
        assert!(
            (20.0 * (post / pre).log10()).abs() < 0.05,
            "gain stepped by {:.2} dB across the reset",
            20.0 * (post / pre).log10()
        );
        // Silence after it lets the reduction go, at the release time.
        hold(&mut c, 0.0, 6.0, SR);
        assert!(
            c.reduction_db() > -0.01,
            "still reducing: {}",
            c.reduction_db()
        );
        let (l, _) = c.process(0.01, 0.01);
        assert!((l - 0.01).abs() < 1e-6);
    }

    #[test]
    fn a_reset_during_the_fade_to_bypass_keeps_the_level_and_still_ends_idle() {
        let v = setting(-30.0, 8.0, 1.0, 500.0, 0.0, 0.0, 1.0);
        let mut c = running(SR, v);
        hold(&mut c, 0.9, 0.2, SR);
        let mut off = v;
        off[ENABLED] = 0.0;
        assert!(c.set(&off));
        // Partway into the 10 ms fade to bypass, Stop or Panic resets the stage.
        hold(&mut c, 0.9, 0.003, SR);
        let (pre, _) = c.process(0.9, 0.9);
        c.reset();
        assert!(!c.idle(), "the fade is still running");
        assert!(
            c.take_reduction().is_nan(),
            "a reset leaves no reading behind"
        );
        let (post, _) = c.process(0.9, 0.9);
        assert!(
            (20.0 * (post / pre).log10()).abs() < 0.05,
            "level stepped by {:.2} dB across the reset",
            20.0 * (post / pre).log10()
        );
        // The fade carries on and the stage still goes idle: output is input again.
        hold(&mut c, 0.0, 0.5, SR);
        assert!(c.idle());
        let (l, _) = c.process(0.01, 0.01);
        assert_eq!(l, 0.01);
    }

    #[test]
    fn telemetry_reports_the_deepest_reduction_then_clears() {
        let mut c = running(SR, setting(-30.0, 4.0, 1.0, 100.0, 0.0, 0.0, 1.0));
        assert!(c.take_reduction().is_nan(), "nothing ran yet");
        hold(&mut c, db_to_gain(-10.0), 0.2, SR);
        let r = c.take_reduction();
        assert!((r + 15.0).abs() < 0.05, "deepest {r}");
        assert!(
            c.take_reduction().is_nan(),
            "a second read without processing"
        );
    }

    /// Different block sizes give the same samples: the stage has no block state.
    #[test]
    fn block_size_does_not_matter() {
        let v = setting(-24.0, 4.0, 5.0, 80.0, 6.0, 3.0, 0.7);
        let input: Vec<f32> = (0..9_600)
            .map(|i| ((i as f32) * 0.037).sin() * (0.2 + (i % 480) as f32 / 600.0))
            .collect();
        let mut reference = running(SR, v);
        let want: Vec<f32> = input.iter().map(|&x| reference.process(x, x).0).collect();
        for block in [1usize, 64, 128, 441, 4096] {
            let mut c = running(SR, v);
            let mut got = Vec::with_capacity(input.len());
            for chunk in input.chunks(block) {
                for &x in chunk {
                    got.push(c.process(x, x).0);
                }
            }
            assert_eq!(got, want, "block size {block}");
        }
    }
}
