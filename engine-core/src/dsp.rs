//! DSP primitives: noise, oscillators, envelopes, filters, delay lines.
//!
//! Filter coefficients follow the Audio EQ Cookbook (Robert Bristow-Johnson) so the
//! resulting curves match the Web Audio graph this engine replaces.

use core::f32::consts::FRAC_1_SQRT_2;

/// Highest phase increment per sample, just under Nyquist.
const MAX_INC: f32 = 0.49;

/// Gain floor, matching Web Audio's convention of ramping to a near-zero rather than true zero.
const EPS: f32 = 0.0001;

/// The noise stream's seed: where a fresh thread (a fresh worker) starts.
const NOISE_SEED: u32 = 0x02f6_e2b1;

std::thread_local! {
    static NOISE: std::cell::Cell<u32> = const { std::cell::Cell::new(NOISE_SEED) };
}

/// Put this thread's noise stream back to its seed, as a fresh thread starts it. An
/// offline render calls it first so that it is byte-for-byte repeatable however many
/// renders ran on the thread before it (Night 14). Never called on the live path.
pub fn reset_noise() {
    NOISE.with(|s| s.set(NOISE_SEED));
}

/// Shared free-running white-noise source for the percussion voices. A single
/// stream is cheaper than per-voice RNG state and perceptually identical for hats,
/// claps and kick clicks.
pub fn noise() -> f32 {
    NOISE.with(|s| {
        let mut x = s.get();
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        s.set(x);
        (x as f32 * (1.0 / 2147483648.0)) - 1.0
    })
}

/// Below this magnitude, filter and delay-line state is flushed to exactly zero.
///
/// 1e-20 is -400 dBFS, far under anything audible or measurable (the existing level
/// and timbre tests resolve to well above -300 dB), and still 18 orders of magnitude
/// above the subnormal range that starts at about 1.2e-38.
const FLUSH_BELOW: f32 = 1e-20;

/// Flush a value that has decayed to near-silence to exactly zero.
///
/// Recursive state (biquads, one-poles, comb, allpass and delay lines) fed silence
/// decays geometrically into the subnormal range, and with rounding it often never
/// leaves: a comb at feedback 0.7 maps the smallest subnormal back onto itself.
/// Subnormal arithmetic costs tens to hundreds of cycles per operation on x86, and
/// WASM has no flush-to-zero mode, so after Stop or with every stem cut the master
/// chain used to get 10-20x more expensive the longer it sat in silence. Applied at
/// each state write; compiles to a compare and a select, no branch.
#[inline(always)]
pub fn flush(x: f32) -> f32 {
    if x.abs() < FLUSH_BELOW {
        0.0
    } else {
        x
    }
}

/// Geometric interpolation between two positive gains.
///
/// Web Audio's `exponentialRampToValueAtTime` moves linearly in the log domain, so
/// pitches and amplitudes decay on a curve the ear reads as natural rather than linear.
pub fn geom(from: f32, to: f32, t: f32) -> f32 {
    from * (to / from.max(1e-9)).powf(t.clamp(0.0, 1.0))
}

/// Exponential interpolation between two positive frequencies, for filter sweeps.
pub fn exp_between(from: f32, to: f32, t: f32) -> f32 {
    geom(from.max(20.0), to.max(20.0), t)
}

// ---------------------------------------------------------------------------
// Oscillators
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Wave {
    Sine,
    Saw,
    Square,
    Triangle,
}

/// Single-cycle correction for the discontinuity in a naive ramp.
///
/// Two-sample polynomial blep (Finke): zero away from the discontinuity, ±1 at it,
/// which is exactly the shape needed to cancel the step a naive ramp introduces at
/// the wrap point. Without this, saw and square alias audibly at the higher notes in
/// the arp and lead stems. Costs two comparisons per sample.
fn poly_blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let x = t / dt;
        x + x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + x + x + 1.0
    } else {
        0.0
    }
}

#[derive(Clone, Copy)]
pub struct Osc {
    phase: f32,
    inc: f32,
    wave: Wave,
}

/// Cycles per sample for a frequency in Hz.
///
/// `phase` runs 0..1 over one cycle — `next` multiplies it by `TAU` for the sine and
/// wraps it at `1.0` — so this is just `freq / sample_rate`. There is no radian
/// conversion to apply here, and folding one in detunes every voice in the engine by
/// that factor.
#[inline]
fn phase_inc(freq: f32, sample_rate: f32) -> f32 {
    let sr = if sample_rate > 0.0 {
        sample_rate
    } else {
        48_000.0
    };
    (freq / sr).clamp(0.0, MAX_INC)
}

impl Osc {
    pub fn new(wave: Wave, freq: f32, sample_rate: f32) -> Self {
        Self {
            phase: 0.0,
            inc: phase_inc(freq, sample_rate),
            wave,
        }
    }

    /// Offset the read position, for spreading layered copies of a pitch apart in phase.
    pub fn advance_phase(&mut self, phase: f32) {
        self.phase = (self.phase + phase.fract()).fract();
    }

    /// Retune while running, used by pitch-enveloped voices like the kick body.
    /// Phase is preserved so the sweep is continuous rather than clicking.
    pub fn set_frequency(&mut self, freq: f32, sample_rate: f32) {
        self.inc = phase_inc(freq, sample_rate);
    }

    /// The frequency this oscillator is running at, for tests that pin tuning.
    #[cfg(test)]
    pub fn frequency(&self, sample_rate: f32) -> f32 {
        self.inc * sample_rate
    }

    pub fn next(&mut self) -> f32 {
        let out = match self.wave {
            Wave::Sine => (self.phase * core::f32::consts::TAU).sin(),
            Wave::Saw => 2.0 * self.phase - 1.0 - poly_blep(self.phase, self.inc),
            Wave::Square => {
                let raw = if self.phase < 0.5 { 1.0 } else { -1.0 };
                raw + poly_blep(self.phase, self.inc)
                    - poly_blep((self.phase + 0.5).fract(), self.inc)
            }
            Wave::Triangle => 4.0 * (self.phase - 0.5).abs() - 1.0,
        };
        self.phase += self.inc;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
        out
    }
}

// ---------------------------------------------------------------------------
// Amplitude envelope
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum EnvStage {
    Attack,
    Decay,
    Hold,
    Release,
    Done,
}

/// ADSR with exponential segments and an explicit hold, driven one sample at a time.
///
/// Mirrors the attack/decay/sustain/hold/release shape of the original Web Audio
/// `GainNode` automation so existing tuning carries over. Times are given in seconds
/// and converted to sample counts on construction, since the envelope advances one
/// sample per `process` call and has to stay correct at any render rate.
pub struct Adsr {
    stage: EnvStage,
    elapsed: f32,
    peak: f32,
    sustain: f32,
    /// Durations in samples.
    attack: f32,
    decay: f32,
    hold_end: f32,
    release: f32,
    level: f32,
}

impl Adsr {
    pub fn new(
        peak: f32,
        attack: f32,
        decay: f32,
        sustain: f32,
        hold: f32,
        release: f32,
        sample_rate: f32,
    ) -> Self {
        let sr = if sample_rate > 0.0 {
            sample_rate
        } else {
            48_000.0
        };
        let p = peak.max(0.001);
        let s = (p * sustain.clamp(0.0, 1.0)).max(0.001);
        let a = (attack.max(0.004) * sr).max(1.0);
        let d = (decay.max(0.004) * sr).max(1.0);
        let r = (release.max(0.012) * sr).max(1.0);
        let h = (hold.max(0.0) * sr).max(0.0);
        // Release begins once the envelope has both finished decaying and held long
        // enough for the note's gate length, whichever is later.
        let hold_end = (a + d).max(h.max(a));
        Self {
            stage: EnvStage::Attack,
            elapsed: 0.0,
            peak: p,
            sustain: s,
            attack: a,
            decay: d,
            hold_end,
            release: r,
            level: EPS,
        }
    }

