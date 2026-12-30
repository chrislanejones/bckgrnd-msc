/**
 * Night 25 (1.1): the loudness meter and export normalization, on the built wasm engine.
 *
 * 1. The meter agrees with ffmpeg's `ebur128` on real renders at both rates: integrated
 *    within 0.1 LU, true peak within 0.3 dB. (Needs ffmpeg; without it that part FAILS
 *    rather than passing unrun, unless --no-ffmpeg says so.)
 * 2. Normalizing is one constant gain: every sample is the as-mixed one times it, to the
 *    16-bit step. It reaches the target or stops at the ceiling and says so. Same length,
 *    same bytes twice, project and arrangement.
 * 3. As mixed, an engine with and without the meter write the same bytes. (Bytes against
 *    earlier releases: check-dynamics-render.mjs and check-sidechain-render.mjs.)
 *
 * Its parts render independently, so they run as three processes.
 *
 *   node tools/check-loudness.mjs [--no-ffmpeg]
 */

import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadRenderSet } from './render-set.mjs';

const PARTS = ['44100', '48000', 'normalize'];
const part = process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1] : null;
if (!part) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((done) => {
    spawn(process.execPath, [...process.argv.slice(1), '--part', p], { stdio: 'inherit' }).on('exit', done);
  })));
  const ok = codes.every((c) => c === 0);
  console.log(ok ? '\nAll loudness checks passed.' : '\nLoudness checks failed.');
  process.exit(ok ? 0 : 1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { R, wasm, index, libraryOf, warehouse, snapshotFor, arrangementInput, shaOf, arrangementSha, CLIP } = await loadRenderSet(root);

const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};
const run = promisify(execFile);
const pcm = (wav) => new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.byteLength));
const fileOf = (r) => Buffer.concat([r.header, ...r.chunks]);
const folder = mkdtempSync(join(tmpdir(), 'bckgrnd-loudness-'));
let files = 0;
async function reference(wav) {
  const path = join(folder, `${files++}.wav`);
  writeFileSync(path, wav);
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', path, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  return { lufs: Number(stderr.match(/I:\s+(\S+) LUFS/g).at(-1).match(/-?[\d.]+/)[0]), peak: Number(stderr.match(/Peak:\s+(\S+) dBFS/)[1]) };
}
const project = (id) => R.projectFromTrack(index.tracks.find((t) => t.id === id));
const render = (id, settings) => R.renderProject(wasm.Engine, snapshotFor(project(id)), libraryOf(id).track, { ...CLIP, seconds: 10, ...settings });

