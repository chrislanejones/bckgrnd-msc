/**
 * Night 28: numbers and files for listening to the compressor and the sidechain fairly.
 * It measures; it doesn't judge, and it isn't listening.
 *
 *   node tools/measure-dynamics.mjs [--out <dir for WAVs>] [--json <file>]
 *
 * 1. Every library track with each compressor preset and each sidechain preset: loudness
 *    and true peak against the same track with neither.
 * 2. Every sidechain preset: how far the gain comes back between kicks.
 * 3. --out: A/B WAVs of three tracks, all at the quietest one's loudness, so nothing wins
 *    by being louder. Listen to these.
 * 4. A fast resonant filter sweep: high-frequency energy at each sixteenth's step, against
 *    the same music with the filter held.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { loadRenderSet } from './render-set.mjs';

// The renderers are a data: URL: a stack trace would be the whole of it.
process.on('uncaughtException', (e) => { console.error(`FAIL  ${e.message}`); process.exit(1); });
const argv = process.argv.slice(2);
const option = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const { R, wasm, index, libraryOf, snapshotFor, engineHash } = await loadRenderSet(resolve(import.meta.dirname, '..'));
const out = option('--out') && resolve(option('--out'));
const AB = ['warehouse', 'acid', 'kettle'];
const settings = { ...R.DEFAULT_RENDER, startSeconds: 0, seconds: 12, sampleRate: 48000 };
const variants = [
  ['off', {}],
  ...R.DYNAMICS_PRESETS.map((p) => [p.id, { dynamics: R.withPreset(p.id) }]),
  ...R.SIDECHAIN_PRESETS.map((p) => [p.id, { sidechain: R.withSidechainPreset(p.id) }]),
];

/** The render, with the sidechain's deepest reduction in every 128-frame block kept. */
async function render(id, extra, more = {}) {
  const gain = [];
  class Tap extends wasm.Engine { process(l, r) { super.process(l, r); gain.push(this.take_sidechain_reduction()); } }
  const project = { ...R.projectFromTrack(index.tracks.find((t) => t.id === id)), ...extra };
  const r = await R.renderProject(Tap, snapshotFor(project), libraryOf(id).track, { ...settings, ...more });
  return { ...r, gain };
}
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const round = (v, n = 2) => (v === null || v === undefined || !Number.isFinite(v) ? null : Number(v.toFixed(n)));

/** The highest the gain gets back to before each kick pulls it down again, in dB. */
function recovery(gain) {
  const g = gain.filter(Number.isFinite);
  // A turn counts once the gain has moved 1 dB back from it, so a wobble or a step on the
  // way down isn't a top.
  const tops = [];
  let top = -99, low = 0, deepest = 0, falling = false;
  for (const v of g) {
    if (v < deepest) deepest = v;
    if (falling) {
      if (v < low) low = v;
      else if (v > low + 1) { falling = false; top = v; }
    } else if (v > top) top = v;
    else if (v < top - 1) { tops.push(top); falling = true; low = v; }
  }
  tops.shift(); // before the first kick
  return tops.length < 3 ? null : { deepest: round(deepest), median: round(pct(tops, 0.5)), worst: round(Math.min(...tops)), kicks: tops.length };
}

if (option('--shard') !== null) {
  const [n, of] = option('--shard').split('/').map(Number);
  const rows = [];
  for (const [i, t] of index.tracks.entries()) {
    if (i % of !== n) continue;
    const set = {};
    for (const [name, extra] of variants) {
      const r = await render(t.id, extra);
      set[name] = { lufs: round(r.loudness.integratedLufs), dbtp: round(r.loudness.truePeakDbtp), recovery: extra.sidechain ? recovery(r.gain) : undefined };
    }
    rows.push({ track: t.id, set });
    if (out && AB.includes(t.id)) {
      // One gain each, down to the quietest: no ceiling is met, so the match is exact.
      const target = Math.min(...Object.values(set).map((v) => v.lufs)) - 0.5;
      for (const [name, extra] of variants) {
        const r = await render(t.id, extra, { normalize: { targetLufs: target, truePeakDbtp: -1 } });
        if (!r.loudness.normalize.reached) throw new Error(`${t.id} ${name} was not matched: ${r.loudness.normalize.note}`);
        writeFileSync(join(out, `${t.id}-${variants.findIndex(([v]) => v === name)}-${name}.wav`), r.wav);
      }
    }
  }
  writeFileSync(option('--json'), JSON.stringify(rows));
  process.exit(0);
}

