use super::*;
use crate::mixer::Master;
use crate::{Engine, Track};

const SR: f32 = 48_000.0;
const BASS: usize = Stem::Bass as usize;

/// On, with a hard knee and the key filter out of the way: amount, attack, release, mix,
/// threshold, ratio; the music target.
fn setting(amount: f32, a: f32, rel: f32, mix: f32, t: f32, ratio: f32) -> [f32; VECTOR_LEN] {
    [1.0, 1.0, amount, a, rel, mix, t, ratio, 0.0, 20.0]
}

/// The Deep Pump preset: a long, deep duck on every music stem.
const DEEP: [f32; VECTOR_LEN] = [1.0, 1.0, 12.0, 2.0, 250.0, 1.0, -30.0, 4.0, 6.0, 20.0];

fn running(sr: f32, v: [f32; VECTOR_LEN]) -> KickDucker {
    let mut d = KickDucker::new(sr);
    assert!(d.set(&v));
    // The bypass fade first, on silence.
    for _ in 0..(sr as usize / 5) {
        d.process(0.0, 0.0);
    }
    d.take_reduction();
    d.take_key();
    d
}

/// A 1 kHz square: its peak is its level on every sample, well above the key filter.
fn square(i: usize, sr: f32, amp: f32) -> f32 {
    if (i as f32 * 1000.0 / sr).fract() < 0.5 {
        amp
    } else {
        -amp
    }
}

fn db(x: f32) -> f32 {
    20.0 * x.log10()
}

fn hold(d: &mut KickDucker, level_db: f32, seconds: f32, sr: f32) -> Gains {
    let amp = db_to_gain(level_db);
    let mut g = Gains::UNITY;
    for i in 0..(seconds * sr) as usize {
        let x = square(i, sr, amp);
        g = d.process(x, x);
    }
    g
}

#[test]
fn a_fresh_stage_is_off_idle_and_at_unity() {
    let mut d = KickDucker::new(SR);
    assert!(d.idle());
    assert_eq!(d.values(), DEFAULT);
    for x in [0.0f32, 1.0, -3.0, f32::NAN, f32::INFINITY] {
        assert_eq!(d.process(x, x), Gains::UNITY);
    }
    assert!(d.take_reduction().is_nan(), "a bypassed stage read");
    assert!(d.take_key().is_nan());
}

#[test]
fn no_trigger_is_exactly_unity() {
    let mut d = running(SR, DEEP);
    for _ in 0..10_000 {
        assert_eq!(d.process(0.0, 0.0), Gains::UNITY);
    }
    assert_eq!(d.take_reduction(), 0.0);
    assert_eq!(d.take_key(), SILENCE_DB);
    // And a key under a hard-kneed threshold.
    let mut d = running(SR, setting(12.0, 1.0, 50.0, 1.0, -20.0, 4.0));
    assert_eq!(hold(&mut d, -30.0, 0.2, SR), Gains::UNITY);
}

#[test]
fn the_curve_sets_the_depth_until_the_amount_caps_it() {
    // 8 dB over at 4:1 is 6 dB of reduction, under a 12 dB cap.
    let mut d = running(SR, setting(12.0, 1.0, 1000.0, 1.0, -20.0, 4.0));
    let g = hold(&mut d, -12.0, 0.5, SR);
    assert!((db(g.of(BASS)) + 6.0).abs() < 0.3, "{}", db(g.of(BASS)));
    // 20 dB over would be 15 dB: the Amount holds it at 12, however hard it is driven.
    for level in [0.0, 24.0] {
        let g = hold(&mut d, level, 0.5, SR);
        assert!((db(g.of(BASS)) + 12.0).abs() < 0.01, "{}", db(g.of(BASS)));
    }
    assert!(d.take_reduction() >= -12.001);
    // Amount 0 never reduces, whatever the key does.
    let mut d = running(SR, setting(0.0, 0.1, 20.0, 1.0, -60.0, 20.0));
    assert_eq!(hold(&mut d, 0.0, 0.2, SR), Gains::UNITY);
}

#[test]
fn attack_and_release_follow_their_times_at_either_rate() {
    for sr in [44_100.0f32, 48_000.0] {
        let (attack, release) = (10.0f32, 200.0f32);
        let mut d = running(sr, setting(12.0, attack, release, 1.0, -40.0, 20.0));
        for i in 0..(attack * 0.001 * sr).round() as usize {
            let x = square(i, sr, 1.0);
            d.process(x, x);
        }
        let frac = d.reduction_db() / -12.0;
        assert!((frac - 0.632).abs() < 0.02, "{sr} Hz attack: {frac}");
        hold(&mut d, 0.0, 0.3, sr);
        assert!((d.reduction_db() + 12.0).abs() < 0.01);
        for _ in 0..(release * 0.001 * sr).round() as usize {
            d.process(0.0, 0.0);
        }
        // The key filter rings for a moment after the key stops, so a little is left over.
        let frac = d.reduction_db() / -12.0;
        assert!((frac - 0.368).abs() < 0.03, "{sr} Hz release: {frac}");
    }
}

