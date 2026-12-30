//! Kick-keyed ducking: the project's sidechain (Night 24, version 1.1; ADR-038,
//! `contracts/sidechain.json`).
//!
//! Not the instrument's built-in pump ([`crate::mixer::Ducker`]). That is a fixed
//! envelope started by the sequencer's kick step, part of every 1.0 track's voicing, and
//! it stays as it is. This stage listens to the **kick channel's actual signal** and
//! turns the target stems down by a compressor's gain curve. The two multiply.
//!
//! - **Key.** The kick stem after its fader, mute and solo: what is heard is what
//!   ducks. Cut the kick, or solo something else, and the key falls silent with it.
//!   A key-only highpass keeps the sub's long tail from holding the duck down; it is
//!   never in the audio.
//! - **Targets.** Bass alone, or bass, stab, lead, pad and arp. Never the kick, the
//!   clap or the hats. The gain lands on each target channel after its fader and before
//!   its echo send and the stem sum, so nothing the target feeds (its send, the room,
//!   the echo throw, Beat Repeat's capture) gets round it. The returns themselves are
//!   shared with the drums and are not ducked: an earlier note's echo still sounds.
//! - **Feed-forward, zero lookahead, stereo-linked**, with the compressor's soft knee
//!   ([`knee_reduction_db`]) and ballistics. The curve's reduction is capped at the
//!   Amount: a maximum, which a quiet kick or a slow attack may not reach.
//! - **Off is identity.** Off and settled, [`KickDucker::idle`] is true and the engine
//!   does not call the stage. On and off crossfade; every level control glides; the
//!   target group fades in and out rather than switching.
//! - **Real-time safe.** Fixed-size state, no allocation, no locks, no logging. A
//!   non-finite key is silence; a refused setting changes nothing.
//! - **One per engine**, so one per deck: a deck never ducks to the other deck's kick.

use crate::dsp::{knee_reduction_db, Biquad, Smoothed};
use crate::dynamics::{ballistic, db_to_gain, follow, BYPASS_GLIDE, PARAM_GLIDE, SILENCE_DB};
use crate::track::Stem;

/// The order of [`KickDucker::set`]'s values: `contracts/sidechain.json` `vector`.
pub const VECTOR_LEN: usize = 10;
pub const ENABLED: usize = 0;
/// 0 bass, 1 music (the contract's `target` options, in order).
pub const TARGET: usize = 1;
pub const AMOUNT_DB: usize = 2;
pub const ATTACK_MS: usize = 3;
pub const RELEASE_MS: usize = 4;
pub const MIX: usize = 5;
pub const THRESHOLD_DB: usize = 6;
pub const RATIO: usize = 7;
pub const KNEE_DB: usize = 8;
pub const KEY_HPF_HZ: usize = 9;

/// Each value's range, in vector order. `enabled` and `target` are exactly 0 or 1.
pub const RANGES: [(f32, f32); VECTOR_LEN] = [
    (0.0, 1.0),
    (0.0, 1.0),
    (0.0, 24.0),
    (0.1, 100.0),
    (20.0, 1000.0),
    (0.0, 1.0),
    (-60.0, 0.0),
    (1.0, 20.0),
    (0.0, 12.0),
    (20.0, 500.0),
];

/// Off, with the settings a fresh project starts from (`contracts/sidechain.json`
/// `default`).
pub const DEFAULT: [f32; VECTOR_LEN] = [0.0, 1.0, 6.0, 2.0, 180.0, 1.0, -30.0, 4.0, 6.0, 20.0];

/// The stem that keys the stage, and the stems each target option turns down.
pub const KEY: Stem = Stem::Kick;
pub const TARGETS: [&[Stem]; 2] = [
    &[Stem::Bass],
    &[Stem::Bass, Stem::Stab, Stem::Lead, Stem::Pad, Stem::Arp],
];

const KEY_HPF_Q: f32 = core::f32::consts::FRAC_1_SQRT_2;

/// Whether `values` is a complete, finite, in-range setting. The same rule the project
/// readers apply; nothing is clamped.
pub fn valid(values: &[f32]) -> bool {
    values.len() == VECTOR_LEN
        && [ENABLED, TARGET]
            .iter()
            .all(|&i| values[i] == 0.0 || values[i] == 1.0)
        && values
            .iter()
            .zip(RANGES.iter())
            .all(|(v, (lo, hi))| v.is_finite() && *lo <= *v && *v <= *hi)
}

