//! Stem export (Night 27, version 1.1; ADR-041, `contracts/stems.json`): one render of the
//! music, split into the stems it was mixed from.
//!
//! The master chain isn't linear: two compressors, a saturator and a limiter each act on
//! the whole mix, so rendering one stem at a time and adding the files up doesn't give the
//! mix back. But each of those stages only multiplies its input by a gain. Here the mix is
//! rendered once, exactly as always, and the gains it used on each sample ([`Tap`]) are
//! applied to every stem in its own copy of what *is* linear: the filters, the echo and the
//! room. So the stems, added together, are the mix, to float rounding, and each carries its
//! own echo and room.
//!
//! - Nine lanes: the eight stems, then the transition sounds (Rise, crash, spin), which have
//!   no channel of their own.
//! - Every lane comes out of the same `process()` call, so they start and end together and
//!   share the noise, the humanizing and the clock.
//! - Off (the default, and always for live playback) none of this exists: no memory and one
//!   check a sample. On, the mix's own output is bit for bit what it was.
//!
//! Memory is taken when it is switched on; nothing here allocates while rendering.

use crate::dsp::{Delay, Reverb, StereoBiquad};
use crate::mixer::{Master, PING_PONG_GAIN};
use crate::repeat::{Repeat, CHANNELS};

/// The eight stems and the transition sounds.
pub const LANES: usize = 9;
/// The transition sounds' lane, after the stems in their channel order.
pub const TRANSITIONS: usize = 8;
/// The most frames one `process()` call can hand over.
pub const MAX_BLOCK: usize = 512;

/// The gains the mix used on one sample, recorded by [`Master::process_with_returns`].
#[derive(Clone, Copy, Default)]
pub struct Tap {
    /// The echo throw into the delay line, and the returns' levels with their gates.
    pub throw: f32,
    pub verb: f32,
    pub wet: f32,
    /// The glue compressor and the dry trim after it.
    pub glue: f32,
    /// The saturator's gain on its two oversampled points, per channel.
    pub sat: [[f32; 2]; 2],
    /// The mix bus compressor and the master level.
    pub level: f32,
    pub width: f32,
    /// Balance, filter-hold trim and limiter, per channel.
    pub out: [f32; 2],
    /// The filters were retuned before this sample.
    pub retuned: bool,
    /// The echo and room history was cleared on this sample.
    pub cleared: bool,
}

/// What one lane sends the master for one sample: dry left and right, returns left and
/// right, echo send. The order [`Repeat`] captures.
type Feed = [f32; CHANNELS];

struct Lane {
    feed: Feed,
    hp: StereoBiquad,
    verb_pre: StereoBiquad,
    echo_hp: StereoBiquad,
    low: StereoBiquad,
    mid: StereoBiquad,
    high: StereoBiquad,
    sweep: StereoBiquad,
    delay: Delay,
    verb: Reverb,
    shaper_prev: [f32; 2],
    /// This lane's own Beat Repeat recording.
    repeat: Vec<Feed>,
}

pub struct Stems {
    lanes: Vec<Lane>,
    /// Interleaved: per frame, per lane, left and right.
    out: Vec<f32>,
    frames: usize,
}

impl Stems {
    pub fn new(sample_rate: f32, master: &Master, repeat: &Repeat) -> Self {
        let lanes = (0..LANES)
            .map(|_| Lane {
                feed: [0.0; CHANNELS],
                hp: master.hp.fresh(),
                verb_pre: master.verb_pre.fresh(),
                echo_hp: master.echo_hp.fresh(),
                low: master.low.fresh(),
                mid: master.mid.fresh(),
                high: master.high.fresh(),
                sweep: master.sweep.fresh(),
                delay: master.delay.fresh(),
                verb: Reverb::new(sample_rate),
                shaper_prev: [0.0; 2],
                repeat: repeat.fresh_buffer(),
            })
            .collect();
        Self {
            lanes,
            out: vec![0.0; MAX_BLOCK * LANES * 2],
            frames: 0,
        }
    }

    /// A `process()` call starts.
    pub fn begin(&mut self) {
        self.frames = 0;
    }

