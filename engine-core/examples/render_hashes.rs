//! Render hashes for the parity check (Night 13): every library track rendered for 20 s
//! at 48 kHz with no arrangement loaded, plain and with a scene, a fill and a Rise asked
//! for live, each render on its own thread (the engine's noise is one stream per thread,
//! PARKING_LOT.md, Night 11). Prints one `name hash` line per render.
//!
//! Uses only API every build since Night 8 has, so the same file runs against an older
//! checkout: `cargo run --release --example render_hashes > hashes.txt`, then diff.

use bckgrnd_msc_engine::{Engine, Track};
use std::hash::{DefaultHasher, Hasher};

fn library() -> Vec<(String, Track)> {
    let dir = format!("{}/../public/library", env!("CARGO_MANIFEST_DIR"));
    let mut names: Vec<String> = std::fs::read_dir(&dir)
        .expect("the library")
        .map(|e| e.expect("entry").path())
        .filter(|p| p.extension().is_some_and(|e| e == "json"))
        .map(|p| p.file_stem().unwrap().to_string_lossy().to_string())
        .filter(|n| n != "index")
        .collect();
    names.sort();
    names
        .into_iter()
        .map(|n| {
            let doc: serde_json::Value = serde_json::from_str(
                &std::fs::read_to_string(format!("{dir}/{n}.json")).expect("track"),
            )
            .expect("json");
            let t: Track = serde_json::from_value(doc["track"].clone()).expect("a track");
            (n, t)
        })
        .collect()
}

fn render(track: Track, performed: bool) -> u64 {
    let mut e = Engine::new(48_000.0);
    e.load_track(track);
    e.play();
    let (mut l, mut r) = ([0.0f32; 128], [0.0f32; 128]);
    let mut h = DefaultHasher::new();
    let mut scene = [0.0f32; 44];
    for block in 0..(48_000 * 20 / 128) {
        if performed && block == 200 {
            assert!(e.base_into(&mut scene));
            scene[0] *= 0.5;
            scene[32] = 0.6;
            e.queue_scene_with(1, 2, &scene, 1);
            e.queue_fill_at(2, 0, 4, 0);
        }
        if performed && block == 2_000 {
            let mut target = scene;
            target[32] = 1.0;
            e.queue_build_with(3, 2, &target, &[], 4, 0, 1);
        }
        e.process(&mut l, &mut r);
        for (a, b) in l.iter().zip(r.iter()) {
            h.write_u32(a.to_bits());
            h.write_u32(b.to_bits());
        }
    }
    h.finish()
}

fn main() {
    let mut jobs = Vec::new();
    for (name, track) in library() {
        for performed in [false, true] {
            let t = track.clone();
            let label = format!("{name}{}", if performed { "+performed" } else { "" });
            jobs.push((label, std::thread::spawn(move || render(t, performed))));
        }
    }
    for (label, job) in jobs {
        println!("{label} {:016x}", job.join().expect("render"));
    }
}