#[test]
fn mix_blends_from_nothing_to_all_of_it() {
    let at = |mix: f32| {
        let mut d = running(SR, setting(12.0, 1.0, 1000.0, mix, -40.0, 20.0));
        let g = hold(&mut d, 0.0, 0.5, SR).of(BASS);
        (g, d.take_reduction())
    };
    let full = db_to_gain(-12.0);
    assert_eq!(at(0.0), (1.0, 0.0));
    let (g, read) = at(1.0);
    assert!((g - full).abs() < 1e-4 && (read + 12.0).abs() < 0.01);
    // Half: the meter reads what the target got, not what the detector asked for.
    let (g, read) = at(0.5);
    let want = 0.5 + 0.5 * full;
    assert!((g - want).abs() < 1e-4 && (read - db(want)).abs() < 0.01);
}

#[test]
fn either_channel_of_the_key_ducks_both_sides_alike() {
    let run = |l: f32, r: f32| {
        let mut d = running(SR, DEEP);
        let mut g = Gains::UNITY;
        for i in 0..4800 {
            let x = square(i, SR, 1.0);
            g = d.process(x * l, x * r);
        }
        g
    };
    // One gain per stem, applied to left and right: the louder side drives it.
    assert_eq!(run(1.0, 0.0), run(0.0, 1.0));
    assert_eq!(run(1.0, 0.2), run(1.0, 1.0));
}

#[test]
fn only_the_target_group_is_turned_down() {
    let mut music = running(SR, DEEP);
    let g = hold(&mut music, 0.0, 0.2, SR);
    let mut v = DEEP;
    v[TARGET] = 0.0;
    let mut bass = running(SR, v);
    let b = hold(&mut bass, 0.0, 0.2, SR);
    for (option, gains) in [(1usize, g), (0, b)] {
        for stem in Stem::ALL {
            let got = gains.of(stem.index());
            if TARGETS[option].contains(&stem) {
                assert!(got < 0.3, "{stem:?} was not ducked: {got}");
            } else {
                assert_eq!(got, 1.0, "{stem:?} was ducked");
            }
        }
    }
    assert!(!TARGETS.iter().any(|t| t.contains(&KEY)));
}

#[test]
fn the_key_filter_only_shapes_the_key() {
    // A 50 Hz key: open, it ducks; with the filter at 500 Hz it is 40 dB down.
    let run = |hz: f32| {
        let mut v = setting(12.0, 1.0, 50.0, 1.0, -20.0, 20.0);
        v[KEY_HPF_HZ] = hz;
        let mut d = running(SR, v);
        for i in 0..19_200 {
            if i == 9_600 {
                // Steady state only: a tone starting from nothing has highs of its own.
                d.take_reduction();
                d.take_key();
            }
            let x = (i as f32 * 50.0 / SR * core::f32::consts::TAU).sin() * 0.8;
            d.process(x, x);
        }
        (d.take_reduction(), d.take_key())
    };
    let (open, key) = run(20.0);
    assert!(open < -11.0 && key > -4.0, "{open} {key}");
    let (cut, key) = run(500.0);
    assert!(cut > -0.5 && key < -30.0, "{cut} {key}");
}

#[test]
fn bad_settings_are_refused_whole() {
    let mut d = running(SR, DEEP);
    let mut bad: Vec<Vec<f32>> = vec![vec![], DEEP[..9].to_vec(), [&DEEP[..], &[0.0]].concat()];
    for i in 0..VECTOR_LEN {
        let (lo, hi) = RANGES[i];
        for x in [
            f32::NAN,
            f32::INFINITY,
            f32::NEG_INFINITY,
            lo - 0.5,
            hi + 0.5,
        ] {
            let mut v = DEEP.to_vec();
            v[i] = x;
            bad.push(v);
        }
    }
    for i in [ENABLED, TARGET] {
        let mut v = DEEP.to_vec();
        v[i] = 0.5;
        bad.push(v);
    }
    for v in bad {
        assert!(!d.set(&v), "{v:?}");
        assert_eq!(d.values(), DEEP);
    }
    let g = hold(&mut d, 0.0, 0.2, SR);
    assert!(
        (db(g.of(BASS)) + 12.0).abs() < 0.05,
        "still the old setting"
    );
}

