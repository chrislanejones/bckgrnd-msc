//! The loudness meter (Night 25, ADR-039) against `contracts/loudness.json`.

use bckgrnd_msc_engine::loudness as l;
use serde_json::Value;

#[test]
fn the_meter_is_the_contracts() {
    let path = format!("{}/../contracts/loudness.json", env!("CARGO_MANIFEST_DIR"));
    let c: Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let reading: Vec<&str> = c["reading"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap())
        .collect();
    assert_eq!(reading.len(), l::READING_LEN);
    for (index, name) in [
        (l::MOMENTARY, "momentaryLufs"),
        (l::SHORT_TERM, "shortTermLufs"),
        (l::INTEGRATED, "integratedLufs"),
        (l::TRUE_PEAK, "truePeakDbtp"),
        (l::SECONDS, "seconds"),
    ] {
        assert_eq!(reading[index], name);
    }
    assert_eq!(c["silence"].as_f64().unwrap() as f32, l::SILENCE);
    assert_eq!(c["absoluteGateLufs"].as_f64().unwrap(), l::ABSOLUTE_GATE);
    assert_eq!(c["relativeGateLu"].as_f64().unwrap(), l::RELATIVE_GATE);
    let range = |i: usize, k: &str| c["parameters"][i][k].as_f64().unwrap();
    for t in c["targets"].as_array().unwrap() {
        for (i, key) in ["targetLufs", "truePeakDbtp"].into_iter().enumerate() {
            assert_eq!(c["parameters"][i]["id"], key);
            let v = t[key].as_f64().unwrap();
            assert!(v >= range(i, "min") && v <= range(i, "max"), "{t}");
        }
    }
}