    /// Skip straight to release, for voices cut off mid-flight (a loop jump, a
    /// track swap, or an explicit stem cut).
    pub fn release_now(&mut self) {
        if !matches!(self.stage, EnvStage::Done) {
            self.stage = EnvStage::Release;
            self.elapsed = 0.0;
        }
    }

    pub fn is_done(&self) -> bool {
        matches!(self.stage, EnvStage::Done)
    }

    /// When, in samples from note-on, the envelope will start releasing.
    ///
    /// The tone voice needs this to time its filter sweep, which in the original
    /// ramps across the whole note rather than jumping at the end.
    pub fn release_starts_at(&self) -> f32 {
        self.hold_end
    }

    /// A noise tail begins at its peak, with no second attack/onset delay.
    pub fn decay_from(peak: f32, seconds: f32, sample_rate: f32) -> Self {
        let mut env = Self::new(peak, 0.004, seconds, 0.0, 0.0, 0.012, sample_rate);
        env.stage = EnvStage::Decay;
        env.attack = 0.0;
        env.hold_end = env.decay;
        env.sustain = EPS;
        env.level = peak;
        env
    }

    pub fn process(&mut self) -> f32 {
        self.elapsed += 1.0;
        self.level = match self.stage {
            EnvStage::Attack => {
                let v = geom(EPS, self.peak, self.elapsed / self.attack);
                if self.elapsed >= self.attack {
                    self.stage = EnvStage::Decay;
                    self.elapsed -= self.attack;
                }
                v
            }
            EnvStage::Decay => {
                let v = geom(self.peak, self.sustain, self.elapsed / self.decay);
                if self.elapsed >= self.decay {
                    self.stage = EnvStage::Hold;
                }
                v
            }
            EnvStage::Hold => {
                if self.elapsed >= self.hold_end - self.attack {
                    self.stage = EnvStage::Release;
                    self.elapsed = 0.0;
                }
                self.sustain
            }
            EnvStage::Release => {
                let v = geom(self.sustain, EPS, self.elapsed / self.release);
                if self.elapsed >= self.release {
                    self.stage = EnvStage::Done;
                    EPS
                } else {
                    v
                }
            }
            EnvStage::Done => return 0.0,
        };
        self.level
    }
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

/// Transposed direct-form II biquad with runtime coefficient updates.
///
/// Coefficients are recomputed on demand rather than per sample; the caller updates
/// at control rate, which is inaudible for envelopes this fast and keeps the inner
/// loop to four multiply-adds.
#[derive(Default, Clone, Copy)]
pub struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl Biquad {
    pub fn new() -> Self {
        Self {
            b0: 1.0,
            ..Self::default()
        }
    }

    /// Take `from`'s coefficients, keeping this filter's own history.
    #[inline]
    fn tune_like(&mut self, from: &Self) {
        self.b0 = from.b0;
        self.b1 = from.b1;
        self.b2 = from.b2;
        self.a1 = from.a1;
        self.a2 = from.a2;
    }

    pub fn reset(&mut self) {
        self.x1 = 0.0;
        self.x2 = 0.0;
        self.y1 = 0.0;
        self.y2 = 0.0;
    }

    fn assign(&mut self, b0: f32, b1: f32, b2: f32, a0: f32, a1: f32, a2: f32) {
        let inv = 1.0 / a0.max(1e-9);
        self.b0 = b0 * inv;
        self.b1 = b1 * inv;
        self.b2 = b2 * inv;
        self.a1 = a1 * inv;
        self.a2 = a2 * inv;
    }

    pub fn lowpass(&mut self, sr: f32, freq: f32, q: f32) {
        let (cw, alpha) = coeffs(sr, freq, q);
        let b = (1.0 - cw) * 0.5;
        self.assign(b, 1.0 - cw, b, 1.0 + alpha, -2.0 * cw, 1.0 - alpha);
    }

    pub fn highpass(&mut self, sr: f32, freq: f32, q: f32) {
        let (cw, alpha) = coeffs(sr, freq, q);
        let a = (1.0 + cw) * 0.5;
        self.assign(a, -(1.0 + cw), a, 1.0 + alpha, -2.0 * cw, 1.0 - alpha);
    }

    /// Constant-peak-gain bandpass — matches `BiquadFilterNode`'s default response.
    pub fn bandpass(&mut self, sr: f32, freq: f32, q: f32) {
        let (cw, alpha) = coeffs(sr, freq, q);
        self.assign(alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * cw, 1.0 - alpha);
    }

    pub fn peaking(&mut self, sr: f32, freq: f32, q: f32, db: f32) {
        let (cw, alpha) = coeffs(sr, freq, q);
        let amp = 10f32.powf(db / 40.0);
        self.assign(
            1.0 + alpha * amp,
            -2.0 * cw,
            1.0 - alpha * amp,
            1.0 + alpha / amp,
            -2.0 * cw,
            1.0 - alpha / amp,
        );
    }

    pub fn low_shelf(&mut self, sr: f32, freq: f32, db: f32) {
        let (cw, alpha) = coeffs(sr, freq, FRAC_1_SQRT_2);
        let amp = 10f32.powf(db / 40.0);
        let sqrt_a = amp.sqrt();
        let two_sqrt_a_alpha = 2.0 * sqrt_a * alpha;
        self.assign(
            amp * ((amp + 1.0) - (amp - 1.0) * cw + two_sqrt_a_alpha),
            2.0 * amp * ((amp - 1.0) - (amp + 1.0) * cw),
            amp * ((amp + 1.0) - (amp - 1.0) * cw - two_sqrt_a_alpha),
            (amp + 1.0) + (amp - 1.0) * cw + two_sqrt_a_alpha,
            -2.0 * ((amp - 1.0) + (amp + 1.0) * cw),
            (amp + 1.0) + (amp - 1.0) * cw - two_sqrt_a_alpha,
        );
    }

    pub fn high_shelf(&mut self, sr: f32, freq: f32, db: f32) {
        let (cw, alpha) = coeffs(sr, freq, FRAC_1_SQRT_2);
        let amp = 10f32.powf(db / 40.0);
        let sqrt_a = amp.sqrt();
        let two_sqrt_a_alpha = 2.0 * sqrt_a * alpha;
        self.assign(
            amp * ((amp + 1.0) + (amp - 1.0) * cw + two_sqrt_a_alpha),
            -2.0 * amp * ((amp - 1.0) + (amp + 1.0) * cw),
            amp * ((amp + 1.0) + (amp - 1.0) * cw - two_sqrt_a_alpha),
            (amp + 1.0) - (amp - 1.0) * cw + two_sqrt_a_alpha,
            2.0 * ((amp - 1.0) - (amp + 1.0) * cw),
            (amp + 1.0) - (amp - 1.0) * cw - two_sqrt_a_alpha,
        );
    }

    #[inline]
    pub fn process(&mut self, x: f32) -> f32 {
        let y = self.b0.mul_add(
            x,
            self.b1.mul_add(
                self.x1,
                self.b2
                    .mul_add(self.x2, -(self.a1.mul_add(self.y1, self.a2 * self.y2))),
            ),
        );
        let y = flush(y);
        self.x2 = self.x1;
        self.x1 = x;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
}

/// `cos(w0)` and `alpha = sin(w0) / 2Q` for a normalised frequency.
fn coeffs(sr: f32, freq: f32, q: f32) -> (f32, f32) {
    let f = freq.clamp(20.0, sr * 0.49);
    let w0 = 2.0 * core::f32::consts::PI * f / sr;
    (w0.cos(), w0.sin() / (2.0 * q.max(0.05)))
}

/// Four-pole transistor-ladder lowpass, zero-delay-feedback (TPT) form with `tanh`
/// in the loop: the 303 filter.
///
/// Four trapezoidal one-poles in series, with the global feedback solved implicitly
/// each sample (Zavalishin's linear ladder), so cutoff can be swept at audio rate
/// without the tuning drift or blow-ups of a naive digital ladder. The resolved input
/// to the first stage goes through `tanh`, which is where the squelch comes from:
/// as resonance rises, the feedback pushes that input into saturation and the peak
/// rounds over and growls instead of whistling.
///
/// Bounded by construction: `tanh` caps the input at +/-1 and each trapezoidal
/// one-pole is stable for every cutoff, so no setting can make it run away. A DC
/// offset far below audibility (-360 dB) keeps the states out of denormals in silence.
#[derive(Clone, Debug, Default)]
pub struct Ladder {
    s: [f32; 4],
    /// One-pole gain `g / (1 + g)`, with `g = tan(pi * fc / sr)`.
    big_g: f32,
    /// Feedback amount, 0..4. Self-oscillation sits at 4.
    k: f32,
}

/// Input level into the ladder's `tanh`. Higher drives the squelch harder. 2.4 also
/// lands the acid bass and lead within 0.1 dB of the biquad versions' RMS, so no
/// separate makeup gain is needed (pinned by `the_ladder_acid_line_keeps_its_level`).
const LADDER_DRIVE: f32 = 2.4;

impl Ladder {
    pub fn new() -> Self {
        Self::default()
    }

    /// Map a biquad-style Q onto ladder feedback, so the existing voicing values
    /// keep their meaning: Q 0.707 is no resonance, Q 3.2 (the acid lead) is about
    /// 2.1, Q 10 and 15 (the acid bass, plain and accented) are about 3.2 and 3.5, just
    /// short of self-oscillation.
    pub fn q_to_k(q: f32) -> f32 {
        (4.0 * (q - FRAC_1_SQRT_2) / (q + 1.5)).clamp(0.0, 3.95)
    }

    /// Set cutoff in Hz and feedback `k` (0..4).
    #[inline]
    pub fn set(&mut self, sr: f32, cutoff: f32, k: f32) {
        let fc = cutoff.clamp(20.0, sr * 0.45);
        let g = (core::f32::consts::PI * fc / sr).tan();
        self.big_g = g / (1.0 + g);
        self.k = k.clamp(0.0, 4.0);
    }

    #[inline]
    pub fn process(&mut self, x: f32) -> f32 {
        let g = self.big_g;
        let one_minus = 1.0 - g;
        // Each stage is y = G * in + (1 - G) * s; fold the four stage memories into
        // what the last stage would output for zero input, then solve the loop.
        let m = [
            one_minus * self.s[0],
            one_minus * self.s[1],
            one_minus * self.s[2],
            one_minus * self.s[3],
        ];
        let g2 = g * g;
        let sigma = g2 * g * m[0] + g2 * m[1] + g * m[2] + m[3];
        let u = (x * LADDER_DRIVE + 1e-18 - self.k * sigma) / (1.0 + self.k * g2 * g2);
        let mut v = u.tanh();
        for s in &mut self.s {
            let y = g * v + (1.0 - g) * *s;
            // Trapezoidal state update: s' = 2y - s.
            *s = 2.0 * y - *s;
            v = y;
        }
        // The ladder's passband falls as 1 / (1 + k); give back half of that so the
        // low end does not vanish when the resonance comes up, as on the hardware.
        v * (1.0 + 0.5 * self.k)
    }
}

/// One-pole lowpass, used for damping the delay feedback path.
pub struct OnePole {
    coef: f32,
    z: f32,
}

impl OnePole {
    pub fn new(sr: f32, cutoff: f32) -> Self {
        Self {
            coef: 1.0 - (-2.0 * core::f32::consts::PI * cutoff / sr).exp(),
            z: 0.0,
        }
    }

    #[inline]
    pub fn process(&mut self, x: f32) -> f32 {
        self.z = flush(self.z + self.coef * (x - self.z));
        self.z
    }

    pub fn reset(&mut self) {
        self.z = 0.0;
    }
}

/// Ping-pong delay: two circular lines with damped feedback crossed between them.
///
/// The send enters the left line only. What leaves the left line is fed, damped and
/// scaled by the feedback, into the right line, and what leaves the right line back
/// into the left, so each repeat lands on the opposite side to the one before:
/// left at one delay time, right at two, left at three. Each pass is damped and
/// scaled once, exactly as the single mono line this replaces did, so the summed
/// tail decays the same way; it is only spread across the field.
///
/// Both delay time and feedback glide toward their targets, which is what makes the
/// tempo-synced echo slide rather than jump when the tempo or the echo throw changes.
/// The two lines share one write pointer and one glided time, so they cannot drift.
pub struct Delay {
    /// The line the send enters, heard on the left.
    buf: Vec<f32>,
    /// The crossed line, heard on the right.
    buf_r: Vec<f32>,
    size: usize,
    write: usize,
    time: f32,
    target_time: f32,
    time_coef: f32,
    feedback: f32,
    target_feedback: f32,
    fb_coef: f32,
    /// Damping on what leaves the left line on its way into the right one.
    damp: OnePole,
    /// Damping on what leaves the right line on its way back into the left.
    damp_r: OnePole,
    sr: f32,
}

impl Delay {
    pub fn new(sr: f32, max_seconds: f32) -> Self {
        let size = ((sr * max_seconds).ceil() as usize).max(4);
        Self {
            buf: vec![0.0; size],
            buf_r: vec![0.0; size],
            size,
            write: 0,
            time: 0.25,
            target_time: 0.25,
            time_coef: glide_coef(0.04, sr),
            feedback: 0.3,
            target_feedback: 0.3,
            fb_coef: glide_coef(0.03, sr),
            damp: OnePole::new(sr, 2400.0),
            damp_r: OnePole::new(sr, 2400.0),
            sr,
        }
    }

    /// An empty line of the same length, its glides where this one's are (stem export).
    pub fn fresh(&self) -> Self {
        Self {
            buf: vec![0.0; self.size],
            buf_r: vec![0.0; self.size],
            write: 0,
            damp: OnePole {
                coef: self.damp.coef,
                z: 0.0,
            },
            damp_r: OnePole {
                coef: self.damp_r.coef,
                z: 0.0,
            },
            ..*self
        }
    }

    /// Glide where `from` is gliding. Stepped together, the two keep the same time.
    #[inline]
    pub fn aim_like(&mut self, from: &Self) {
        self.target_time = from.target_time;
        self.target_feedback = from.target_feedback;
    }

    pub fn set_time(&mut self, seconds: f32) {
        // Leave a sample of headroom at each end so the fractional read never runs
        // off the buffer, which would wrap to the far end and click.
        let max_time = (self.size as f32 / self.sr) - 2.0 / self.sr;
        self.target_time = seconds.clamp(1.0 / self.sr, max_time.max(2.0 / self.sr));
    }

    pub fn set_feedback(&mut self, gain: f32) {
        self.target_feedback = gain.clamp(0.0, 0.95);
    }

    #[cfg(test)]
    pub fn feedback_target(&self) -> f32 {
        self.target_feedback
    }

    pub fn reset(&mut self) {
        self.buf.fill(0.0);
        self.buf_r.fill(0.0);
        self.damp.reset();
        self.damp_r.reset();
    }

    /// Both lines and both damping filters hold exactly zero.
    #[cfg(test)]
    pub fn is_silent(&self) -> bool {
        self.buf.iter().chain(&self.buf_r).all(|v| *v == 0.0)
            && self.damp.z == 0.0
            && self.damp_r.z == 0.0
    }

    /// Read the summed tap, then push `input`. Mono convenience for tests.
    #[cfg(test)]
    pub fn process(&mut self, input: f32) -> f32 {
        let out = self.tap();
        self.write_input(input);
        out
    }

    /// Push a sample in without reading the tap. Used for the per-stem sends, which
    /// write the line; the wet signal is taken once per sample via [`Delay::tap`]
    /// rather than per send, so eight sends share one tail instead of eight.
    #[inline]
    pub fn write_input(&mut self, input: f32) {
        self.time += (self.target_time - self.time) * self.time_coef;
        self.feedback += (self.target_feedback - self.feedback) * self.fb_coef;
        let (out_l, out_r) = self.tap_stereo();
        let idx = self.write;
        // Crossed: the right line's output returns on the left and vice versa.
        self.buf[idx] = flush(input + self.damp_r.process(out_r) * self.feedback);
        self.buf_r[idx] = flush(self.damp.process(out_l) * self.feedback);
        self.write += 1;
        if self.write >= self.size {
            self.write = 0;
        }
    }

    /// The two sides summed, without advancing the line. Any one repeat is on one
    /// side only, so this is the same signal the mono line used to return.
    #[inline]
    pub fn tap(&self) -> f32 {
        let (l, r) = self.tap_stereo();
        l + r
    }

    /// The left and right taps, without advancing the line.
    #[inline]
    pub fn tap_stereo(&self) -> (f32, f32) {
        let (i0, i1, frac) = self.read_pos();
        (
            self.buf[i0] * (1.0 - frac) + self.buf[i1] * frac,
            self.buf_r[i0] * (1.0 - frac) + self.buf_r[i1] * frac,
        )
    }

    /// Fractional read position, shared by both lines: the two indices either side
    /// and the interpolation weight.
    #[inline]
    fn read_pos(&self) -> (usize, usize, f32) {
        let d = (self.time * self.sr).max(1.0);
        let mut pos = self.write as f32 - d;
        while pos < 0.0 {
            pos += self.size as f32;
        }
        let i0 = pos.floor() as usize % self.size;
        let i1 = (i0 + 1) % self.size;
        (i0, i1, pos - pos.floor())
    }
}

/// Coefficient for a `setTargetAtTime`-style exponential approach.
pub(crate) fn glide_coef(time_constant: f32, sr: f32) -> f32 {
    1.0 - (-1.0 / (time_constant.max(1e-4) * sr)).exp()
}

/// One step of a `setTargetAtTime`-style approach, landing exactly on the target once
/// it is within a millionth of it, so a settled value stops moving and compares equal.
#[inline]
pub(crate) fn approach(value: f32, target: f32, coef: f32) -> f32 {
    let next = value + (target - value) * coef;
    if (target - next).abs() < 1e-6 {
        target
    } else {
        next
    }
}

/// A parameter that glides toward its target instead of jumping to it.
///
/// Every gain the user can move is one of these. A gain that jumps from one sample to
/// the next puts a step into the waveform, and a step is heard as a click; gliding over
/// a time constant of 10-20 ms (the `setTargetAtTime` the browser original used) is
/// below what reads as a fade but long enough that no sample-to-sample jump is left.
///
/// `rate` is the rate `next()` is called at: the sample rate for per-sample values, or
/// a fraction of it for values stepped at control rate (filter coefficients).
#[derive(Clone, Copy, Debug)]
pub struct Smoothed {
    value: f32,
    target: f32,
    coef: f32,
}

impl Smoothed {
    /// Start settled at `value`.
    pub fn new(value: f32, time_constant: f32, rate: f32) -> Self {
        Self {
            value,
            target: value,
            coef: glide_coef(time_constant, rate),
        }
    }

    pub fn set(&mut self, target: f32) {
        if target.is_finite() {
            self.target = target;
        }
    }

    /// Arrive at the target now. Only where nothing is sounding: anywhere else it clicks.
    pub fn settle(&mut self) {
        self.value = self.target;
    }

    /// Advance one step and return the new value.
    #[inline]
    pub fn next(&mut self) -> f32 {
        if self.value != self.target {
            self.value = approach(self.value, self.target, self.coef);
        }
        self.value
    }

    #[cfg(test)]
    pub fn value(&self) -> f32 {
        self.value
    }

    #[inline]
    pub fn target(&self) -> f32 {
        self.target
    }

    #[inline]
    pub fn settled(&self) -> bool {
        self.value == self.target
    }
}

/// Normalised `tanh` saturator, matching the waveshaper curve used for glue.
///
/// `amount` is *pre-drive*, not just a normalisation constant: the curve is
/// `tanh(x * amount) / tanh(amount)`, which is unity at zero and asymptotically
/// bounded by `1 / tanh(amount)`. Driving the input up before the curve is what makes
/// this a saturator rather than a limiter — it puts a knee into the low end, so the
/// bass compresses before it distorts. Leaving the input alone (as this function
/// used to) gives `tanh(x) / tanh(amount)`, which is near-linear and barely does
/// anything at all.
pub fn soft_clip(x: f32, amount: f32) -> f32 {
    let a = amount.max(0.01);
    (x * a).tanh() / a.tanh()
}

/// MIDI note number to frequency in Hz (A4 = 440).
pub fn midi_hz(note: f32) -> f32 {
    440.0 * 2f32.powf((note - 69.0) / 12.0)
}

#[cfg(test)]
mod tests {

    #[test]
    fn release_begins_at_the_reported_note_on_time() {
        for sr in [44100.0, 48000.0, 96000.0] {
            let mut env = super::Adsr::new(1.0, 0.7, 0.1, 0.5, 1.0, 0.2, sr);
            let expected = env.release_starts_at() as usize;
            let mut actual: usize = 0;
            while !matches!(env.stage, super::EnvStage::Release) {
                env.process();
                actual += 1;
            }
            assert!(
                actual.abs_diff(expected) <= 2,
                "release {actual}, reported {expected}"
            );
        }
    }
    use super::*;

    /// Excite with half a second of noise, then feed `secs` seconds of silence.
    fn ring_out(secs: f32, mut step: impl FnMut(f32)) {
        for _ in 0..24_000 {
            step(noise() * 0.8);
        }
        for _ in 0..(secs * 48_000.0) as usize {
            step(0.0);
        }
    }

    /// Every filter left in silence must settle to exactly zero, not to a residue in
    /// the subnormal range. Before `flush`, these states decayed into subnormals and
    /// stayed there (rounding maps the smallest values back onto themselves), which
    /// made the whole master chain 10-20x more expensive after Stop.
    #[test]
    fn filters_settle_to_exact_zero_in_silence() {
        let sr = 48_000.0;
        type Shape = fn(&mut Biquad);
        let shapes: [(&str, Shape); 7] = [
            ("rumble hp 28 Hz", |b| b.highpass(48_000.0, 28.0, 0.7)),
            ("tape lp 240 Hz", |b| b.lowpass(48_000.0, 240.0, 0.85)),
            ("low shelf +6", |b| b.low_shelf(48_000.0, 180.0, 6.0)),
            ("mid peak -12", |b| b.peaking(48_000.0, 1000.0, 0.7, -12.0)),
            ("high shelf +6", |b| b.high_shelf(48_000.0, 3200.0, 6.0)),
            ("resonant bp", |b| b.bandpass(48_000.0, 6000.0, 12.0)),
            ("resonant lp", |b| b.lowpass(48_000.0, 80.0, 8.0)),
        ];
        for (name, shape) in shapes {
            let mut f = Biquad::new();
            shape(&mut f);
            ring_out(10.0, |x| {
                f.process(x);
            });
            assert_eq!(
                [f.x1, f.x2, f.y1, f.y2],
                [0.0; 4],
                "{name} left state behind in silence"
            );
        }
        let mut p = OnePole::new(sr, 2400.0);
        ring_out(10.0, |x| {
            p.process(x);
        });
        assert_eq!(p.z, 0.0, "the one-pole left state behind in silence");
    }

    /// The reverb's combs and allpasses, and both ping-pong lines at the echo throw's
    /// long feedback, must ring out to exactly zero.
    #[test]
    fn reverb_and_delay_lines_ring_out_to_exact_zero() {
        let mut verb = Reverb::new(48_000.0);
        ring_out(10.0, |x| {
            verb.process(x, -x);
        });
        let lines = verb
            .combs_l
            .iter()
            .chain(&verb.combs_r)
            .map(|c| &c.buf)
            .chain(verb.allpass_l.iter().chain(&verb.allpass_r).map(|a| &a.buf));
        for buf in lines {
            assert!(
                buf.iter().all(|v| *v == 0.0),
                "a reverb line kept a residue"
            );
        }

        let mut d = Delay::new(48_000.0, 1.5);
        d.set_time(0.357);
        d.set_feedback(0.78);
        ring_out(90.0, |x| {
            d.write_input(x);
        });
        assert!(
            d.buf.iter().chain(&d.buf_r).all(|v| *v == 0.0),
            "the ping-pong lines kept a residue"
        );
        assert_eq!(
            [d.damp.z, d.damp_r.z],
            [0.0; 2],
            "the delay damping kept state"
        );
    }

    /// The ladder rides a -360 dB DC offset instead of `flush`, so its states settle
    /// on that offset. Pinned so nobody removes it: without it they go subnormal.
    #[test]
    fn the_ladder_never_settles_into_subnormals() {
        let mut f = Ladder::new();
        f.set(48_000.0, 300.0, Ladder::q_to_k(10.0));
        ring_out(10.0, |x| {
            f.process(x);
        });
        assert!(
            f.s.iter().all(|s| !s.is_subnormal()),
            "ladder state went subnormal: {:?}",
            f.s
        );
    }

    /// Below the knee the limiter must not touch a single bit.
    #[test]
    fn the_limiter_passes_quiet_material_untouched() {
        let mut lim = Limiter::new(48_000.0, -3.0, -0.3, 0.08);
        for i in 0..48_000 {
            let t = i as f32 / 48_000.0;
            // -4 dBFS peak, under the -3 dBFS knee.
            let l = 0.63 * (t * 330.0 * core::f32::consts::TAU).sin();
            let r = 0.5 * (t * 97.0 * core::f32::consts::TAU).sin();
            let (ol, or) = lim.process(l, r);
            assert_eq!(ol.to_bits(), l.to_bits(), "left altered at {i}");
            assert_eq!(or.to_bits(), r.to_bits(), "right altered at {i}");
        }
        assert_eq!(lim.gain(), 1.0);
    }

    /// Nothing gets past the ceiling, however hot, and the gain recovers afterwards.
    #[test]
    fn the_limiter_holds_the_ceiling_and_recovers() {
        let sr = 48_000.0;
        let ceiling = 10f32.powf(-0.3 / 20.0);
        let mut lim = Limiter::new(sr, -3.0, -0.3, 0.08);
        for i in 0..(sr as usize) {
            let t = i as f32 / sr;
            let x = 4.0 * (t * 55.0 * core::f32::consts::TAU).sin() + noise();
            let (l, r) = lim.process(x, -0.5 * x);
            assert!(
                l.abs() < ceiling && r.abs() < ceiling,
                "over at {i}: {l} {r}"
            );
        }
        for _ in 0..(sr as usize) {
            lim.process(0.0, 0.0);
        }
        assert!(lim.gain() > 0.999, "did not recover: {}", lim.gain());
    }

    /// Maximum resonance, a hot input and a cutoff swept across the whole range at
    /// audio rate: the ladder must stay finite and bounded throughout.
    #[test]
    fn the_ladder_stays_stable_under_max_resonance_and_fast_sweeps() {
        let sr = 48_000.0;
        let mut f = Ladder::new();
        let mut saw = Osc::new(Wave::Saw, 55.0, sr);
        let mut peak = 0.0f32;
        for i in 0..(2.0 * sr) as usize {
            let t = i as f32 / sr;
            // 30 Hz to 21 kHz and back, 200 times a second.
            let sweep = 0.5 + 0.5 * (t * 200.0 * core::f32::consts::TAU).sin();
            f.set(sr, exp_between(30.0, 21_000.0, sweep), 4.0);
            let y = f.process(8.0 * saw.next() + noise());
            assert!(y.is_finite(), "non-finite at {i}");
            peak = peak.max(y.abs());
        }
        assert!(peak < 8.0, "unbounded: peak {peak}");
        // And it rings down to silence, not into denormals or a stuck state.
        f.set(sr, 400.0, 4.0);
        let mut last = 0.0f32;
        for _ in 0..(4.0 * sr) as usize {
            last = f.process(0.0);
        }
        assert!(
            last.is_finite() && last.abs() < 1.0,
            "did not settle: {last}"
        );
    }

    /// The ladder is a lowpass: four poles, so well above cutoff it is far down.
    #[test]
    fn the_ladder_attenuates_above_cutoff() {
        let sr = 48_000.0;
        let level = |hz: f32| -> f32 {
            let mut f = Ladder::new();
            f.set(sr, 500.0, Ladder::q_to_k(0.707));
            let mut e = 0.0f32;
            for i in 0..(sr as usize) / 2 {
                let x = 0.1 * (i as f32 / sr * hz * core::f32::consts::TAU).sin();
                let y = f.process(x);
                if i > 4_800 {
                    e += y * y;
                }
            }
            e
        };
        let pass = level(100.0);
        let stop = level(8_000.0);
        let db = 10.0 * (stop / pass).log10();
        assert!(db < -60.0, "only {db:.1} dB down four octaves above cutoff");
    }

    /// Resonance peaks the response at the cutoff, which is the whole point of it.
    #[test]
    fn the_ladder_resonates_at_cutoff() {
        let sr = 48_000.0;
        let gain_at = |k: f32| -> f32 {
            let mut f = Ladder::new();
            f.set(sr, 1_000.0, k);
            let mut e = 0.0f32;
            for i in 0..(sr as usize) / 2 {
                let x = 0.05 * (i as f32 / sr * 1_000.0 * core::f32::consts::TAU).sin();
                let y = f.process(x);
                if i > 4_800 {
                    e += y * y;
                }
            }
            e
        };
        assert!(gain_at(3.5) > gain_at(0.0) * 4.0);
    }

    #[test]
    fn midi_hz_is_a440_at_69() {
        assert!((midi_hz(69.0) - 440.0).abs() < 1e-4);
    }

    #[test]
    fn geometric_interpolation_hits_endpoints() {
        assert!((geom(0.1, 1.0, 0.0) - 0.1).abs() < 1e-6);
        assert!((geom(0.1, 1.0, 1.0) - 1.0).abs() < 1e-6);
    }

    #[test]
    fn adsr_reaches_peak_then_decays_to_silence() {
        let sr = 48_000.0;
        let mut env = Adsr::new(1.0, 0.01, 0.05, 0.5, 0.05, 0.05, sr);
        let mut peak_seen: f32 = 0.0;
        for _ in 0..(sr as usize) {
            peak_seen = peak_seen.max(env.process());
        }
        assert!(peak_seen > 0.9, "peak {peak_seen}");
        assert!(env.is_done());
    }

    #[test]
    fn adsr_release_now_shortens_the_tail() {
        let sr = 48_000.0;
        let mut env = Adsr::new(1.0, 0.01, 0.01, 0.9, 4.0, 0.02, sr);
        for _ in 0..200 {
            env.process();
        }
        env.release_now();
        for _ in 0..(sr as usize) / 4 {
            env.process();
        }
        assert!(env.is_done());
    }

    #[test]
    fn lowpass_attenuates_highs() {
        let sr = 48_000.0;
        let mut f = Biquad::new();
        f.lowpass(sr, 200.0, FRAC_1_SQRT_2);
        let mut hf = Biquad::new();
        hf.lowpass(sr, 8_000.0, FRAC_1_SQRT_2);
        let mut lp_energy: f32 = 0.0;
        let mut hf_energy: f32 = 0.0;
        for i in 0..4000 {
            let t = i as f32 / sr;
            let x = (t * 6_000.0 * core::f32::consts::TAU).sin();
            lp_energy += f.process(x).powi(2);
            hf_energy += hf.process(x).powi(2);
        }
        assert!(lp_energy < hf_energy * 0.2, "lp {lp_energy} hf {hf_energy}");
    }

    #[test]
    fn delay_returns_the_input_after_one_trip() {
        let sr = 48_000.0;
        let mut d = Delay::new(sr, 0.5);
        d.set_time(0.01);
        d.set_feedback(0.0);
        // Delay time glides toward its target, so let it settle before measuring,
        // otherwise the first trip lands at the old 0.25 s default.
        for _ in 0..(sr as usize) {
            d.process(0.0);
        }
        d.process(1.0);
        // The 10 ms trip should be audible right around its target time.
        let mut peak: f32 = 0.0;
        for _ in 0..(0.012 * sr) as usize {
            peak = peak.max(d.process(0.0).abs());
        }
        assert!(peak > 0.8, "peak {peak}");
    }

    #[test]
    fn delay_time_glides_toward_its_target() {
        let sr = 48_000.0;
        let mut d = Delay::new(sr, 0.5);
        assert_eq!(d.time, 0.25, "starts at the default");
        d.set_time(0.01);
        for _ in 0..(sr as usize) {
            d.process(0.0);
        }
        assert!(
            (d.time - 0.01).abs() < 0.001,
            "did not settle, time {}",
            d.time
        );
    }

    #[test]
    fn oscillators_stay_bounded() {
        let mut osc = Osc::new(Wave::Saw, 220.0, 48_000.0);
        for _ in 0..10_000 {
            assert!(osc.next().abs() <= 1.5);
        }
    }

    /// Count positive-going zero crossings over a known window: for a sine that is
    /// exactly one per cycle, so crossings / seconds is the fundamental in Hz.
    fn measured_hz(target: f32, sr: f32) -> f32 {
        let mut osc = Osc::new(Wave::Sine, target, sr);
        let seconds = 4.0;
        let mut prev = 0.0f32;
        let mut crossings = 0usize;
        for i in 0..(sr * seconds) as usize {
            let v = osc.next();
            if i > 0 && prev <= 0.0 && v > 0.0 {
                crossings += 1;
            }
            prev = v;
        }
        crossings as f32 / seconds
    }

    /// An oscillator has to play the pitch it was asked for.
    ///
    /// `inc` is a phase increment for a phase normalised to 0..1, where one cycle is
    /// `1.0` — so it is `freq / sample_rate`, with no radian conversion. Folding a
    /// `1 / TAU` into it (as this once did) detunes the entire engine down by a factor
    /// of 6.28, about two octaves and a eight semitones flat, which no band-energy or
    /// arrangement test can see because every stem moves together.
    #[test]
    fn oscillators_play_the_pitch_they_were_asked_for() {
        for target in [55.0f32, 110.0, 220.0, 440.0, 880.0] {
            let got = measured_hz(target, 48_000.0);
            let cents = 1200.0 * (got / target).log2();
            assert!(
                cents.abs() < 5.0,
                "asked for {target} Hz, got {got:.3} Hz ({cents:+.1} cents)"
            );
        }
    }

    /// Pitch must not depend on the render rate — the same note at 44.1 kHz and
    /// 48 kHz has to come out as the same frequency.
    #[test]
    fn pitch_is_independent_of_sample_rate() {
        for sr in [44_100.0f32, 48_000.0, 96_000.0] {
            let got = measured_hz(440.0, sr);
            assert!(
                (got - 440.0).abs() < 2.0,
                "A4 at {sr} Hz came out at {got:.3} Hz"
            );
        }
    }
}

/// The soft-knee gain curve both compressors use: the glue compressor here and the mix
/// bus compressor (`dynamics.rs`). `over` is the level above the threshold in dB, `knee`
/// the knee's full width in dB, `slope` is `1 / ratio - 1`. Returns the reduction in dB
/// (0 or negative): none below the knee, a quadratic across it, `slope * over` above.
///
/// A knee of 0 is a hard knee. The quadratic branch would divide 0 by 0 on the
/// threshold itself, so it is answered first; the glue compressor's 8 dB knee never
/// takes that path, so its arithmetic is exactly what it was.
#[inline]
pub(crate) fn knee_reduction_db(over: f32, knee: f32, slope: f32) -> f32 {
    if knee <= 0.0 {
        return if over > 0.0 { slope * over } else { 0.0 };
    }
    if 2.0 * over < -knee {
        0.0 // below the knee: untouched
    } else if 2.0 * over.abs() <= knee {
        slope * (over + knee / 2.0).powi(2) / (2.0 * knee)
    } else {
        slope * over
    }
}

/// Feed-forward peak compressor with a soft knee, matching the dynamics stage the
/// master bus carries before the saturator.
///
/// This is not optional polish. Without it the sum has no level control at all, so
/// the kick and the bass stack linearly, clip at the saturator, and the low end ends up
/// either muddy or gone, depending on the faders. The compressor is what keeps the
/// bottom end present while the loud parts are held down.
///
/// Follows the Web Audio `DynamicsCompressorNode` model: a dB-domain level detector
/// with separate attack and release one-poles, and a quadratic soft knee across
/// `knee_db` either side of the threshold.
#[derive(Clone, Debug)]
pub struct Compressor {
    threshold_db: f32,
    knee_db: f32,
    ratio: f32,
    attack_coef: f32,
    release_coef: f32,
    env_db: f32,
    /// The gain on the last frame.
    gain: f32,
}

impl Compressor {
    pub fn new(
        sample_rate: f32,
        threshold_db: f32,
        knee_db: f32,
        ratio: f32,
        attack: f32,
        release: f32,
    ) -> Self {
        // One-pole coefficients from time constants: `exp(-1 / (t * sr))`.
        let coef = |t: f32| (-1.0 / (t.max(1e-6) * sample_rate)).exp();
        Self {
            threshold_db,
            knee_db: knee_db.max(0.0),
            ratio: ratio.max(1.0),
            attack_coef: coef(attack),
            release_coef: coef(release),
            env_db: -120.0,
            gain: 1.0,
        }
    }

    /// Gain reduction in dB for the current detector level.
    fn reduction_db(&self, level_db: f32) -> f32 {
        let over = level_db - self.threshold_db;
        let slope = 1.0 / self.ratio - 1.0;
        knee_reduction_db(over, self.knee_db, slope)
    }

    /// Compress one stereo frame, stereo-linked.
    ///
    /// One detector step per sample, driven by the louder of the two channels, and
    /// the same gain applied to both. Running a mono compressor left-then-right (as
    /// the master did) stepped the envelope twice per sample, so attack and release
    /// ran at half their configured times, and the detector alternated between the
    /// channels, so a loud left pulled the right down on alternate samples only.
    /// Linking also keeps the stereo image still while the compressor works.
    #[inline]
    pub fn process_stereo(&mut self, left: f32, right: f32) -> (f32, f32) {
        let peak = left.abs().max(right.abs()).max(1e-9);
        let level_db = 20.0 * peak.log10();
        let coef = if level_db > self.env_db {
            self.attack_coef
        } else {
            self.release_coef
        };
        // One-pole smoothing: `coef` is `exp(-1 / (t * sr))`, the fraction of the
        // *previous* envelope kept each sample. This was written the other way round,
        // weighting the new level by ~0.99998, so the detector followed the signal
        // sample by sample and the compressor acted as a waveshaper with no attack or
        // release at all.
        self.env_db = level_db + coef * (self.env_db - level_db);

        let gain = (10.0f32).powf(self.reduction_db(self.env_db) / 20.0);
        self.gain = gain;
        (left * gain, right * gain)
    }

    /// The gain the last frame got.
    #[inline]
    pub fn last_gain(&self) -> f32 {
        self.gain
    }

    /// The detector level in dB, for tests that pin the ballistics.
    #[cfg(test)]
    pub fn envelope_db(&self) -> f32 {
        self.env_db
    }

    pub fn reset(&mut self) {
        self.env_db = -120.0;
    }
}

/// Output safety limiter: a stereo-linked, lookahead-free peak ceiling.
///
/// Sits at the very end of the master, after the EQ, the tape filter and the master
/// gain, all of which come after the compressor and can push the sum past full scale.
/// Without this the browser hard-clips the overs.
///
/// Below the knee (about -3 dBFS) the gain is exactly 1.0, so normal material passes
/// bit-identical. Above it, each peak is mapped onto a `tanh` curve that leaves the
/// knee with unity slope and approaches the ceiling asymptotically, so no sample can
/// reach it. The gain required for that drops instantly (no lookahead, so no added
/// latency and nothing to allocate) and recovers over the release time. One gain
/// serves both channels, so the image does not shift while it works.
#[derive(Clone, Debug)]
pub struct Limiter {
    knee: f32,
    ceiling: f32,
    release_coef: f32,
    gain: f32,
}

impl Limiter {
    /// `knee_db` and `ceiling_db` in dBFS, `release` in seconds.
    pub fn new(sample_rate: f32, knee_db: f32, ceiling_db: f32, release: f32) -> Self {
        let ceiling = 10f32.powf(ceiling_db / 20.0);
        let knee = 10f32.powf(knee_db / 20.0).min(ceiling * 0.99);
        Self {
            knee,
            ceiling,
            release_coef: 1.0 - (-1.0 / (release.max(1e-4) * sample_rate.max(1.0))).exp(),
            gain: 1.0,
        }
    }

    /// The gain a peak of `p` needs so it lands on the soft-knee curve.
    #[inline]
    fn required(&self, p: f32) -> f32 {
        if p <= self.knee {
            return 1.0;
        }
        // Aim a hair (-0.004 dB) under the ceiling: `tanh` saturates to exactly 1.0
        // in f32 for hot input, and the divide-then-multiply can round up by an ulp.
        let span = self.ceiling * 0.9995 - self.knee;
        (self.knee + span * ((p - self.knee) / span).tanh()) / p
    }

    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        let need = self.required(left.abs().max(right.abs()));
        if need < self.gain {
            self.gain = need;
        } else {
            self.gain += (need - self.gain) * self.release_coef;
        }
        (left * self.gain, right * self.gain)
    }

    /// The gain the last frame got, 1.0 when idle.
    #[inline]
    pub fn gain(&self) -> f32 {
        self.gain
    }

    pub fn reset(&mut self) {
        self.gain = 1.0;
    }
}

/// Feedback comb filter: a delay line with a gain-controlled recirculation path.
#[derive(Clone, Debug)]
struct Comb {
    buf: Vec<f32>,
    size: usize,
    idx: usize,
    feedback: f32,
    /// The comb's nominal delay in seconds, which sets how much feedback a given
    /// decay time needs.
    seconds: f32,
}

impl Comb {
    fn new(sample_rate: f32, ms: f32, feedback: f32, stereo_offset: usize) -> Self {
        let size = ((sample_rate * ms / 1000.0).round() as usize + stereo_offset).max(2);
        Self {
            buf: vec![0.0; size],
            size,
            idx: 0,
            feedback,
            seconds: ms / 1000.0,
        }
    }