if (out) mkdirSync(out, { recursive: true });
const SHARDS = 3;
const parts = await Promise.all(Array.from({ length: SHARDS }, (_, n) => new Promise((done, fail) => {
  const file = join(tmpdir(), `bckgrnd-measure-${process.pid}-${n}.json`);
  spawn(process.execPath, [process.argv[1], '--shard', `${n}/${SHARDS}`, '--json', file, ...(out ? ['--out', out] : [])], { stdio: 'inherit' })
    .on('exit', (code) => (code ? fail(new Error(`shard ${n} failed`)) : done(JSON.parse(readFileSync(file, 'utf8')))));
})));
const rows = parts.flat();
const summary = {};
for (const [name] of variants.slice(1)) {
  const d = rows.map((r) => r.set[name].lufs - r.set.off.lufs);
  const rec = rows.map((r) => r.set[name].recovery).filter(Boolean);
  summary[name] = {
    louderBy: { median: round(pct(d, 0.5)), min: round(Math.min(...d)), max: round(Math.max(...d)) },
    hottestDbtp: round(Math.max(...rows.map((r) => r.set[name].dbtp))),
    ...(rec.length ? { betweenKicks: { tracks: rec.length, median: round(pct(rec.map((r) => r.median), 0.5)), lowestTrack: rows.filter((r) => r.set[name].recovery).sort((a, b) => a.set[name].recovery.median - b.set[name].recovery.median).slice(0, 3).map((r) => `${r.track} ${r.set[name].recovery.median}`), worst: round(Math.min(...rec.map((r) => r.worst))) } } : {}),
  };
}

// ---- A fast resonant sweep ----------------------------------------------------------------
/** Energy over ~10 kHz per 5 ms, in dBFS: with the filter nearly shut only a click has any. */
function highs(pcm, rate) {
  const x = new Int16Array(pcm.buffer, pcm.byteOffset, pcm.byteLength >> 1);
  const w = Math.round(rate / 200), k = Math.exp((-2 * Math.PI * 10000) / rate), res = [];
  let y1 = 0, y2 = 0, x1 = 0, z1 = 0, sum = 0;
  for (let i = 0, n = 0; i < x.length; i += 2, n++) {
    const v = x[i] / 32768;
    y1 = k * (y1 + v - x1); x1 = v; y2 = k * (y2 + y1 - z1); z1 = y1; // two one-pole highpasses
    sum += y2 * y2;
    if ((n + 1) % w === 0) { res.push(10 * Math.log10(sum / w + 1e-12)); sum = 0; }
  }
  return res;
}
async function sweepRender(track, from, to, sweeps, sampleRate) {
  const lib = libraryOf(track), project = R.projectFromTrack(lib.track);
  for (const [id, s] of Object.entries(project.stems)) s.muted = id !== 'pad' && id !== 'bass';
  project.params['fx.filterQ'] = 6; // the most there is
  project.params['fx.reverbMix'] = 0; project.params['fx.filter'] = from;
  const mix = { params: { ...project.params }, stems: structuredClone(project.stems) };
  const a = R.emptyArrangement(track, 126, { lengthBars: 4, initial: { track, bpm: 126, swing: 0, scene: { slot: null, modified: false }, mix, fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0 }, now: new Date(0) });
  a.version = sweeps.length ? 2 : 1;
  a.events = sweeps.map(([at, length, f, t], i) => ({ id: `s${i}`, kind: 'sweep', at, target: 'fx.filter', length, from: f, to: t }));
  const r = await R.renderArrangement(wasm.Engine, { snapshot: snapshotFor(project), source: lib.track, fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles, arrangement: a }, { sampleRate, tail: false });
  return highs(Buffer.concat(r.chunks), sampleRate);
}
const zipper = {};
for (const rate of [44100, 48000]) {
  const S = 200 * (60 / 126 / 4); // 5 ms windows a step
  // Down over half a beat, up over half a beat, for four bars: a sixteenth moves it by half.
  const wild = Array.from({ length: 16 }, (_, i) => (i % 2 ? [i * 4, 2, 0.05, 0.45] : [i * 4, 2, 0.45, 0.05]));
  const moving = await sweepRender('warehouse', 0.45, 0, wild, rate);
  const open = await sweepRender('warehouse', 0.45, 0, [], rate); // the most highs the filter lets by
  // The 35 ms from each step at which the sweep moves, against everything the held-open filter passes.
  const near = [], away = [];
  moving.forEach((v, i) => { const step = Math.floor(i / S); ((step % 4 < 3 && i - step * S < 7) ? near : away).push(v); });
  zipper[rate] = { heldOpen: { p99: round(pct(open, 0.99), 1), max: round(Math.max(...open), 1) }, atSteps: { p99: round(pct(near, 0.99), 1), max: round(Math.max(...near), 1) }, between: { p99: round(pct(away, 0.99), 1), max: round(Math.max(...away), 1) } };
}
const report = { engine: engineHash, seconds: settings.seconds, summary, zipperDbfsOver10kHz: zipper, tracks: rows };
if (option('--json')) writeFileSync(option('--json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ engine: engineHash, summary, zipperDbfsOver10kHz: zipper }, null, 1));
