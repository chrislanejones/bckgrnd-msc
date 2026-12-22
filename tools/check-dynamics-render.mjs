/**
 * Night 23 (1.1): the mix bus compressor, rendered offline on the built wasm engine.
 * docs/NIGHT23_SPEC.md, ADR-037.
 *
 * 1. Bypass is byte-identical. A fixed set of renders (every library track's fresh
 *    project, both release fixtures, a Warehouse arrangement at 44.1 and 48 kHz) must hash
 *    exactly as `tests/fixtures/dynamics/bypass-renders.json` records. That file was
 *    written by this script run in a worktree at rc.4 (`007b503c`, engine `9fa823f3…`),
 *    with rc.4's own renderer: a project without `dynamics` renders as 1.0 did.
 * 2. With dynamics (skipped when the tree under test has none, as rc.4 does):
 *    off-but-set is still byte-identical; each preset renders the same bytes twice, differs
 *    from bypass, stays finite and under full scale; the arrangement render carries it;
 *    the engine refuses a malformed setting; an engine without the stage is refused.
 *
 * Usage:
 *   node tools/check-dynamics-render.mjs                 # check against the recorded hashes
 *   node tools/check-dynamics-render.mjs --write <file>  # record (run in the baseline tree)
 * Build the engine first (pnpm run build:engine).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadRenderSet } from './render-set.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const writeTo = args.includes('--write') ? args[args.indexOf('--write') + 1] : null;
const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const { R, wasm, engineHash, index, warehouse, snapshotFor, arrangementInput, shaOf, arrangementSha, renderSet, CLIP } = await loadRenderSet(root);

const recordPath = join(root, 'tests/fixtures/dynamics/bypass-renders.json');

if (writeTo) {
  const renders = await renderSet();
  writeFileSync(writeTo, `${JSON.stringify({
    $comment: 'SHA-256 of WAV renders of projects without dynamics. Written by tools/check-dynamics-render.mjs --write in a worktree at the 1.0.0-rc.4 merge (007b503c), with that tree\'s own renderer and engine. 1.1 must reproduce every hash: a project without dynamics renders exactly as 1.0 did.',
    recordedWith: { appCommit: '007b503c45a6aef502872a520f2b14f620161a06', engine: engineHash },
    renders,
  }, null, 2)}\n`);
  console.log(`wrote ${Object.keys(renders).length} hashes to ${writeTo} (engine ${engineHash})`);
  process.exit(0);
}

// ---- 1. Bypass is byte-identical to rc.4 ------------------------------------------
const record = JSON.parse(readFileSync(recordPath, 'utf8'));
const bypass = await renderSet();
const names = Object.keys(record.renders);
const same = names.filter((k) => bypass[k] === record.renders[k]);
check(`bypass: all ${names.length} renders byte-identical to rc.4 (engine ${record.recordedWith.engine.slice(0, 8)}…, now ${engineHash.slice(0, 8)}…)`,
  same.length === names.length && Object.keys(bypass).length === names.length,
  same.length === names.length ? '' : `differ: ${names.filter((k) => bypass[k] !== record.renders[k]).join(', ')}`);

if (!R.DYNAMICS_DEFAULT) {
  console.log('(no dynamics in this tree: section 2 skipped)');
} else {
  // ---- 2. With dynamics -------------------------------------------------------------
  const customOff = { ...R.DYNAMICS_DEFAULT, enabled: false, thresholdDb: -40, ratio: 12, attackMs: 0.5, releaseMs: 900, kneeDb: 0, makeupDb: 9, mix: 0.4 };
  const offSet = await renderSet((p) => ({ ...p, dynamics: customOff }));
  check('off but set (custom values, enabled false): every render still byte-identical to rc.4',
    names.every((k) => offSet[k] === record.renders[k]));

  const engine = new wasm.Engine(48000);
  const bad = [
    new Float32Array([1, -20, 4]),
    new Float32Array([0.5, -20, 4, 10, 100, 6, 0, 1]),
    new Float32Array([1, -61, 4, 10, 100, 6, 0, 1]),
    new Float32Array([1, -20, 4, 10, 100, 6, 0, Number.NaN]),
    new Float32Array([1, -20, 4, 10, 100, 6, 13, 1]),
  ];
  check('engine: refuses a short, non-boolean, out-of-range or non-finite setting', bad.every((v) => engine.set_dynamics(v) === false));
  check('engine: accepts the default and every preset', engine.set_dynamics(R.dynamicsVector(R.DYNAMICS_DEFAULT))
    && R.DYNAMICS_PRESETS.every((p) => engine.set_dynamics(R.dynamicsVector(R.withPreset(p.id)))));
  check('engine: no reading while bypassed (NaN, not 0 dB)', (() => {
    const e = new wasm.Engine(48000);
    const l = new Float32Array(128), r = new Float32Array(128);
    e.process(l, r);
    const v = e.take_dynamics_reduction();
    e.free();
    return Number.isNaN(v);
  })());
  engine.free();

  const project = R.projectFromTrack(index.tracks.find((t) => t.id === 'warehouse'));
  const plain = await R.renderProject(wasm.Engine, snapshotFor(project), warehouse.track, CLIP);
  for (const preset of R.DYNAMICS_PRESETS) {
    const withComp = { ...project, dynamics: R.withPreset(preset.id) };
    const a = await R.renderProject(wasm.Engine, snapshotFor(withComp), warehouse.track, CLIP);
    const b = await R.renderProject(wasm.Engine, snapshotFor(withComp), warehouse.track, CLIP);
    check(`${preset.name}: deterministic (same bytes twice)`, shaOf(a.wav) === shaOf(b.wav));
    check(`${preset.name}: changes the render, finite and under full scale`, shaOf(a.wav) !== shaOf(plain.wav) && a.peak <= 1,
      `rms ${plain.rms.toFixed(4)} → ${a.rms.toFixed(4)} (${(20 * Math.log10(a.rms / plain.rms)).toFixed(2)} dB), peak ${plain.peak.toFixed(3)} → ${a.peak.toFixed(3)}`);
  }
  // The hottest the stage can make the bus (+12 dB makeup, nothing reduced, so about
  // four times the plain peak): the output limiter still holds its ceiling.
  const hotSetting = { ...project, dynamics: { enabled: true, thresholdDb: 0, ratio: 1, attackMs: 0.1, releaseMs: 20, kneeDb: 0, makeupDb: 12, mix: 1 } };
  const hot = await R.renderProject(wasm.Engine, snapshotFor(hotSetting), warehouse.track, CLIP);
  check('+12 dB makeup, nothing reduced: driven past full scale, the output limiter still holds -0.3 dBFS',
    hot.rms > plain.rms * 2 && hot.peak <= 10 ** (-0.3 / 20) + 1 / 32767, `peak ${hot.peak.toFixed(4)}, rms ${hot.rms.toFixed(4)}`);
  // The most reduction the stage can apply: finite, not silent, and far under the plain
  // peak. (The static curve is pinned with steady tones in engine-core/src/dynamics.rs;
  // with zero lookahead a transient's first samples pass before even a 0.1 ms attack has
  // closed, so a music render's peak sits above the steady-state curve, as designed.)
  const squash = { ...project, dynamics: { enabled: true, thresholdDb: -60, ratio: 20, attackMs: 0.1, releaseMs: 20, kneeDb: 0, makeupDb: 0, mix: 1 } };
  const flat = await R.renderProject(wasm.Engine, snapshotFor(squash), warehouse.track, CLIP);
  const plainDb = 20 * Math.log10(plain.peak), got = 20 * Math.log10(flat.peak);
  check('-60 dB at 20:1, fastest times: finite, not silent, at least 30 dB under the plain peak',
    flat.rms > 0 && got < plainDb - 30, `peak ${plainDb.toFixed(1)} → ${got.toFixed(1)} dBFS`);

  const glue = { ...R.projectFromTrack(warehouse.track), dynamics: R.withPreset('gentle-glue') };
  const a1 = await R.renderArrangement(wasm.Engine, arrangementInput(glue), { sampleRate: 48000, tail: true });
  const a2 = await R.renderArrangement(wasm.Engine, arrangementInput(glue), { sampleRate: 48000, tail: true });
  check('arrangement with Gentle Glue: deterministic and not the bypass render',
    arrangementSha(a1) === arrangementSha(a2) && arrangementSha(a1) !== record.renders['arrangement:warehouse@48000']);

  // An engine without the stage (a pre-1.1 vendored engine) is refused, not rendered without it.
  class OldEngine extends wasm.Engine {}
  Object.defineProperty(OldEngine.prototype, 'set_dynamics', { value: undefined });
  let refused = '';
  try { await R.renderProject(OldEngine, snapshotFor(glue), warehouse.track, CLIP); } catch (e) { refused = e.message; }
  check('an engine without the compressor is refused for a project that has one', /no mix bus compressor/.test(refused), refused);
}

console.log(failures.length ? `\n${failures.length} check(s) failed` : '\nAll dynamics render checks passed.');
process.exit(failures.length ? 1 : 0);
