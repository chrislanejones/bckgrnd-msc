//! The mix bus compressor (Night 23, ADR-037) against `contracts/dynamics.json`, and
//! as the engine plays it: project-global, kept across track loads, scenes, Stop and
//! Panic; bypassed is the exact output of an engine that was never told about it; the
//! same samples at any block size.

use bckgrnd_msc_engine::bus_dynamics::{
    valid, ATTACK_MS, DEFAULT, ENABLED, KNEE_DB, MAKEUP_DB, MIX, RANGES, RATIO, RELEASE_MS,
    THRESHOLD_DB, VECTOR_LEN,
};
use bckgrnd_msc_engine::{Engine, Track};
use serde_json::Value;

fn contract() -> Value {
    let raw = std::fs::read_to_string(format!(
        "{}/../contracts/dynamics.json",
        env!("CARGO_MANIFEST_DIR")
    ))
    .expect("contracts/dynamics.json");
    serde_json::from_str(&raw).expect("valid JSON")
}

fn library(name: &str) -> Track {
    let path = format!(
        "{}/../public/library/{name}.json",
        env!("CARGO_MANIFEST_DIR")
    );
    let doc: Value =
        serde_json::from_str(&std::fs::read_to_string(&path).expect("the track")).expect("json");
    serde_json::from_value(doc["track"].clone()).expect("a track")
}

const INDEX: [(&str, usize); VECTOR_LEN] = [
    ("enabled", ENABLED),
    ("thresholdDb", THRESHOLD_DB),
    ("ratio", RATIO),
    ("attackMs", ATTACK_MS),
    ("releaseMs", RELEASE_MS),
    ("kneeDb", KNEE_DB),
    ("makeupDb", MAKEUP_DB),
    ("mix", MIX),
];

fn vector_of(values: &Value, enabled: bool) -> [f32; VECTOR_LEN] {
    let mut v = [0.0f32; VECTOR_LEN];
    for (key, i) in INDEX {
        v[i] = if key == "enabled" {
            if enabled {
                1.0
            } else {
                0.0
            }
        } else {
            values[key].as_f64().unwrap_or_else(|| panic!("{key}")) as f32
        };
    }
    v
}

#[test]
fn the_vector_ranges_defaults_and_presets_match_the_contract() {
    let c = contract();
    let order: Vec<&str> = c["vector"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(
        order,
        INDEX.iter().map(|(k, _)| *k).collect::<Vec<_>>(),
        "vector order"
    );
    for (key, i) in INDEX {
        assert_eq!(order[i], key);
    }
    for p in c["parameters"].as_array().unwrap() {
        let id = p["id"].as_str().unwrap();
        let i = INDEX.iter().find(|(k, _)| *k == id).unwrap().1;
        if id == "enabled" {
            assert_eq!(p["default"], false);
            assert_eq!(RANGES[i], (0.0, 1.0));
            continue;
        }
        let (lo, hi) = RANGES[i];
        assert_eq!(p["min"].as_f64().unwrap() as f32, lo, "{id} min");
        assert_eq!(p["max"].as_f64().unwrap() as f32, hi, "{id} max");
        assert_eq!(
            p["default"].as_f64().unwrap() as f32,
            DEFAULT[i],
            "{id} default"
        );
    }
    assert_eq!(
        vector_of(&c["default"], false),
        DEFAULT,
        "the default object"
    );
    for preset in c["presets"].as_array().unwrap() {
        let v = vector_of(&preset["values"], true);
        assert!(valid(&v), "preset {} is out of range", preset["id"]);
        assert_eq!(v[MAKEUP_DB], 0.0, "presets add no makeup");
    }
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

fn playing(track: &str) -> Engine {
    let mut e = Engine::new(48_000.0);
    // The noise stream is per thread: start it where a fresh worker does, so two
    // engines on one test thread render the same percussion.
    e.reset_noise();
    e.load_track(library(track));
    e.play();
    e
}

/// Off (even with every value set) is the output of an engine never told about it.
#[test]
fn off_is_bit_identical_to_never_set() {
    let mut plain = playing("warehouse");
    let want = render(&mut plain, 1500);
    let mut off = playing("warehouse");
    assert!(off.set_dynamics(&[0.0, -50.0, 15.0, 0.2, 900.0, 0.0, 9.0, 0.3]));
    let got = render(&mut off, 1500);
    assert!(want
        .iter()
        .zip(&got)
        .all(|(a, b)| a.to_bits() == b.to_bits()));
}

/// The setting is the project's: a track load, a scene, Stop and Panic keep it.
#[test]
fn the_setting_survives_track_loads_stop_and_panic() {
    let v = [1.0f32, -20.0, 4.0, 25.0, 100.0, 6.0, 0.0, 1.0];
    let mut e = playing("warehouse");
    assert!(e.set_dynamics(&v));
    render(&mut e, 200);
    e.load_track(library("acid"));
    e.play();
    render(&mut e, 200);
    let r = e.take_dynamics_reduction();
    assert!(r < 0.0, "not compressing after a track load: {r}");
    e.panic();
    let r = e.take_dynamics_reduction();
    assert!(r.is_nan() || r == 0.0, "Panic left a reading: {r}");
    e.play();
    render(&mut e, 400);
    assert!(
        e.take_dynamics_reduction() < 0.0,
        "not compressing after Panic and Play"
    );
    e.stop();
    e.play();
    render(&mut e, 400);
    assert!(
        e.take_dynamics_reduction() < 0.0,
        "not compressing after Stop and Play"
    );
}

/// The worklet renders 128 frames at a time; a host may use other sizes. Same samples.
#[test]
fn block_size_does_not_change_the_output() {
    let v = [1.0f32, -24.0, 4.0, 8.0, 120.0, 6.0, 0.0, 0.35];
    let mut reference = playing("warehouse");
    reference.set_dynamics(&v);
    let want = render(&mut reference, 750);
    for size in [64usize, 441, 1024] {
        let mut e = playing("warehouse");
        e.set_dynamics(&v);
        let total = 750 * 128;
        let (mut l, mut r) = (vec![0.0f32; size], vec![0.0f32; size]);
        let (mut gl, mut gr) = (Vec::with_capacity(total), Vec::with_capacity(total));
        while gl.len() < total {
            let n = size.min(total - gl.len());
            e.process(&mut l[..n], &mut r[..n]);
            gl.extend_from_slice(&l[..n]);
            gr.extend_from_slice(&r[..n]);
        }
        let mut got = Vec::with_capacity(total * 2);
        for (cl, cr) in gl.chunks(128).zip(gr.chunks(128)) {
            got.extend_from_slice(cl);
            got.extend_from_slice(cr);
        }
        assert!(
            want.iter()
                .zip(&got)
                .all(|(a, b)| a.to_bits() == b.to_bits()),
            "block size {size}"
        );
    }
}

#[test]
fn a_refused_setting_leaves_the_running_one() {
    let v = [1.0f32, -20.0, 4.0, 25.0, 100.0, 6.0, 0.0, 1.0];
    let mut e = playing("warehouse");
    assert!(e.set_dynamics(&v));
    assert!(!e.set_dynamics(&[1.0, -20.0, 4.0, 25.0, 100.0, 6.0, 0.0, 1.5]));
    assert!(!e.set_dynamics(&[f32::INFINITY; VECTOR_LEN]));
    render(&mut e, 300);
    assert!(
        e.take_dynamics_reduction() < 0.0,
        "the refused setting turned it off"
    );
}