    /// Feedback for a decay of `rt60` seconds: a comb multiplies by `g` every
    /// `seconds`, so it falls 60 dB (1000x) in `3 * seconds / ln(1/g)`.
    fn feedback_for(seconds: f32, rt60: f32) -> f32 {
        (-3.0 * seconds / rt60.max(0.01))
            .exp()
            .clamp(0.0, ROOM_MAX_FEEDBACK)
    }

    /// Write the input plus a recirculated copy of what leaves the line, and return
    /// what leaves. That recirculation is what turns a single echo into a decay.
    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        let out = self.buf[self.idx];
        self.buf[self.idx] = flush(input + out * self.feedback);
        self.idx += 1;
        if self.idx >= self.size {
            self.idx = 0;
        }
        out
    }

    fn reset(&mut self) {
        self.buf.fill(0.0);
    }
}

/// Series allpass, used to flatten the comb bank into a diffuse tail.
#[derive(Clone, Debug)]
struct Allpass {
    buf: Vec<f32>,
    size: usize,
    idx: usize,
}

impl Allpass {
    fn new(sample_rate: f32, ms: f32, stereo_offset: usize) -> Self {
        let size = ((sample_rate * ms / 1000.0).round() as usize + stereo_offset).max(2);
        Self {
            buf: vec![0.0; size],
            size,
            idx: 0,
        }
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {
        // Schroeder allpass with g = 0.5: flat magnitude, phase scrambled.
        const G: f32 = 0.5;
        let buffered = self.buf[self.idx];
        let out = buffered - G * input;
        self.buf[self.idx] = flush(input + G * out);
        self.idx += 1;
        if self.idx >= self.size {
            self.idx = 0;
        }
        out
    }

    fn reset(&mut self) {
        self.buf.fill(0.0);
    }
}

/// A short room: four parallel combs into two series allpasses, per channel.
///
/// The original loads a `ConvolverNode` with 0.35 s of exponentially-decaying noise at
/// 7% wet. That IR is spectrally flat with a smooth decay, which is precisely what a
/// comb-and-allpass network synthesises, so this is an equivalent model rather than a
/// sample-accurate copy — a real 16 800-tap convolution would cost roughly 800 M MACs
/// per second, which an audio thread cannot afford. The feedback is tuned to match the
/// original's decay length and the right-hand combs are offset so the room is wide
/// instead of centred.
pub struct Reverb {
    combs_l: Vec<Comb>,
    combs_r: Vec<Comb>,
    allpass_l: Vec<Allpass>,
    allpass_r: Vec<Allpass>,
}

/// RT60 of the original impulse response: `(1 - i/len)^2.8` reaches -60 dB about 91%
/// of the way through 0.35 s, so roughly 0.32 s. It is the room's default decay.
pub const ROOM_RT60: f32 = 0.32;
/// The comb feedback ceiling. With the longest comb (43.7 ms) this allows a decay of
/// about 2.5 s, which is where a four-comb room stops sounding like a room and starts
/// ringing at its comb pitches.
const ROOM_MAX_FEEDBACK: f32 = 0.95;
/// The decay range the room offers, in seconds.
pub const ROOM_RT60_MIN: f32 = 0.2;
pub const ROOM_RT60_MAX: f32 = 2.5;

impl Reverb {
    /// Comb delays in milliseconds. Prime-ish and mutually non-harmonic, so the
    /// recirculations land at different times and the tail does not ring as one pitch.
    const COMB_MS: [f32; 4] = [29.7, 37.1, 41.1, 43.7];
    const ALLPASS_MS: [f32; 2] = [5.0, 1.7];
    /// Fraction of a sample period by which the right channel is offset, decorrelating
    /// the two sides enough to be heard as width.
    const STEREO_OFFSET: f32 = 0.0117;

