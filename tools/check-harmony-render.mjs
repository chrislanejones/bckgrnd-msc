/**
 * A harmony in the offline renders (Night 16), checked with the real engine (WASM).
 *
 * The chord editor adds no playback path: it rewrites the note lanes, and live Play,
 * the WAV export of the project and the arrangement export all read those lanes. This
 * holds that true where it can be heard: an unchanged harmony renders bit for bit
 * what the track did; a changed one renders differently, the same every time, in
 * both renderers; and Restore original renders the track's bytes again.
 *
 * Usage: node tools/check-harmony-render.mjs   (build the engine first)
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
let passed = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failures.push(name);
};

const bundled = await build({
  stdin: {
    contents: `
export * from './arrangement-renderer';
export { emptyArrangement } from './arrangement';
export { projectFromTrack, migrateProject } from './contract';
export { renderProject, DEFAULT_RENDER } from './project-renderer';
export { withHarmony, originalHarmony } from './harmony';
`,
    resolveDir: join(root, 'frontend/lib'),
    sourcefile: 'entry.ts',
    loader: 'ts',
  },
  bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent',
});
const R = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const wasmJs = join(root, 'public/wasm/bckgrnd_msc_engine.js');
if (!existsSync(wasmJs)) {
  console.log('FAIL  public/wasm is built — run pnpm run build:engine');
  process.exit(1);
}
const wasm = await import(pathToFileURL(wasmJs).href);
wasm.initSync({ module: readFileSync(join(root, 'public/wasm/bckgrnd_msc_engine_bg.wasm')) });
const library = JSON.parse(readFileSync(join(root, 'public/library/index.json'), 'utf8'));
const lookup = (id) => library.tracks.find((t) => t.id === id);

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const snap = (project) => ({ format: 'bckgrnd-msc/snapshot', version: 1, id: 'harmony', revision: 1, savedAt: '2026-12-08T00:00:00.000Z', renderer: 'project-renderer-1', source: { trackId: project.trackId, sha256: '' }, project });
const SETTINGS = { ...R.DEFAULT_RENDER, seconds: 40, startSeconds: 0 };
async function project(p, source) {
  const out = await R.renderProject(wasm.Engine, snap(p), source, SETTINGS);
  return out.bytes ?? out.wav ?? out;
}
async function arrangement(p, lib) {
  const initial = {
    track: p.trackId, bpm: p.params['transport.bpm'], swing: p.params['transport.swing'], scene: { slot: null, modified: false },
    mix: { params: { ...p.params }, stems: structuredClone(p.stems) }, fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0,
  };
  const a = R.emptyArrangement(p.trackId, p.params['transport.bpm'], { lengthBars: 16, initial, now: new Date('2026-12-08T00:00:00.000Z') });
  a.events = [{ id: 'e1', kind: 'scene', at: 64, slot: 'build', crash: false }];
  const res = await R.renderArrangement(wasm.Engine, { snapshot: snap(p), source: lib.track, fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles, arrangement: a }, { sampleRate: 48000, tail: false });
  const h = createHash('sha256');
  h.update(res.header);
  for (const c of res.chunks) h.update(c);
  return { hash: h.digest('hex').slice(0, 16), rms: res.rms, peak: res.peak };
}
const bytesOf = (x) => (x instanceof Uint8Array ? x : new Uint8Array(x.buffer ?? x));

for (const id of ['warehouse', 'kettle', 'boulevard']) {
  const lib = JSON.parse(readFileSync(join(root, `public/library/${id}.json`), 'utf8'));
  const source = lib.track;
  const fresh = R.projectFromTrack(lookup(id));
  const orig = R.originalHarmony(id);
  const plain = bytesOf(await project(fresh, source));
  const same = R.withHarmony(fresh, source, orig);
  check(`${id}: the track's own harmony is no change at all`, isDeepStrictEqual(same, fresh));
  check(`${id}: and renders the same bytes`, sha(bytesOf(await project(same, source))) === sha(plain));
  const next = { key: (orig.key + 3) % 12, scale: orig.scale === 'major' ? 'minor' : 'major', bars: 8, chords: [1, 5, 6, 4, 1, 5, 4, 5] };
  const moved = R.withHarmony(fresh, source, next);
  check(`${id}: a changed harmony is a valid current-version project`, isDeepStrictEqual(R.migrateProject(JSON.parse(JSON.stringify(moved)), lookup), moved));
  const a = bytesOf(await project(moved, source));
  const b = bytesOf(await project(moved, source));
  check(`${id}: project WAV: the changed harmony sounds different`, sha(a) !== sha(plain));
  check(`${id}: project WAV: the same every time`, sha(a) === sha(b), `${sha(a)} / ${sha(b)}`);
  const back = R.withHarmony(moved, source, null);
  check(`${id}: Restore original gives the fresh project back`, isDeepStrictEqual(back, fresh));
  check(`${id}: and its bytes`, sha(bytesOf(await project(back, source))) === sha(plain));
  const ar0 = await arrangement(fresh, lib);
  const ar1 = await arrangement(moved, lib);
  const ar2 = await arrangement(moved, lib);
  check(`${id}: arrangement WAV: the changed harmony sounds different`, ar0.hash !== ar1.hash);
  check(`${id}: arrangement WAV: the same every time`, ar1.hash === ar2.hash);
  check(`${id}: arrangement WAV: music, not silence, no clipping`, ar1.rms > 0.01 && ar1.peak <= 1, `rms ${ar1.rms.toFixed(4)}, peak ${ar1.peak.toFixed(3)}`);
}

console.log(`${failures.length ? 'FAILED' : 'ok'}: ${passed} harmony render checks passed${failures.length ? `, ${failures.length} failed` : ''}`);
process.exit(failures.length ? 1 : 0);