    #[inline]
    pub fn feed(&mut self, lane: usize, feed: Feed) {
        self.lanes[lane].feed = feed;
    }

    /// Beat Repeat on every lane, as it is about to act on the mix: call before
    /// [`Repeat::process`].
    pub fn repeat(&mut self, repeat: &mut Repeat) {
        for lane in &mut self.lanes {
            repeat.process_beside(&mut lane.feed, &mut lane.repeat);
        }
    }

    /// Everything the lanes hold, cleared with the master ([`Master::reset`]).
    pub fn reset(&mut self) {
        for lane in &mut self.lanes {
            lane.hp.reset();
            lane.low.reset();
            lane.mid.reset();
            lane.high.reset();
            lane.sweep.reset();
            lane.shaper_prev = [0.0; 2];
            lane.clear_returns();
        }
    }

    /// One sample of every lane through its own chain, with the gains the mix just used.
    pub fn render(&mut self, master: &Master, output_gain: f32) {
        let at = self.frames * LANES * 2;
        if self.frames >= MAX_BLOCK {
            return;
        }
        for (i, lane) in self.lanes.iter_mut().enumerate() {
            let (l, r) = lane.process(master);
            self.out[at + i * 2] = l * output_gain;
            self.out[at + i * 2 + 1] = r * output_gain;
        }
        self.frames += 1;
    }

    /// The last `process()` call's lanes; returns its frames.
    pub fn read_into(&self, out: &mut [f32]) -> u32 {
        let frames = self.frames.min(out.len() / (LANES * 2));
        let n = frames * LANES * 2;
        out[..n].copy_from_slice(&self.out[..n]);
        frames as u32
    }
}

impl Lane {
    fn clear_returns(&mut self) {
        self.delay.reset();
        self.verb.reset();
        self.verb_pre.reset();
        self.echo_hp.reset();
    }

    /// [`Master::process_with_returns`], stage for stage, with its gains.
    #[inline]
    fn process(&mut self, m: &Master) -> (f32, f32) {
        let t = &m.tap;
        if t.retuned {
            self.low.tune_like(&m.low);
            self.mid.tune_like(&m.mid);
            self.high.tune_like(&m.high);
            self.sweep.tune_like(&m.sweep);
        }
        let [left, right, ret_l, ret_r, send] = self.feed;

        self.delay.aim_like(&m.delay);
        let (wet_l, wet_r) = self.delay.tap_stereo();
        let (wet_l, wet_r) = (wet_l * PING_PONG_GAIN, wet_r * PING_PONG_GAIN);
        let throw = if t.throw > 0.0 {
            let (l, r) = self.echo_hp.process(ret_l, ret_r);
            0.5 * (l + r) * t.throw
        } else {
            0.0
        };
        self.delay.write_input(send + throw);

        self.verb.decay_like(&m.verb);
        let (send_l, send_r) = self.verb_pre.process(ret_l, ret_r);
        let (verb_l, verb_r) = self.verb.process(send_l, send_r);
        if t.cleared {
            self.clear_returns();
        }

        let (l, r) = self.hp.process(
            left + verb_l * t.verb + wet_l * t.wet,
            right + verb_r * t.verb + wet_r * t.wet,
        );
        let l = self.saturate(0, l * t.glue, t.sat[0]);
        let r = self.saturate(1, r * t.glue, t.sat[1]);

        let (l, r) = self.low.process(l, r);
        let (l, r) = self.mid.process(l, r);
        let (l, r) = self.high.process(l, r);
        let (l, r) = self.sweep.process(l, r);
        let (mut l, mut r) = (l * t.level, r * t.level);
        if t.width != 1.0 {
            let mid = 0.5 * (l + r);
            let side = 0.5 * (l - r) * t.width;
            l = mid + side;
            r = mid - side;
        }
        (l * t.out[0], r * t.out[1])
    }

    /// The saturator's two points, each at the gain the mix got there.
    #[inline]
    fn saturate(&mut self, ch: usize, x: f32, gain: [f32; 2]) -> f32 {
        let up = 0.5 * (x + self.shaper_prev[ch]);
        self.shaper_prev[ch] = x;
        0.5 * (up * gain[0] + x * gain[1])
    }
}