/// Hostile keys, settings changed mid-stream, both rates: every gain is finite, never
/// above unity and never under the deepest Amount.
#[test]
fn extreme_input_never_leaves_the_bounds() {
    for sr in [44_100.0f32, 48_000.0] {
        let mut d = running(sr, setting(24.0, 0.1, 20.0, 1.0, -60.0, 20.0));
        let nasty = [
            f32::NAN,
            f32::INFINITY,
            f32::MIN,
            f32::MAX,
            1e-41,
            0.0,
            -1.0,
        ];
        for i in 0..200_000usize {
            if i % 5_000 == 0 {
                let k = (i / 5_000) % 3;
                assert!(d.set(&[setting(24.0, 0.1, 20.0, 1.0, -60.0, 20.0), DEEP, DEFAULT][k]));
            }
            let g = d.process(nasty[i % 7], nasty[(i / 7) % 7]);
            for s in 0..8 {
                let g = g.of(s);
                assert!((0.063..=1.0).contains(&g), "{g} at {i}");
            }
        }
    }
}

/// The gain moves at the attack and release rates only: switching on and off, changing
/// the target and changing the Amount while ducked never step it.
#[test]
fn control_changes_do_not_step_the_gain() {
    let mut d = running(SR, DEEP);
    let mut other = DEEP;
    (other[TARGET], other[AMOUNT_DB], other[MIX]) = (0.0, 3.0, 0.4);
    let mut off = DEEP;
    off[ENABLED] = 0.0;
    let mut last = hold(&mut d, 0.0, 0.5, SR);
    for (n, v) in [other, off, DEEP, off, other, DEEP].iter().enumerate() {
        assert!(d.set(v));
        for i in 0..9600 {
            let x = square(i, SR, 1.0);
            let g = d.process(x, x);
            for s in [BASS, Stem::Lead as usize] {
                let step = (g.of(s) - last.of(s)).abs();
                assert!(step < 0.02, "change {n}: a step of {step} at {i}");
            }
            last = g;
        }
    }
}

#[test]
fn off_fades_out_and_then_is_idle_with_no_reading() {
    let mut d = running(SR, DEEP);
    hold(&mut d, 0.0, 0.2, SR);
    let mut off = DEEP;
    off[ENABLED] = 0.0;
    assert!(d.set(&off));
    assert!(!d.idle(), "the fade was skipped");
    hold(&mut d, 0.0, 0.5, SR);
    assert!(d.idle());
    d.take_reduction();
    d.take_key();
    hold(&mut d, 0.0, 0.01, SR);
    assert!(d.take_reduction().is_nan() && d.take_key().is_nan());
}

// ---- In the engine ------------------------------------------------------------------

fn warehouse() -> Track {
    let raw = std::fs::read_to_string(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../public/library/warehouse.json"
    ))
    .expect("the track");
    let doc: serde_json::Value = serde_json::from_str(&raw).expect("json");
    serde_json::from_value(doc["track"].clone()).expect("a track")
}

fn engine(v: Option<&[f32]>) -> Engine {
    let mut e = Engine::new(SR);
    e.reset_noise();
    e.load_track(warehouse());
    if let Some(v) = v {
        assert!(e.set_sidechain(v));
    }
    e.play();
    e
}

/// Every stem's bus, after its fader and the duck, sample by sample.
fn buses(e: &mut Engine, seconds: f32) -> Vec<[f32; 8]> {
    let (mut l, mut r) = ([0.0f32], [0.0f32]);
    (0..(seconds * SR) as usize)
        .map(|_| {
            e.process(&mut l, &mut r);
            core::array::from_fn(|i| e.channels[i].bus.left)
        })
        .collect()
}

#[test]
fn in_the_engine_the_drums_are_untouched_and_the_targets_ducked() {
    let plain = buses(&mut engine(None), 4.0);
    for target in [0usize, 1] {
        let mut v = DEEP;
        v[TARGET] = target as f32;
        let mut e = engine(Some(&v));
        let ducked = buses(&mut e, 4.0);
        for stem in Stem::ALL {
            let i = stem.index();
            let pairs = plain.iter().zip(&ducked).map(|(a, b)| (a[i], b[i]));
            if TARGETS[target].contains(&stem) {
                let deepest = pairs
                    .filter(|(a, _)| a.abs() > 1e-3)
                    .map(|(a, b)| b / a)
                    .fold(None, |m: Option<f32>, x| Some(m.map_or(x, |m| m.min(x))));
                // A stem this track leaves silent has nothing to measure.
                if let Some(g) = deepest {
                    assert!((-12.05..-11.0).contains(&db(g)), "{stem:?}: {}", db(g));
                }
            } else {
                for (a, b) in pairs {
                    assert_eq!(a.to_bits(), b.to_bits(), "{stem:?} changed");
                }
            }
        }
    }
}

