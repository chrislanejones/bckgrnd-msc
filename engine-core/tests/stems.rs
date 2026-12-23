//! Stem export (Night 27, ADR-041, `contracts/stems.json`): the stems of one render add up
//! to its mix, whatever the mix was doing, and asking for them doesn't change it.

use bckgrnd_msc_engine::{Engine, Stem, Track};
use std::path::Path;

const LANES: usize = 9;
const TRANSITIONS: usize = 8;
const BLOCK: usize = 128;

fn read(path: &str) -> serde_json::Value {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join(path);
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn track(id: &str) -> Track {
    let v = read(&format!("public/library/{id}.json"));
    serde_json::from_value(v["track"].clone()).unwrap()
}

struct Render {
    mix: Vec<[f32; 2]>,
    lanes: Vec<[[f32; 2]; LANES]>,
}

/// Render `blocks` blocks from Play, calling `script` before each.
fn render(
    t: &Track,
    rate: f32,
    blocks: usize,
    stems: bool,
    mut script: impl FnMut(&mut Engine, usize),
) -> Render {
    let mut e = Engine::new(rate);
    e.load_track(t.clone());
    e.set_bpm(t.bpm);
    if stems {
        assert!(e.set_stem_export(true));
    }
    e.reset_noise();
    e.play();
    let (mut l, mut r) = ([0.0f32; BLOCK], [0.0f32; BLOCK]);
    let mut rows = vec![0.0f32; BLOCK * LANES * 2];
    let mut out = Render {
        mix: Vec::new(),
        lanes: Vec::new(),
    };
    for b in 0..blocks {
        script(&mut e, b);
        e.process(&mut l, &mut r);
        out.mix.extend((0..BLOCK).map(|i| [l[i], r[i]]));
        let n = e.stems_into(&mut rows) as usize;
        assert_eq!(n, if stems { BLOCK } else { 0 });
        for f in rows[..n * LANES * 2].as_chunks::<{ LANES * 2 }>().0 {
            let mut row = [[0.0; 2]; LANES];
            for (i, v) in row.iter_mut().enumerate() {
                *v = [f[i * 2], f[i * 2 + 1]];
            }
            out.lanes.push(row);
        }
    }
    out
}

/// How the summed lanes differ from the mix.
struct Error {
    /// The furthest any sample is off.
    worst: f64,
    /// RMS of the difference above about 200 Hz.
    above: f64,
    /// The mix's peak.
    peak: f64,
}

fn error(r: &Render) -> Error {
    let mut e = Error {
        worst: 0.0,
        above: 0.0,
        peak: 0.0,
    };
    let mut low = [0.0f64; 2];
    for (mix, lanes) in r.mix.iter().zip(&r.lanes) {
        for ch in 0..2 {
            let sum: f64 = lanes.iter().map(|l| l[ch] as f64).sum();
            let off = sum - mix[ch] as f64;
            low[ch] += (off - low[ch]) * 0.03;
            e.above += (off - low[ch]).powi(2);
            e.worst = e.worst.max(off.abs());
            e.peak = e.peak.max(mix[ch].abs() as f64);
        }
    }
    e.above = (e.above / (r.mix.len() * 2) as f64).sqrt();
    e
}

/// What's left is rounding in the lowest filters (28 Hz and 180 Hz, in 32-bit floats), and
/// the mix rounds as the stems do. It sits under 200 Hz, about -70 dBFS at its peaks. A
/// stage modelled wrongly would be off everywhere, so above that the bound is far tighter:
/// -100 dBFS RMS.
fn assert_null(r: &Render, what: &str) {
    let e = error(r);
    println!(
        "{what}: worst {:.1e}, above 200 Hz {:.1e}, peak {:.3}",
        e.worst, e.above, e.peak
    );
    assert!(e.worst < 6e-4, "{what}: off by {:e}", e.worst);
    assert!(e.above < 1e-5, "{what}: {:e} RMS above 200 Hz", e.above);
}

fn loudest(r: &Render, lane: usize) -> f32 {
    r.lanes
        .iter()
        .flat_map(|l| l[lane])
        .fold(0.0, |a, v| a.max(v.abs()))
}

/// Every fourth library track from `from`, at both rates: four tests, so they run side by side.
fn library_tracks_null(from: usize) {
    let index = read("public/library/index.json");
    let tracks = index["tracks"].as_array().unwrap();
    assert!(tracks.len() >= 20);
    for t in tracks.iter().skip(from).step_by(4) {
        let id = t["id"].as_str().unwrap();
        for rate in [44_100.0, 48_000.0] {
            let r = render(&track(id), rate, 3000, true, |_, _| {});
            assert!(error(&r).peak > 0.05, "{id}: silent");
            assert_null(&r, &format!("{id} at {rate}"));
        }
    }
}

#[test]
fn library_tracks_null_against_their_stems_1() {
    library_tracks_null(0);
}

#[test]
fn library_tracks_null_against_their_stems_2() {
    library_tracks_null(1);
}

#[test]
fn library_tracks_null_against_their_stems_3() {
    library_tracks_null(2);
}

#[test]
fn library_tracks_null_against_their_stems_4() {
    library_tracks_null(3);
}

/// Everything that acts on the whole mix, moving: both compressors driven hard, the filter
/// and tone swept, width and balance, echo throw, echo time and room changed, Beat Repeat at
/// two divisions, a solo and its flush, every stem cut and back, faders and sends.
fn everything(e: &mut Engine, b: usize) {
    match b {
        0 => {
            assert!(e.set_dynamics(&[1.0, -30.0, 8.0, 2.0, 80.0, 6.0, 6.0, 0.9]));
            assert!(e.set_sidechain(&[1.0, 1.0, 12.0, 2.0, 250.0, 1.0, -30.0, 4.0, 6.0, 20.0]));
            e.set_reverb_mix(0.4);
            e.set_master(1.0);
        }
        200 => e.set_filter(0.35),
        300 => {
            e.set_filter_q(5.0);
            e.set_bands(9.0, -6.0, 8.0);
        }
        400 => {
            e.set_width(1.5);
            e.set_stereo_balance(0.3);
        }
        500 => assert!(e.gesture_begin(1, 1)),
        700 => assert!(e.gesture_end(1)),
        750 => {
            e.set_echo_time(0.5);
            e.set_echo_feedback(0.8);
            e.set_reverb_decay(2.0);
        }
        800 => assert!(e.gesture_begin(2, 3)),
        1000 => assert!(e.set_repeat_division(16)),
        1150 => assert!(e.gesture_end(2)),
        1200 => assert!(e.gesture_begin(3, 2)),
        1400 => assert!(e.gesture_end(3)),
        1500 => e.set_solo(Stem::ALL[3], true),
        1700 => e.set_solo(Stem::ALL[3], false),
        1800 => (0..8).for_each(|i| e.set_muted(Stem::ALL[i], true)),
        1900 => (0..8).for_each(|i| e.set_muted(Stem::ALL[i], false)),
        2000 => {
            e.set_volume(Stem::ALL[4], 1.0);
            e.set_send(Stem::ALL[4], 1.0);
            e.set_filter(1.0);
        }
        2400 => e.end_score(),
        _ => {}
    }
}

#[test]
fn the_stems_still_add_up_while_everything_moves() {
    for id in ["warehouse", "acid", "tape"] {
        let r = render(&track(id), 48_000.0, 2800, true, everything);
        let peak = error(&r).peak;
        assert!(peak > 0.25, "{id}: the chain was not driven, peak {peak}");
        assert_null(&r, id);
    }
}

#[test]
fn asking_for_stems_does_not_change_the_mix() {
    let t = track("warehouse");
    let with = render(&t, 48_000.0, 2800, true, everything);
    let without = render(&t, 48_000.0, 2800, false, everything);
    assert!(without.lanes.is_empty());
    for (i, (a, b)) in with.mix.iter().zip(&without.mix).enumerate() {
        assert_eq!(a.map(f32::to_bits), b.map(f32::to_bits), "frame {i}");
    }
}

#[test]
fn a_stem_holds_only_its_own_sound() {
    let t = track("warehouse");
    let cut = render(&t, 48_000.0, 1500, true, |e, b| {
        if b == 0 {
            (1..8).for_each(|i| e.set_muted(Stem::ALL[i], true));
        }
    });
    for lane in 1..8 {
        assert_eq!(loudest(&cut, lane), 0.0, "a cut stem's lane is not silent");
    }
    assert!(loudest(&cut, 0) > 0.1);
    assert_null(&cut, "kick alone");
}

#[test]
fn a_transition_sound_has_its_own_lane() {
    let t = track("warehouse");
    let r = render(&t, 48_000.0, 12_000, true, |_, _| {});
    assert!(loudest(&r, TRANSITIONS) > 0.01, "no transition sound found");
    assert_null(&r, "with transitions");
}

#[test]
fn it_is_refused_while_playing_and_can_be_switched_off() {
    let mut e = Engine::new(48_000.0);
    e.load_track(track("warehouse"));
    e.play();
    assert!(!e.set_stem_export(true));
    let mut rows = [1.0f32; 18];
    assert_eq!(e.stems_into(&mut rows), 0);
    assert_eq!(rows, [1.0; 18], "nothing is written while it is off");
    e.stop();
    assert!(e.set_stem_export(true));
    e.play();
    let (mut l, mut r) = ([0.0f32; 64], [0.0f32; 64]);
    e.process(&mut l, &mut r);
    assert_eq!(
        e.stems_into(&mut rows),
        1,
        "no more than the caller has room for"
    );
    assert!(e.set_stem_export(false));
    assert_eq!(e.stems_into(&mut rows), 0);
}

#[test]
fn the_contract_lists_the_lanes_in_order() {
    let c = read("contracts/stems.json");
    let ids: Vec<&str> = c["lanes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| l["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        ids,
        [
            "kick",
            "clap",
            "hats",
            "bass",
            "stab",
            "lead",
            "pad",
            "arp",
            "transitions"
        ]
    );
    assert_eq!(ids.len(), LANES);
}
