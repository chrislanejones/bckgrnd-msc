/**
 * The fixed set of offline renders that the compressor's and the sidechain's byte checks
 * share (check-dynamics-render.mjs, check-sidechain-render.mjs), from any checkout's own
 * renderer and built engine: every library track's fresh project, both release fixtures,
 * and a Warehouse arrangement at 44.1 and 48 kHz.
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function loadRenderSet(root) {
  const has = (name) => (existsSync(join(root, `frontend/lib/${name}.ts`)) ? `export * from './${name}';` : '');
  const entry = `
  export { renderArrangement } from './arrangement-renderer';
  export { emptyArrangement } from './arrangement';
  export { projectFromTrack, migrateProject } from './contract';
  export { renderProject, DEFAULT_RENDER } from './project-renderer';
  ${has('dynamics')}
  ${has('sidechain')}
  ${has('loudness')}
  ${has('stem-renderer')}
  ${has('stem-writer')}
  ${has('file-name')}
  `;
  const bundled = await build({
    stdin: { contents: entry, resolveDir: join(root, 'frontend/lib'), sourcefile: 'entry.ts', loader: 'ts' },
    bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent',
  });
  const R = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

  const wasmJs = join(root, 'public/wasm/bckgrnd_msc_engine.js');
  if (!existsSync(wasmJs)) {
    throw new Error('public/wasm is not built: run pnpm run build:engine');
  }
  const wasm = await import(pathToFileURL(wasmJs).href);
  const wasmBytes = readFileSync(join(root, 'public/wasm/bckgrnd_msc_engine_bg.wasm'));
  wasm.initSync({ module: wasmBytes });
  const engineHash = createHash('sha256').update(wasmBytes).digest('hex');

  const index = JSON.parse(readFileSync(join(root, 'public/library/index.json'), 'utf8'));
  const lookup = (id) => index.tracks.find((t) => t.id === id);
  const libraryOf = (id) => JSON.parse(readFileSync(join(root, `public/library/${id}.json`), 'utf8'));
  const snapshotFor = (project, id = 'check') => ({
    format: 'bckgrnd-msc/snapshot', version: 1, id, revision: 1, savedAt: '2026-12-16T00:00:00.000Z',
    renderer: 'project-renderer-1', source: { trackId: project.trackId, sha256: '' }, project,
  });
  const shaOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const arrangementSha = (res) => {
    const h = createHash('sha256');
    h.update(res.header);
    for (const c of res.chunks) h.update(c);
    return h.digest('hex');
  };

  // ---- The fixed set ------------------------------------------------------------------
  const CLIP = { ...R.DEFAULT_RENDER, startSeconds: 4, seconds: 6, fadeOutSeconds: 0.02, sampleRate: 48000 };
  const NOW = new Date('2026-12-16T03:00:00.000Z');

  /** Warehouse, 8 bars of every kind of event, from a project. */
  function arrangementFor(project) {
    const initial = {
      track: 'warehouse', bpm: 126, swing: 0.22, scene: { slot: null, modified: false },
      mix: { params: { ...project.params }, stems: structuredClone(project.stems) },
      fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0,
    };
    const a = R.emptyArrangement('warehouse', 126, { lengthBars: 8, initial, now: NOW });
    a.events = [
      { id: 'e1', kind: 'scene', at: 4, slot: 'sparse', crash: true },
      { id: 'e2', kind: 'fill', at: 16, style: 'busy', length: 'bar' },
      { id: 'e3', kind: 'fill', at: 44, style: 'simple', length: 'beat', into: 'drop', crash: false },
      { id: 'e4', kind: 'rise', at: 64, slot: 'build', bars: 2, withFill: true, crash: false },
      { id: 'e5', kind: 'repeat', at: 100, division: 8, length: 8 },
    ];
    return a;
  }
  const warehouse = libraryOf('warehouse');
  const arrangementInput = (project) => ({
    snapshot: snapshotFor(project), source: warehouse.track, fillStyles: warehouse.fillStyles,
    beatFills: warehouse.beatFillStyles, arrangement: arrangementFor(project),
  });

  async function renderSet(withProject = (p) => p) {
    const out = {};
    for (const summary of index.tracks) {
      const project = withProject(R.projectFromTrack(summary));
      const res = await R.renderProject(wasm.Engine, snapshotFor(project), libraryOf(summary.id).track, CLIP);
      out[`track:${summary.id}`] = shaOf(res.wav);
    }
    for (const name of ['edited', 'silent']) {
      const raw = JSON.parse(readFileSync(join(root, `tests/fixtures/release/${name}.bckgrnd.json`), 'utf8'));
      const project = withProject(R.migrateProject(raw.project, lookup));
      const res = await R.renderProject(wasm.Engine, snapshotFor(project, raw.id), libraryOf(project.trackId).track,
        { ...R.DEFAULT_RENDER, seconds: 12, sampleRate: 44100, tailSeconds: 1 });
      out[`release:${name}`] = shaOf(res.wav);
    }
    const base = withProject(R.projectFromTrack(warehouse.track));
    for (const rate of [44100, 48000]) {
      const res = await R.renderArrangement(wasm.Engine, arrangementInput(base), { sampleRate: rate, tail: true });
      out[`arrangement:warehouse@${rate}`] = arrangementSha(res);
    }
    return out;
  }

  return { R, wasm, engineHash, index, libraryOf, warehouse, snapshotFor, arrangementInput, shaOf, arrangementSha, renderSet, CLIP };
}