    pub fn new(sample_rate: f32) -> Self {
        let offset = (sample_rate * Self::STEREO_OFFSET) as usize;
        let mut combs_l = Vec::new();
        let mut combs_r = Vec::new();
        for ms in Self::COMB_MS {
            // Solve the comb's feedback for the target decay time.
            //
            // A comb recirculates its output every `seconds`, multiplying by `g` each
            // pass, so the time for the amplitude to fall 1000x is `3 * seconds /
            // ln(1/g)`. Inverting that for the target RT gives the expression below.
            // (Sample rate does not appear: `seconds` is already the delay in seconds,
            // and dividing by `sr` here would drive the gain to ~1.0 and the room would
            // never die.)
            let feedback = Comb::feedback_for(ms / 1000.0, ROOM_RT60);
            combs_l.push(Comb::new(sample_rate, ms, feedback, 0));
            combs_r.push(Comb::new(sample_rate, ms, feedback, offset));
        }

        let allpass_l = Self::ALLPASS_MS
            .iter()
            .map(|ms| Allpass::new(sample_rate, *ms, 0))
            .collect();
        let allpass_r = Self::ALLPASS_MS
            .iter()
            .map(|ms| Allpass::new(sample_rate, *ms, offset))
            .collect();

        Self {
            combs_l,
            combs_r,
            allpass_l,
            allpass_r,
        }
    }

