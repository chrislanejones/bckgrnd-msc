//! The kick sidechain (Night 24, ADR-038) against `contracts/sidechain.json`, and as the
//! engine plays it: project-global, kept across track loads, Stop and Panic; off is the
//! exact output of an engine never told about it, with the mix bus compressor on or off;
//! the same samples at any block size; bounded under every performance control.

use bckgrnd_msc_engine::kick_sidechain::{
    valid, DEFAULT, KEY, RANGES, TARGET, TARGETS, VECTOR_LEN,
};
use bckgrnd_msc_engine::{Engine, Stem, Track};
use serde_json::Value;

const PUNCH: [f32; 8] = [1.0, -20.0, 4.0, 25.0, 100.0, 6.0, 0.0, 1.0];
const DEEP: [f32; VECTOR_LEN] = [1.0, 1.0, 12.0, 2.0, 250.0, 1.0, -30.0, 4.0, 6.0, 20.0];

fn json(path: &str) -> Value {
    let path = format!("{}/../{path}", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(&path).expect(&path)).expect("valid JSON")
}

fn library(name: &str) -> Track {
    let doc = json(&format!("public/library/{name}.json"));
    serde_json::from_value(doc["track"].clone()).expect("a track")
}

/// A setting object as the engine vector: what every reader does with the contract.
fn vector_of(c: &Value, values: &Value, enabled: bool) -> Vec<f32> {
    let options = c["targets"].as_array().unwrap();
    c["vector"]
        .as_array()
        .unwrap()
        .iter()
        .map(|key| match key.as_str().unwrap() {
            "enabled" => enabled as u8 as f32,
            "target" => options
                .iter()
                .position(|o| o["id"] == values["target"])
                .expect("a listed target") as f32,
            key => values[key].as_f64().unwrap_or_else(|| panic!("{key}")) as f32,
        })
        .collect()
}