/// One sample's gain for each stem.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Gains {
    bass: f32,
    /// Stab, lead, pad and arp.
    synths: f32,
}

impl Gains {
    pub const UNITY: Gains = Gains {
        bass: 1.0,
        synths: 1.0,
    };

    /// The gain for a stem index. The key and the other drums are always at unity.
    #[inline]
    pub fn of(&self, stem: usize) -> f32 {
        const BASS: usize = Stem::Bass as usize;
        match stem {
            BASS => self.bass,
            s if s > BASS => self.synths,
            _ => 1.0,
        }
    }
}

#[derive(Clone)]
pub struct KickDucker {
    sample_rate: f32,
    enabled: bool,
    /// 0 bypassed, 1 fully in. Gliding.
    blend: Smoothed,
    /// How far the stems beside the bass are in the target group, 0..1. Gliding.
    synths: Smoothed,
    amount: Smoothed,
    mix: Smoothed,
    threshold: Smoothed,
    /// `1 / ratio - 1`, glided rather than the ratio so the curve moves evenly.
    slope: Smoothed,
    knee: Smoothed,
    attack_coef: f32,
    release_coef: f32,
    key_hp: [Biquad; 2],
    /// The detector's gain reduction, in dB (0 or negative), never past the Amount.
    reduction: f32,
    /// The lowest gain given to a target and the loudest key since the last reads.
    lowest: f32,
    key_peak: f32,
    /// Whether the stage ran since each reading was last taken.
    ran: bool,
    heard: bool,
    /// The setting as last accepted, in vector order.
    #[cfg(test)]
    values: [f32; VECTOR_LEN],
}

impl KickDucker {
    pub fn new(sample_rate: f32) -> Self {
        let sr = if sample_rate > 0.0 {
            sample_rate
        } else {
            48_000.0
        };
        let param = Smoothed::new(0.0, PARAM_GLIDE, sr);
        let mut d = Self {
            sample_rate: sr,
            enabled: false,
            blend: Smoothed::new(0.0, BYPASS_GLIDE, sr),
            synths: param,
            amount: param,
            mix: param,
            threshold: param,
            slope: param,
            knee: param,
            attack_coef: 0.0,
            release_coef: 0.0,
            key_hp: [Biquad::new(), Biquad::new()],
            reduction: 0.0,
            lowest: 1.0,
            key_peak: 0.0,
            ran: false,
            heard: false,
            #[cfg(test)]
            values: DEFAULT,
        };
        d.settle_to(&DEFAULT);
        d.set_rates(&DEFAULT);
        d
    }

    /// Take a new setting (`contracts/sidechain.json` `vector`). Refused, changing
    /// nothing, unless [`valid`]. While idle the values apply at once; while it runs they
    /// glide. The attack, the release and the key filter take effect at once: they shape
    /// how fast the gain moves, so they cannot step it.
    pub fn set(&mut self, values: &[f32]) -> bool {
        if !valid(values) {
            return false;
        }
        if self.idle() {
            self.settle_to(values);
        } else {
            self.synths.set(values[TARGET]);
            self.amount.set(values[AMOUNT_DB]);
            self.mix.set(values[MIX]);
            self.threshold.set(values[THRESHOLD_DB]);
            self.slope.set(1.0 / values[RATIO] - 1.0);
            self.knee.set(values[KNEE_DB]);
        }
        self.set_rates(values);
        self.enabled = values[ENABLED] == 1.0;
        self.blend.set(if self.enabled { 1.0 } else { 0.0 });
        #[cfg(test)]
        self.values.copy_from_slice(values);
        true
    }

    fn set_rates(&mut self, values: &[f32]) {
        let sr = self.sample_rate;
        self.attack_coef = ballistic(values[ATTACK_MS], sr);
        self.release_coef = ballistic(values[RELEASE_MS], sr);
        for f in &mut self.key_hp {
            f.highpass(sr, values[KEY_HPF_HZ], KEY_HPF_Q);
        }
    }

    /// Jump every glide to `values` and clear the detector. The bypass blend is left
    /// where it is.
    fn settle_to(&mut self, values: &[f32]) {
        let at = |v: f32| Smoothed::new(v, PARAM_GLIDE, self.sample_rate);
        self.synths = at(values[TARGET]);
        self.amount = at(values[AMOUNT_DB]);
        self.mix = at(values[MIX]);
        self.threshold = at(values[THRESHOLD_DB]);
        self.slope = at(1.0 / values[RATIO] - 1.0);
        self.knee = at(values[KNEE_DB]);
        self.clear_detector();
    }