try {
  // ---- 1. Against ffmpeg -------------------------------------------------------------
  if (part !== 'normalize') {
    if (process.argv.includes('--no-ffmpeg')) console.log(`skip  agreement with ffmpeg ebur128 @${part}: NOT RUN (--no-ffmpeg)`);
    else {
      const sampleRate = Number(part);
      const rows = [];
      for (const { id } of index.tracks) {
        const r = await render(id, { sampleRate });
        rows.push({ id, ours: r.loudness, theirs: reference(r.wav) });
      }
      let lufs = 0, peak = 0;
      for (const row of rows) {
        const theirs = await row.theirs;
        // ffmpeg prints one decimal: half of one is its own rounding.
        lufs = Math.max(lufs, Math.abs(row.ours.integratedLufs - theirs.lufs));
        peak = Math.max(peak, Math.abs(row.ours.truePeakDbtp - theirs.peak));
      }
      check(`agrees with ffmpeg ebur128 on ${rows.length} tracks @${sampleRate}`, lufs <= 0.15 && peak <= 0.35,
        `worst ${lufs.toFixed(3)} LU, ${peak.toFixed(3)} dB true peak, 0.05 of each its rounding`);
    }
  } else {

  // ---- 2. One constant gain ----------------------------------------------------------
  for (const [id, targetLufs, truePeakDbtp, expect] of [
    ['warehouse', -23, -1, 'reached'], ['warehouse', -16, -1, 'reached'], ['warehouse', -9, -1, 'held'],
    ['rain', -23, -1, 'reached'], ['rain', -9, -3, 'held'], ['tape', -16, -1, 'any'],
  ]) {
    const normalize = { targetLufs, truePeakDbtp };
    const [plain, a, b] = [await render(id, {}), await render(id, { normalize }), await render(id, { normalize })];
    const n = a.loudness.normalize;
    const gain = 10 ** (n.gainDb / 20);
    const x = pcm(plain.wav), y = pcm(a.wav);
    let worst = 0;
    for (let i = 0; i < x.length; i++) worst = Math.max(worst, Math.abs(y[i] - x[i] * gain));
    check(`${id} to ${targetLufs} LUFS under ${truePeakDbtp} dBTP: ${expect === 'any' ? 'reached or held' : expect}, one gain, repeatable`,
      x.length === y.length && worst <= 0.5 + gain / 2 + 1e-3 && shaOf(a.wav) === shaOf(b.wav)
      && a.loudness.truePeakDbtp <= truePeakDbtp + 0.01 && n.reached === (n.note === null)
      && (n.reached || truePeakDbtp - a.loudness.truePeakDbtp < 0.05)
      && (expect === 'any' || n.reached === (expect === 'reached')),
      `${n.gainDb.toFixed(2)} dB, ${a.loudness.integratedLufs.toFixed(2)} LUFS, ${a.loudness.truePeakDbtp.toFixed(2)} dBTP, off by ${worst.toFixed(2)} LSB`);
  }
  for (const sampleRate of [44100, 48000]) {
    const go = (normalize) => R.renderArrangement(wasm.Engine, arrangementInput(project('warehouse')), { sampleRate, tail: true, normalize });
    const [plain, a, b] = [await go(), await go({ targetLufs: -18, truePeakDbtp: -1 }), await go({ targetLufs: -18, truePeakDbtp: -1 })];
    const n = a.loudness.normalize;
    check(`arrangement @${sampleRate} to -18 LUFS: reached, same length, repeatable`,
      n.reached && a.frames === plain.frames && a.bytes === fileOf(a).length && arrangementSha(a) === arrangementSha(b)
      && Math.abs(n.before.integratedLufs - plain.loudness.integratedLufs) < 1e-6,
      `${plain.loudness.integratedLufs.toFixed(2)} to ${a.loudness.integratedLufs.toFixed(2)} LUFS, ${a.frames} frames`);
  }

  // ---- 3. Edges ----------------------------------------------------------------------
  const normalize = { targetLufs: -16, truePeakDbtp: -1 };
  const muted = project('warehouse');
  for (const stem of Object.values(muted.stems)) stem.muted = true;
  const silent = (settings) => R.renderProject(wasm.Engine, snapshotFor(muted), warehouse.track, { ...CLIP, ...settings });
  const [s0, s1] = [await silent({}), await silent({ normalize })];
  check('a silent export is written as mixed and says why', shaOf(s0.wav) === shaOf(s1.wav) && s1.loudness.integratedLufs === null
    && s1.loudness.normalize.gainDb === 0 && !s1.loudness.normalize.reached && /left as mixed/.test(s1.loudness.normalize.note));
  const short = await render('warehouse', { seconds: 0.3, normalize });
  check('so is one too short to have an integrated loudness', short.loudness.normalize.gainDb === 0 && short.loudness.truePeakDbtp !== null);

  // A file cut on loud samples: its true peak falls after the last of them.
  const engine = new wasm.Engine(48000), meter = engine.loudness_meter();
  meter.process(new Float32Array([...Array(100).fill(0), 0.9, 0.9]), new Float32Array(102));
  const { truePeakDbtp } = R.readMeter(meter);
  meter.free(); engine.free();
  check('a file cut on loud samples counts the peak they still make', truePeakDbtp > 1 && truePeakDbtp < 1.2, `${truePeakDbtp?.toFixed(2)} dBTP`);

  const at = (integratedLufs, truePeakDbtp) => ({ integratedLufs, truePeakDbtp });
  const miss = (before, after) => R.missNote(before, after, { targetLufs: -16, truePeakDbtp: -1 });
  check('a miss names the ceiling only when the ceiling set the gain', miss(at(-20, -10), at(-16.05, -6)) === null
    && /Held at .* ceiling/.test(miss(at(-20, -3), at(-18, -1)))
    && !/ceiling|limiting/.test(miss(at(-50, -40), at(-17, -6))) && /quiet passages/.test(miss(at(-50, -40), at(-17, -6))));

  class OldEngine extends wasm.Engine {}
  Object.defineProperty(OldEngine.prototype, 'loudness_meter', { value: undefined });
  const old = (settings) => R.renderProject(OldEngine, snapshotFor(project('warehouse')), warehouse.track, { ...CLIP, seconds: 10, ...settings });
  const [without, withMeter] = [await old({}), await render('warehouse', {})];
  check('metering changes no byte; an engine without a meter still exports', shaOf(without.wav) === shaOf(withMeter.wav) && without.loudness === null);
  check('and refuses to normalize', await old({ normalize }).then(() => false, (e) => /no loudness meter/.test(e.message)));

  const bad = [{ targetLufs: -31, truePeakDbtp: -1 }, { targetLufs: -8, truePeakDbtp: -1 }, { targetLufs: -16, truePeakDbtp: 0 }, { targetLufs: NaN, truePeakDbtp: -1 }, { targetLufs: '-16', truePeakDbtp: -1 }];
  const refusals = await Promise.all(bad.map((n) => render('warehouse', { normalize: n }).then(() => false, (e) => /Invalid loudness setting/.test(e.message))));
  check('a target or ceiling outside the contract is refused, not clamped', refusals.every(Boolean));

  for (const at of [20, 70]) {
    const stop = new AbortController();
    let last = 0, sent = 0, monotonic = true;
    const cancelled = await R.renderArrangement(wasm.Engine, arrangementInput(project('warehouse')), { sampleRate: 48000, tail: true, normalize }, {
      signal: stop.signal, chunk: () => { sent++; },
      progress: (p) => { monotonic &&= p >= last; last = p; if (p >= at) stop.abort(); },
    }).then(() => false, (e) => e.name === 'AbortError');
    check(`cancelling at ${at}% stops there`, cancelled && monotonic && last < at + 20 && (at > 50 || sent === 0), `at ${last}%, ${sent} chunk(s) written`);
  }
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}

process.exit(failures.length ? 1 : 0);
