import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
// Release builds require wasm-opt. A failed optimization fails the build.
execFileSync('wasm-opt', ['--version'], { stdio: 'inherit' });
execFileSync('wasm-pack', ['build', '--target', 'web', '--release', '--out-dir', '../public/wasm'], {
  cwd: fileURLToPath(new URL('../engine-core/', import.meta.url)), stdio: 'inherit',
});

// Load the engine once before anything ships it. An old wasm-opt can emit a module that
// doesn't instantiate: binaryen 108 (Debian bookworm, Ubuntu 24.04) turns this
// wasm-bindgen's output into one that fails `WebAssembly.Table.grow()` (Night 17). The
// build would pass and every page would load with no sound.
const out = new URL('../public/wasm/', import.meta.url);
try {
  const glue = await import(new URL('bckgrnd_msc_engine.js', out).href);
  await glue.default({ module_or_path: readFileSync(new URL('bckgrnd_msc_engine_bg.wasm', out)) });
} catch (e) {
  console.error(`The built engine does not load: ${e.message}`);
  console.error('Check wasm-opt --version; binaryen 132 is known good, 108 is known bad.');
  process.exit(1);
}
console.log('Engine loads.');