    fn voice(combs: &mut [Comb], allpass: &mut [Allpass], input: f32) -> f32 {
        let mut acc = 0.0;
        for comb in combs.iter_mut() {
            acc += comb.process(input);
        }
        let mut out = acc * 0.25;
        for ap in allpass.iter_mut() {
            out = ap.process(out);
        }
        out
    }

    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        let l = Self::voice(&mut self.combs_l, &mut self.allpass_l, left);
        let r = Self::voice(&mut self.combs_r, &mut self.allpass_r, right);
        (l, r)
    }

    /// Retune every comb for a decay of `rt60` seconds, clamped to the room's range.
    ///
    /// Only the feedback changes, never the delay lengths, so nothing in the lines
    /// jumps: the tail already ringing simply starts dying at the new rate.
    pub fn set_rt60(&mut self, rt60: f32) {
        let rt = if rt60.is_finite() {
            rt60.clamp(ROOM_RT60_MIN, ROOM_RT60_MAX)
        } else {
            ROOM_RT60
        };
        for c in self.combs_l.iter_mut().chain(self.combs_r.iter_mut()) {
            c.feedback = Comb::feedback_for(c.seconds, rt);
        }
    }

    /// Take `from`'s decay, keeping this room's own sound.
    #[inline]
    pub fn decay_like(&mut self, from: &Self) {
        if self.combs_l[0].feedback == from.combs_l[0].feedback {
            return;
        }
        for (c, f) in self.combs_l.iter_mut().zip(&from.combs_l) {
            c.feedback = f.feedback;
        }
        for (c, f) in self.combs_r.iter_mut().zip(&from.combs_r) {
            c.feedback = f.feedback;
        }
    }