/// The key is what is heard: cut the kick, turn it down or solo something else and
/// nothing ducks. The built-in pump has its own rule and is not this stage.
#[test]
fn a_cut_or_unsoloed_kick_does_not_duck() {
    type Change = fn(&mut Engine);
    let cases: [(&str, Change, bool); 5] = [
        ("audible", |_| {}, true),
        ("muted", |e| e.set_muted(Stem::Kick, true), false),
        ("fader down", |e| e.set_volume(Stem::Kick, 0.0), false),
        ("bass soloed", |e| e.set_solo(Stem::Bass, true), false),
        (
            "kick and bass soloed",
            |e| {
                e.set_solo(Stem::Bass, true);
                e.set_solo(Stem::Kick, true);
            },
            true,
        ),
    ];
    for (name, change, ducks) in cases {
        let mut e = engine(Some(&DEEP));
        change(&mut e);
        buses(&mut e, 2.0);
        let r = e.take_sidechain_reduction();
        let key = e.take_sidechain_key();
        assert_eq!(r < -11.0, ducks, "{name}: {r}");
        assert_eq!(r == 0.0, !ducks, "{name}: {r}");
        assert_eq!(key > -30.0, ducks, "{name}: key {key}");
    }
    // Cut while playing: the kick's own fade ends the duck, which releases to unity.
    let mut e = engine(Some(&DEEP));
    buses(&mut e, 1.0);
    e.set_muted(Stem::Kick, true);
    buses(&mut e, 4.0);
    e.take_sidechain_reduction();
    buses(&mut e, 0.1);
    assert!(e.take_sidechain_reduction() > -0.01);
}

/// Two decks: the outgoing one's kick never ducks the incoming one.
#[test]
fn a_deck_does_not_duck_to_the_other_deck() {
    let mut a = engine(Some(&DEEP));
    let mut b = engine(Some(&DEEP));
    b.set_muted(Stem::Kick, true);
    for _ in 0..200 {
        buses(&mut a, 0.005);
        buses(&mut b, 0.005);
    }
    assert!(a.take_sidechain_reduction() < -11.0);
    assert_eq!(b.take_sidechain_reduction(), 0.0);
}

/// Stop mid-duck: the tails fade from the level they were at, with no step back up, and
/// no reading is left behind.
#[test]
fn stop_keeps_the_gain_and_clears_the_reading() {
    let mut e = engine(Some(&DEEP));
    buses(&mut e, 0.05);
    let before = e.sidechain.reduction_db();
    assert!(before < -10.0);
    e.stop();
    assert!(e.take_sidechain_reduction().is_nan());
    buses(&mut e, 1.0 / SR);
    let after = e.sidechain.reduction_db();
    assert!((after - before).abs() < 0.2, "{before} -> {after}");
    buses(&mut e, 5.0);
    assert!(e.sidechain.reduction_db() > -1e-3);
}

/// The returns are shared with the drums and are not ducked, but they must not undo the
/// duck: at the lead's stock send (the highest) and the stock echo and room, a 12 dB
/// duck measured at the output with everything returning is within 1 dB of the same duck
/// with no returns at all.
#[test]
fn the_wet_returns_do_not_defeat_the_duck() {
    let depth = |wet: bool| {
        let mut m = Master::new(SR);
        m.set_delay_time(126.0, 1.0);
        if !wet {
            m.set_echo_return(0.0);
            m.set_reverb_mix(0.0);
        }
        crate::dsp::reset_noise();
        let beat = (SR * 60.0 / 126.0) as usize;
        let (mut down, mut up) = (0.0f64, 0.0f64);
        for i in 0..beat * 24 {
            let at = i % beat;
            let ducked = at < beat / 4;
            // Quiet, so the glue compressor and the saturator stay out of it.
            let x = crate::dsp::noise() * 0.02 * if ducked { db_to_gain(-12.0) } else { 1.0 };
            m.feed_send(x, x, Stem::Lead.send());
            let (l, _) = m.process(x, x);
            // Skip the first beats and the filters' settling after each edge.
            if i > beat * 8 && at % (beat / 4) > 2_000 {
                if ducked {
                    down += (l * l) as f64;
                } else if at < beat / 2 {
                    up += (l * l) as f64;
                }
            }
        }
        10.0 * (down / up).log10()
    };
    let (dry, wet) = (depth(false), depth(true));
    assert!((dry + 12.0).abs() < 0.3, "dry {dry}");
    assert!(
        wet - dry < 1.0,
        "returns lift the duck from {dry:.2} to {wet:.2} dB"
    );
}
