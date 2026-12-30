//! A setting given to an engine that hasn't rendered yet is in force from its first sample
//! (Night 29). An export makes a new engine and plays at once; live, the compressor and the
//! sidechain have long finished fading in by the time Play is pressed. Before this, an
//! export's first kick was compressed and ducked slightly less than the live one.

use bckgrnd_msc_engine::{Engine, Track};

const COMP: [f32; 8] = [1.0, -24.0, 4.0, 5.0, 120.0, 6.0, 0.0, 1.0];
const DUCK: [f32; 10] = [1.0, 1.0, 12.0, 2.0, 250.0, 1.0, -30.0, 4.0, 6.0, 20.0];

fn library(name: &str) -> Track {
    let path = format!(
        "{}/../public/library/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let doc: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect(&path)).expect("valid JSON");
    serde_json::from_value(doc["track"].clone()).expect("a track")
}

fn engine(sr: f32) -> Engine {
    let mut e = Engine::new(sr);
    e.load_track(library("warehouse"));
    e
}

fn render(e: &mut Engine, blocks: usize) -> Vec<f32> {
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    let mut out = Vec::with_capacity(blocks * 256);
    for _ in 0..blocks {
        e.process(&mut l, &mut r);
        out.extend_from_slice(&l);
        out.extend_from_slice(&r);
    }
    out
}

/// Play from the top with the noise stream where a fresh worker starts it.
fn play(e: &mut Engine, blocks: usize) -> Vec<f32> {
    e.reset_noise();
    e.play();
    render(e, blocks)
}

fn worst(a: &[f32], b: &[f32]) -> f32 {
    a.iter().zip(b).fold(0.0, |w, (a, b)| w.max((a - b).abs()))
}

/// The first beat of an export is the first beat of an engine that sat ready for a second,
/// as the live one does.
#[test]
fn an_exports_first_kick_is_the_live_one() {
    for sr in [44_100.0f32, 48_000.0] {
        // A new engine's start differs a little from an idle one's with neither on, as it
        // did in 1.0, whose exported bytes are kept. Neither stage may add to that.
        let mut bare = 0.0;
        for (name, comp, duck) in [
            ("neither", false, false),
            ("compressor", true, false),
            ("sidechain", false, true),
            ("both", true, true),
        ] {
            let set = |e: &mut Engine| {
                assert!(!comp || e.set_dynamics(&COMP));
                assert!(!duck || e.set_sidechain(&DUCK));
            };
            let mut export = engine(sr);
            set(&mut export);
            let mut live = engine(sr);
            set(&mut live);
            render(&mut live, 400);
            let blocks = 200; // half a second: the first kick and more
            let difference = worst(&play(&mut export, blocks), &play(&mut live, blocks));
            if name == "neither" {
                bare = difference;
            }
            assert!(
                difference <= bare + 1e-3,
                "{name} at {sr} Hz: off by {difference}, and by {bare} with neither"
            );
        }
    }
}

/// The gain itself, which the audio can't show when nothing the kick ducks sounds with it:
/// block by block through the first kick. The kick's own first milliseconds are a little
/// louder on a new engine, as in 1.0, so its key and the ducking differ by up to 0.1 dB.
#[test]
fn the_first_kick_ducks_as_far_as_the_live_one() {
    for sr in [44_100.0f32, 48_000.0] {
        let mut export = engine(sr);
        let mut live = engine(sr);
        assert!(export.set_sidechain(&DUCK) && live.set_sidechain(&DUCK));
        render(&mut live, 400);
        live.take_sidechain_reduction();
        let mut deepest = 0.0f32;
        for e in [&mut export, &mut live] {
            e.reset_noise();
            e.play();
        }
        for block in 0..16 {
            render(&mut export, 1);
            render(&mut live, 1);
            let (a, b) = (
                export.take_sidechain_reduction(),
                live.take_sidechain_reduction(),
            );
            assert!(
                (a - b).abs() < 0.25,
                "{sr} Hz block {block}: {a} dB, {b} dB"
            );
            deepest = deepest.min(a);
        }
        assert!(deepest < -6.0, "the first kick hardly ducked: {deepest} dB");
    }
}

/// Once anything has been rendered, switching on still fades.
#[test]
fn a_running_engine_still_fades_in() {
    let mut plain = engine(48_000.0);
    let mut switched = engine(48_000.0);
    let a = play(&mut plain, 200);
    let b = play(&mut switched, 200);
    assert_eq!(worst(&a, &b), 0.0);
    // 12 dB of gain it would step by if it didn't fade.
    let hot = [1.0f32, 0.0, 1.0, 0.1, 20.0, 0.0, 12.0, 1.0];
    assert!(switched.set_dynamics(&hot));
    let (mut l, mut r) = ([0.0f32; 1], [0.0f32; 1]);
    let (mut pl, mut pr) = ([0.0f32; 1], [0.0f32; 1]);
    switched.process(&mut l, &mut r);
    plain.process(&mut pl, &mut pr);
    assert!(
        (l[0] - pl[0]).abs() <= pl[0].abs() * 0.02 + 1e-6,
        "the compressor stepped in: {} to {}",
        pl[0],
        l[0]
    );
}

/// On and off again before the first sample is off: the exact output of never setting it.
#[test]
fn on_then_off_before_the_first_sample_is_bypass() {
    let mut plain = engine(48_000.0);
    let mut toggled = engine(48_000.0);
    assert!(toggled.set_dynamics(&COMP) && toggled.set_sidechain(&DUCK));
    let off = |v: &[f32]| [&[0.0], &v[1..]].concat();
    assert!(toggled.set_dynamics(&off(&COMP)) && toggled.set_sidechain(&off(&DUCK)));
    let (a, b) = (play(&mut plain, 400), play(&mut toggled, 400));
    assert!(a.iter().zip(&b).all(|(a, b)| a.to_bits() == b.to_bits()));
    assert!(toggled.take_dynamics_reduction().is_nan());
    assert!(toggled.take_sidechain_reduction().is_nan());
}
