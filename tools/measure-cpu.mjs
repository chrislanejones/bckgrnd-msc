/**
 * Night 28: what the audio callback costs, by the same calls the worklet makes in each
 * 128-frame block: the deck, the second deck during a transition, and the loudness meter.
 *
 *   node tools/measure-cpu.mjs [--seconds 20] [--json <file>]
 *
 * Node's V8 runs the shipped wasm, so this compares settings with each other and shows
 * the room left on this machine. It says nothing about a phone. Budget: 128 frames at
 * 48 kHz is 2,667 µs.
 */
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadRenderSet } from './render-set.mjs';

process.on('uncaughtException', (e) => { console.error(`FAIL  ${e.message}`); process.exit(1); });
const argv = process.argv.slice(2);
const option = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : null);
const { R, wasm, index, libraryOf, snapshotFor, engineHash } = await loadRenderSet(resolve(import.meta.dirname, '..'));
const RATE = 48000, BUDGET = 128 / RATE * 1e6, blocks = Math.round(Number(option('--seconds') ?? 20) * RATE / 128);

/** An engine set up and playing by the renderer's own code, taken just before its first block. */
async function deck(id, extra) {
  const project = { ...R.projectFromTrack(index.tracks.find((t) => t.id === id)), ...extra };
  const caught = [];
  class Take extends wasm.Engine {
    process() { caught.push(this); throw new Error('taken'); }
    free() {}
  }
  await R.renderProject(Take, snapshotFor(project), libraryOf(id).track, { ...R.DEFAULT_RENDER, seconds: 1, sampleRate: RATE }).catch((e) => { if (e.message !== 'taken') throw e; });
  const [taken] = caught;
  return { process: (l, r) => wasm.Engine.prototype.process.call(taken, l, r), free: () => wasm.Engine.prototype.free.call(taken), engine: taken };
}

const comp = { dynamics: R.withPreset('punch') };
const side = { sidechain: R.withSidechainPreset('deep-pump') };
const cases = [
  ['one deck, all off', ['warehouse'], {}, false],
  ['one deck, meter', ['warehouse'], {}, true],
  ['one deck, compressor', ['warehouse'], comp, false],
  ['one deck, sidechain', ['warehouse'], side, false],
  ['one deck, all on', ['warehouse'], { ...comp, ...side }, true],
  ['two decks, all off', ['warehouse', 'acid'], {}, false],
  ['two decks, all on', ['warehouse', 'acid'], { ...comp, ...side }, true],
];
const rows = [];
for (const [name, ids, extra, metered] of cases) {
  const decks = [];
  for (const id of ids) decks.push(await deck(id, extra));
  const meter = metered ? decks[0].engine.loudness_meter() : null;
  const l = new Float32Array(128), r = new Float32Array(128), l2 = new Float32Array(128), r2 = new Float32Array(128);
  const took = new Float64Array(blocks);
  for (let i = -2000; i < blocks; i++) {
    const at = performance.now();
    decks[0].process(l, r);
    if (decks[1]) { decks[1].process(l2, r2); for (let k = 0; k < 128; k++) { l[k] += l2[k]; r[k] += r2[k]; } }
    meter?.process(l, r);
    if (i >= 0) took[i] = (performance.now() - at) * 1000;
  }
  meter?.free();
  decks.forEach((d) => d.free());
  took.sort();
  const mean = took.reduce((a, b) => a + b, 0) / blocks;
  const row = { name, meanUs: +mean.toFixed(1), medianUs: +took[blocks >> 1].toFixed(1), p99Us: +took[Math.floor(blocks * 0.99)].toFixed(1), maxUs: +took[blocks - 1].toFixed(1), medianPercent: +(100 * took[blocks >> 1] / BUDGET).toFixed(2) };
  rows.push(row);
  console.log(`${name.padEnd(22)} median ${String(row.medianUs).padStart(6)} µs (${row.medianPercent}% of real time)  mean ${row.meanUs} µs  p99 ${row.p99Us} µs  worst ${row.maxUs} µs`);
}
if (option('--json')) writeFileSync(option('--json'), JSON.stringify({ engineHash, budgetUs: BUDGET, blocks, rows }, null, 1));