    /// Finish every fade and glide at once, for an engine that has rendered nothing yet
    /// ([`crate::dynamics::BusCompressor::settle`]).
    pub fn settle(&mut self) {
        for glide in [
            &mut self.blend,
            &mut self.synths,
            &mut self.amount,
            &mut self.mix,
            &mut self.threshold,
            &mut self.slope,
            &mut self.knee,
        ] {
            glide.settle();
        }
        self.clear_detector();
    }

    fn clear_detector(&mut self) {
        self.reduction = 0.0;
        for f in &mut self.key_hp {
            f.reset();
        }
    }

    /// The setting as last accepted.
    #[cfg(test)]
    pub fn values(&self) -> [f32; VECTOR_LEN] {
        self.values
    }

    /// Off and fully faded out: the engine skips the stage.
    #[inline]
    pub fn idle(&self) -> bool {
        !self.enabled && self.blend.settled()
    }

    /// Stop and Panic: the readings are cleared so a meter never shows a stale one. The
    /// gain is left where it is and released by the silence that follows, because the
    /// voices' tails are still sounding and a jump back to unity would step them (the
    /// mix bus compressor's rule, [`crate::dynamics::BusCompressor::reset`]).
    pub fn reset(&mut self) {
        self.lowest = 1.0;
        self.key_peak = 0.0;
        self.ran = false;
        self.heard = false;
    }

    /// One sample of the key, and the gains it gives the targets.
    #[inline]
    pub fn process(&mut self, key_l: f32, key_r: f32) -> Gains {
        if self.idle() {
            return Gains::UNITY;
        }
        let blend = self.blend.next();
        let synths = self.synths.next();
        let amount = self.amount.next();
        let mix = self.mix.next();
        let threshold = self.threshold.next();
        let slope = self.slope.next();
        let knee = self.knee.next();

        // Bounded as well as finite, so no input can put an infinity in the filter.
        let clean = |x: f32| {
            if x.is_finite() {
                x.clamp(-64.0, 64.0)
            } else {
                0.0
            }
        };
        let l = self.key_hp[0].process(clean(key_l));
        let r = self.key_hp[1].process(clean(key_r));
        let peak = l.abs().max(r.abs());
        let level_db = if peak > 1e-8 {
            20.0 * peak.log10()
        } else {
            SILENCE_DB
        };
        let target = knee_reduction_db(level_db - threshold, knee, slope).clamp(-amount, 0.0);
        self.reduction =
            follow(self.reduction, target, self.attack_coef, self.release_coef).max(-amount);

        let depth = blend * mix * (db_to_gain(self.reduction) - 1.0);
        let gains = Gains {
            bass: 1.0 + depth,
            synths: 1.0 + depth * synths,
        };
        self.ran = true;
        self.heard = true;
        self.lowest = self.lowest.min(gains.bass);
        self.key_peak = self.key_peak.max(peak);

        if !self.enabled && self.blend.settled() {
            // The fade out just finished: the next sample is the identity path.
            self.clear_detector();
        }
        gains
    }

    /// The deepest gain reduction a target got since the last call, in dB (0 or
    /// negative, Mix included), or NaN if the stage did not run.
    pub fn take_reduction(&mut self) -> f32 {
        let out = if self.ran {
            (20.0 * self.lowest.log10()).min(0.0)
        } else {
            f32::NAN
        };
        self.ran = false;
        self.lowest = 1.0;
        out
    }

    /// The loudest key since the last call, in dBFS as the detector hears it (after the
    /// key filter), or NaN if the stage did not run. Silence reads -160.
    pub fn take_key(&mut self) -> f32 {
        let out = if !self.heard {
            f32::NAN
        } else if self.key_peak > 1e-8 {
            20.0 * self.key_peak.log10()
        } else {
            SILENCE_DB
        };
        self.heard = false;
        self.key_peak = 0.0;
        out
    }

    /// The detector's gain reduction on the last sample, in dB.
    #[cfg(test)]
    pub fn reduction_db(&self) -> f32 {
        self.reduction
    }
}

#[cfg(test)]
#[path = "sidechain_tests.rs"]
mod tests;