    pub fn reset(&mut self) {
        for c in self.combs_l.iter_mut().chain(self.combs_r.iter_mut()) {
            c.reset();
        }
        for a in self.allpass_l.iter_mut().chain(self.allpass_r.iter_mut()) {
            a.reset();
        }
    }
}

/// A biquad with independent state for each channel.
///
/// The Web Audio filters this replaces are single nodes fed stereo, and Web Audio gives
/// every channel of a filter its own delay line while sharing coefficients. A lone
/// [`Biquad`] alternated left-then-right instead shares one delay line between the two,
/// so the channels contaminate each other's state — a low shelf at 180 Hz with a
/// ~9 ms memory feeds a ninth of the right channel's history into the left. On a mix
/// where the bass and the kick alternate between channels that is enough to hollow the
/// low end out, which is exactly what it sounds like.
#[derive(Clone, Default)]
pub struct StereoBiquad {
    l: Biquad,
    r: Biquad,
}

impl StereoBiquad {
    pub fn new() -> Self {
        Self::default()
    }

    /// Configure both channels identically. Coefficients are shared; state is not.
    pub fn configure(&mut self, f: impl Fn(&mut Biquad)) {
        f(&mut self.l);
        f(&mut self.r);
    }

    #[inline]
    pub fn lowpass(&mut self, sr: f32, freq: f32, q: f32) {
        self.configure(|b| b.lowpass(sr, freq, q));
    }

