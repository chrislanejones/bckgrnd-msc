import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const engine = fileURLToPath(new URL('../engine-core/', import.meta.url));

// The toolchain the engine is built with (Night 18). The same source built with another
// wasm-opt, wasm-pack or rustc gives different wasm bytes, and an old wasm-opt gives an
// engine that doesn't load (Night 17). Rust is pinned in engine-core/rust-toolchain.toml;
// the other two here and in the Dockerfile. Change all three places together.
const PINS = {
  'wasm-opt': { want: '132', read: (v) => v.match(/version (\d+)/)?.[1] },
  'wasm-pack': { want: '0.15.0', read: (v) => v.match(/wasm-pack (\S+)/)?.[1] },
};
const rustPin = readFileSync(join(engine, 'rust-toolchain.toml'), 'utf8').match(/channel = "([^"]+)"/)?.[1];
const found = {};
for (const [tool, { read }] of Object.entries(PINS)) {
  try { found[tool] = read(execFileSync(tool, ['--version'], { encoding: 'utf8' })) ?? 'unknown'; }
  catch { console.error(`${tool} is not installed. Release builds need it (see README, "Build environment").`); process.exit(1); }
}
// Through rustup this is the toolchain rust-toolchain.toml selects (installed on first use).
found.rustc = execFileSync('rustc', ['--version'], { cwd: engine, encoding: 'utf8' }).match(/rustc (\S+)/)?.[1] ?? 'unknown';
const wanted = { 'wasm-opt': PINS['wasm-opt'].want, 'wasm-pack': PINS['wasm-pack'].want, rustc: rustPin };
const off = Object.keys(wanted).filter((k) => found[k] !== wanted[k]);
console.log(`Engine toolchain: ${Object.keys(wanted).map((k) => `${k} ${found[k]}`).join(', ')}`);
if (off.length) {
  const what = off.map((k) => `${k} ${found[k]} (pinned ${wanted[k]})`).join(', ');
  if (process.env.BCKGRND_UNPINNED_TOOLCHAIN !== '1') {
    console.error(`Not the pinned engine toolchain: ${what}.`);
    console.error('Install the pinned versions: binaryen@132.0.0 from npm, `cargo install wasm-pack --version 0.15.0 --locked`;');
    console.error('rustup installs Rust from engine-core/rust-toolchain.toml. To build anyway (not for release), set');
    console.error('BCKGRND_UNPINNED_TOOLCHAIN=1: the engine still has to load, but its bytes won\'t match a release.');
    process.exit(1);
  }
  console.warn(`Building with an unpinned toolchain (${what}): not release evidence.`);
}

// Dependencies' panic messages carry their source path, which starts with Cargo's home:
// /usr/local/cargo in the hosting image, ~/.cargo (under each user's home) on a laptop.
// Mapped to one fixed prefix, the same pinned toolchain gives the same bytes everywhere.
// (The engine's own paths are already relative; std's are /rustc/<commit>/.)
const cargoHome = process.env.CARGO_HOME ?? join(homedir(), '.cargo');
const flags = [process.env.CARGO_ENCODED_RUSTFLAGS ?? '', `--remap-path-prefix=${cargoHome}=/cargo`].filter(Boolean).join('\x1f');
execFileSync('wasm-pack', ['build', '--target', 'web', '--release', '--out-dir', '../public/wasm'], {
  cwd: engine, stdio: 'inherit', env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags },
});

// Load the engine once before anything ships it. An old wasm-opt can emit a module that
// doesn't instantiate: binaryen 108 (Debian bookworm, Ubuntu 24.04) turns this
// wasm-bindgen's output into one that fails `WebAssembly.Table.grow()` (Night 17). The
// build would pass and every page would load with no sound.
const out = new URL('../public/wasm/', import.meta.url);
const wasm = readFileSync(new URL('bckgrnd_msc_engine_bg.wasm', out));
try {
  const glue = await import(new URL('bckgrnd_msc_engine.js', out).href);
  await glue.default({ module_or_path: wasm });
} catch (e) {
  console.error(`The built engine does not load: ${e.message}`);
  console.error('Check wasm-opt --version; binaryen 132 is known good, 108 is known bad.');
  process.exit(1);
}
console.log(`Engine loads. sha256 ${createHash('sha256').update(wasm).digest('hex')}`);