#[test]
fn the_contract_and_the_engine_agree() {
    let c = json("contracts/sidechain.json");
    let order: Vec<&str> = c["vector"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(order.len(), VECTOR_LEN);
    let params = c["parameters"].as_array().unwrap();
    assert_eq!(params.len(), VECTOR_LEN);
    for (i, p) in params.iter().enumerate() {
        assert_eq!(p["id"], order[i], "parameters are listed in vector order");
        if p["kind"] == "continuous" {
            let range = (
                p["min"].as_f64().unwrap() as f32,
                p["max"].as_f64().unwrap() as f32,
            );
            assert_eq!(range, RANGES[i], "{}", order[i]);
        }
        assert_eq!(p["default"], c["default"][order[i]], "{}", order[i]);
    }
    assert_eq!(vector_of(&c, &c["default"], false), DEFAULT);
    assert_eq!(c["key"]["stem"], KEY.as_str());
    let targets = c["targets"].as_array().unwrap();
    assert_eq!(targets.len(), TARGETS.len());
    for (option, stems) in targets.iter().zip(TARGETS) {
        let named: Vec<Stem> = option["stems"]
            .as_array()
            .unwrap()
            .iter()
            .map(|s| Stem::parse(s.as_str().unwrap()).unwrap())
            .collect();
        assert_eq!(named, stems, "{}", option["id"]);
    }
    let presets = c["presets"].as_array().unwrap();
    assert_eq!(presets.len(), 4);
    for p in presets {
        assert!(valid(&vector_of(&c, &p["values"], true)), "{}", p["id"]);
    }
}

fn render_at(e: &mut Engine, frames: usize, size: usize) -> Vec<u32> {
    let (mut l, mut r) = (vec![0.0f32; size], vec![0.0f32; size]);
    let mut out = Vec::with_capacity(frames * 2);
    let mut left = frames;
    while left > 0 {
        let n = size.min(left);
        e.process(&mut l[..n], &mut r[..n]);
        for i in 0..n {
            out.push(l[i].to_bits());
            out.push(r[i].to_bits());
        }
        left -= n;
    }
    out
}

fn playing(track: &str, sr: f32) -> Engine {
    let mut e = Engine::new(sr);
    e.reset_noise();
    e.load_track(library(track));
    e.play();
    e
}

/// Off, even with every value set, is an engine never told about it, bit for bit, and the
/// compressor's output does not change either.
#[test]
fn off_is_bit_identical_with_and_without_the_compressor() {
    let off = [0.0, 0.0, 24.0, 0.1, 20.0, 0.5, -60.0, 20.0, 0.0, 500.0];
    for comp in [false, true] {
        let run = |set: bool| {
            let mut e = playing("warehouse", 48_000.0);
            assert!(!comp || e.set_dynamics(&PUNCH));
            assert!(!set || e.set_sidechain(&off));
            render_at(&mut e, 150_000, 128)
        };
        assert!(run(false) == run(true), "compressor {comp}");
    }
}

#[test]
fn block_size_does_not_change_the_output() {
    for sr in [44_100.0f32, 48_000.0] {
        let run = |size: usize| {
            let mut e = playing("warehouse", sr);
            assert!(e.set_dynamics(&PUNCH) && e.set_sidechain(&DEEP));
            render_at(&mut e, 96_000, size)
        };
        let want = run(128);
        for size in [1usize, 64, 441, 1024] {
            assert!(want == run(size), "block size {size} at {sr}");
        }
    }
}

#[test]
fn the_setting_survives_track_loads_stop_and_panic() {
    let mut e = playing("warehouse", 48_000.0);
    assert!(e.set_sidechain(&DEEP));
    assert!(!e.set_sidechain(&[f32::NAN; VECTOR_LEN]), "refused");
    let ducks = |e: &mut Engine| {
        render_at(e, 48_000, 128);
        e.take_sidechain_reduction() < -10.0
    };
    assert!(ducks(&mut e));
    e.load_track(library("acid"));
    e.play();
    assert!(ducks(&mut e), "after a track load");
    e.panic();
    assert!(e.take_sidechain_reduction().is_nan() && e.take_sidechain_key().is_nan());
    e.play();
    assert!(ducks(&mut e), "after Panic and Play");
    e.stop();
    e.play();
    assert!(ducks(&mut e), "after Stop and Play");
}

/// Every hold, a loop, a brake, a backspin, a scratch and a deck-style output fade, at
/// the hardest setting, both rates: finite, under the limiter's ceiling, and the meter
/// never reads past the Amount.
#[test]
fn performance_controls_stay_bounded_with_the_sidechain_on() {
    let ceiling = 10f32.powf(-0.3 / 20.0) + 1e-4;
    for sr in [44_100.0f32, 48_000.0] {
        let mut e = playing("warehouse", sr);
        let hard = [1.0, 1.0, 24.0, 0.1, 20.0, 1.0, -60.0, 20.0, 0.0, 20.0];
        assert!(e.set_sidechain(&hard));
        type Act = fn(&mut Engine);
        let acts: [Act; 14] = [
            |e| assert!(e.gesture_begin(1, 1)),
            |e| assert!(e.gesture_begin(2, 2)),
            |e| assert!(e.gesture_begin(3, 3)),
            |e| e.release_gestures(),
            |e| e.set_loop(1),
            |e| {
                let mut v = DEEP;
                v[TARGET] = 0.0;
                assert!(e.set_sidechain(&v));
            },
            |e| e.set_loop(0),
            |e| e.scratch_start(),
            |e| e.scratch_rate(-2.0),
            |e| e.scratch_end(8),
            |e| e.set_output_gain(0.4),
            |e| e.backspin(),
            |e| e.brake(),
            |e| {
                e.panic();
                e.play();
            },
        ];
        for act in acts {
            act(&mut e);
            for x in render_at(&mut e, (sr * 0.7) as usize, 128) {
                let x = f32::from_bits(x);
                assert!(x.is_finite() && x.abs() <= ceiling, "{x}");
            }
            let r = e.take_sidechain_reduction();
            assert!((-24.001..=0.0).contains(&r), "{r}");
        }
    }
}