    #[inline]
    pub fn highpass(&mut self, sr: f32, freq: f32, q: f32) {
        self.configure(|b| b.highpass(sr, freq, q));
    }

    #[inline]
    pub fn low_shelf(&mut self, sr: f32, freq: f32, gain_db: f32) {
        self.configure(|b| b.low_shelf(sr, freq, gain_db));
    }

    #[inline]
    pub fn high_shelf(&mut self, sr: f32, freq: f32, gain_db: f32) {
        self.configure(|b| b.high_shelf(sr, freq, gain_db));
    }

    #[inline]
    pub fn peaking(&mut self, sr: f32, freq: f32, q: f32, gain_db: f32) {
        self.configure(|b| b.peaking(sr, freq, q, gain_db));
    }

    /// The same filter with no history (stem export).
    pub fn fresh(&self) -> Self {
        let mut f = self.clone();
        f.reset();
        f
    }

    /// Take `from`'s coefficients, keeping this filter's own history.
    #[inline]
    pub fn tune_like(&mut self, from: &Self) {
        self.l.tune_like(&from.l);
        self.r.tune_like(&from.r);
    }

    /// Filter one stereo frame, each channel through its own state.
    #[inline]
    pub fn process(&mut self, left: f32, right: f32) -> (f32, f32) {
        (self.l.process(left), self.r.process(right))
    }

    pub fn reset(&mut self) {
        self.l.reset();
        self.r.reset();
    }
}
