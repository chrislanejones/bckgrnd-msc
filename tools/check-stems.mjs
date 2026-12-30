/**
 * Night 27 (1.1): synchronized stem export, on the built wasm engine (`contracts/stems.json`).
 *
 * 1. Mix and arrangement: every stem's file has the export's own length, and the stems
 *    added together are the export the app writes today, at both rates, with and without
 *    the compressor and sidechain. The engine's own tests hold the sum tighter
 *    (engine-core/tests/stems.rs); this one is of the files.
 * 2. Loudness: one gain for every stem. Too hot: the set is turned down together, once.
 * 3. Cut stems get no file. Same bytes twice. Cancel, limits, an older engine.
 * 4. The ZIP opens in another program (Python's zipfile), checksums and all.
 *
 * Its parts render independently, so they run as three processes.
 *
 *   node tools/check-stems.mjs
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { loadRenderSet } from './render-set.mjs';

const PARTS = ['mix', 'arrangement', 'rules'];
const part = process.argv.includes('--part') ? process.argv[process.argv.indexOf('--part') + 1] : null;
if (!part) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((done) => {
    spawn(process.execPath, [...process.argv.slice(1), '--part', p], { stdio: 'inherit' }).on('exit', done);
  })));
  const ok = codes.every((c) => c === 0);
  console.log(ok ? '\nAll stem checks passed.' : '\nStem checks failed.');
  process.exit(ok ? 0 : 1);
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { R, wasm, index, libraryOf, snapshotFor, arrangementInput, shaOf, CLIP } = await loadRenderSet(root);
// The bundle is a data: URL: a stack trace would be the whole of it.
process.on('uncaughtException', (e) => { console.error(`FAIL  ${e.message}`); process.exit(1); });
const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};
const project = (id, change) => { const p = R.projectFromTrack(index.tracks.find((t) => t.id === id)); change?.(p); return p; };

/** Render a set and put each file together, as the ZIP and the MCP do. */
async function stems(input, opts = {}, Engine = wasm.Engine) {
  let parts = R.STEM_LANES.map(() => []);
  let restarts = 0;
  const r = await R.renderStems(Engine, input, {
    ...opts, chunk: (lane, pcm) => parts[lane].push(pcm), restart: () => { restarts++; parts = R.STEM_LANES.map(() => []); },
  });
  return { ...r, restarts, wavs: r.files.map((f) => Buffer.concat([f.header, ...parts[f.lane]])) };
}
const mixInput = (p, settings) => ({ source: 'mix', snapshot: snapshotFor(p), track: libraryOf(p.trackId).track, settings: { ...CLIP, ...settings } });
const pcm24 = (b, o) => ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16)) << 8 >> 8) / 0x7fffff;

/** The furthest the added-up stems are from a 16-bit export of the same music. */
function distance(set, wav) {
  const mix = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  let worst = 0;
  for (let i = 0, n = set.frames * 2; i < n; i++) {
    let sum = 0;
    for (const w of set.wavs) sum += pcm24(w, 44 + i * 3);
    worst = Math.max(worst, Math.abs(sum - mix.readInt16LE(44 + i * 2) / 32767));
  }
  return worst;
}
const header = (b) => ({ size: b.readUInt32LE(4) + 8, format: b.readUInt16LE(20), channels: b.readUInt16LE(22), rate: b.readUInt32LE(24), bytes: b.readUInt32LE(28), align: b.readUInt16LE(32), bits: b.readUInt16LE(34), data: b.readUInt32LE(40) });
const wellFormed = (set, rate) => set.wavs.every((w, i) => {
  const h = header(w);
  return w.length === set.files[i].bytes && h.size === w.length && h.data === w.length - 44 && h.data === set.frames * 6
    && h.format === 1 && h.channels === 2 && h.rate === rate && h.bytes === rate * 6 && h.align === 6 && h.bits === 24;
});
// The engine's rounding (6e-4, engine-core/tests/stems.rs) and the files' own.
const NULL = 6.2e-4;
const wild = (p) => {
  p.dynamics = { ...R.DYNAMICS_PRESETS.at(-1).values, enabled: true };
  p.sidechain = { ...R.SIDECHAIN_PRESETS.at(-1).values, enabled: true };
  p.params['fx.filter'] = 0.6; p.params['fx.reverbMix'] = 0.3; p.params['fx.width'] = 1.4; p.stems.lead.send = 0.8;
};

if (part === 'mix') {
  for (const [id, change, label] of [['warehouse', null, ''], ['rain', null, ''], ['acid', wild, ' with the compressor, sidechain and effects']]) {
    for (const sampleRate of [44100, 48000]) {
      const p = project(id, change);
      const settings = { seconds: 12, startSeconds: 0.3, fadeInSeconds: 0.05, tailSeconds: 1, sampleRate };
      const set = await stems(mixInput(p, settings));
      const mix = await R.renderProject(wasm.Engine, snapshotFor(p), libraryOf(id).track, { ...CLIP, ...settings });
      const off = distance(set, mix.wav);
      check(`${id}${label} @${sampleRate}: ${set.files.length} stems, each as long as the mix, add up to it`,
        set.frames === mix.frames && wellFormed(set, sampleRate) && set.files.length > 4 && off < NULL && set.trimDb === 0, `off by ${off.toExponential(1)}`);
      check(`${id}${label} @${sampleRate}: the loudness told is the mix's`, set.loudness.integratedLufs === mix.loudness.integratedLufs && set.loudness.truePeakDbtp === mix.loudness.truePeakDbtp);
    }
  }
}

if (part === 'arrangement') {
  const p = project('warehouse', wild);
  const input = arrangementInput(p);
  const doc = structuredClone(input.arrangement);
  doc.version = 2;
  doc.events.push({ id: 'zz', kind: 'sweep', at: 24, target: 'fx.reverbMix', length: 8, to: 0.4 });
  doc.events.sort((a, b) => a.at - b.at);
  const swept = { ...input, arrangement: doc };
  for (const sampleRate of [44100, 48000]) {
    const settings = { sampleRate, tail: true };
    const set = await stems({ source: 'arrangement', input: swept, settings });
    const mix = await R.renderArrangement(wasm.Engine, swept, settings);
    const off = distance(set, Buffer.concat([mix.header, ...mix.chunks]));
    check(`arrangement (scenes, fill, Rise, repeat, a sweep) @${sampleRate}: ${set.files.length} stems add up to its export`,
      set.frames === mix.frames && wellFormed(set, sampleRate) && off < NULL, `off by ${off.toExponential(1)}`);
    check(`arrangement @${sampleRate}: its Rise is in Transitions`, set.files.some((f) => f.id === 'transitions' && f.peak > 0.01));
  }
}

if (part === 'rules') {
  const plain = mixInput(project('warehouse'), { seconds: 8 });
  const as = await stems(plain), again = await stems(plain);
  check('the same set twice, byte for byte', as.wavs.every((w, i) => shaOf(w) === shaOf(again.wavs[i])));

  const normalize = { targetLufs: -23, truePeakDbtp: -1 };
  const quiet = await stems({ ...plain, settings: { ...plain.settings, normalize } });
  const gain = 10 ** (quiet.loudness.normalize.gainDb / 20);
  let off = 0;
  quiet.wavs.forEach((w, s) => { for (let i = 44; i < w.length; i += 3) off = Math.max(off, Math.abs(pcm24(w, i) - pcm24(as.wavs[s], i) * gain)); });
  check('normalized: every stem gets the one gain, and the mix lands on the target', off < 3e-7 && quiet.loudness.normalize.reached && quiet.restarts === 0, `${quiet.loudness.normalize.gainDb} dB, off by ${off.toExponential(1)}`);

  // Held by the ceiling and then turned down for a stem: the note gives the whole shortfall.
  const held = await stems(mixInput(project('acid'), { startSeconds: 0, normalize: { targetLufs: -9, truePeakDbtp: -1 } }));
  const short = (-9 - held.loudness.integratedLufs).toFixed(1);
  check('a ceiling and a hot stem are both said, with the whole shortfall', held.trimDb < 0 && held.loudness.normalize.note.includes(`${short} LU under the target`) && /ceiling/.test(held.loudness.normalize.note), held.loudness.normalize.note);

  // An engine whose stems run hot: what a mix leaning on the limiter can do.
  class Hot extends wasm.Engine { stems_into(out) { const n = super.stems_into(out); for (let i = 0; i < n * 18; i++) out[i] *= 2; return n; } }
  const hot = await stems(plain, {}, Hot);
  const top = Math.max(...hot.files.map((f) => f.peak));
  const names = [['../../AC/DC', '-..-AC-DC'], ['a:b?c', 'a-b-c'], ['..', 'bckgrnd-msc'], ['Night drive', 'Night drive'], ['Été 🎛', 'Été 🎛'], ['x. ', 'x'], ['n'.repeat(200), 'n'.repeat(80)]];
  check('a project name makes no folders and nothing Windows refuses in a file name', names.every(([from, to]) => R.fileNamePart(from) === to), names.map(([from]) => R.fileNamePart(from)).join(' | '));
  check('a stem past full scale turns the whole set down together, in one more render', hot.restarts === 1 && hot.trimDb < 0 && top <= 1 && top > 0.998, `${hot.trimDb} dB, now ${top.toFixed(4)}`);
  // A hair past full scale: the whole set goes down 0.01 dB, still as loud as asked.
  const hair = 1.0005 / Math.max(...quiet.files.map((f) => f.peak));
  class Hair extends wasm.Engine { stems_into(out) { const n = super.stems_into(out); for (let i = 0; i < n * 18; i++) out[i] *= hair; return n; } }
  const near = await stems({ ...plain, settings: { ...plain.settings, normalize } }, {}, Hair);
  check('turned down so little that it is still on the target, it says it got there', near.trimDb < 0 && near.trimDb > -0.05 && near.loudness.normalize.reached && near.loudness.normalize.note === null, `${near.trimDb} dB: ${near.loudness.normalize.note}`);
  const long = ['夜'.repeat(200), '🎛'.repeat(200)].map((n) => R.fileNamePart(n));
  check('a long name in any script fits a disk\'s 255 bytes with its ending', long.every((n) => n && !n.includes('\ufffd') && Buffer.byteLength(`${n}-arrangement-r99999-stems.zip`) <= 255), long.map((n) => Buffer.byteLength(n)).join(', '));
  check('and leaves no trace of the first', wellFormed(hot, plain.settings.sampleRate));

  const cut = await stems(mixInput(project('warehouse', (p) => { p.stems.bass.muted = true; p.stems.clap.muted = true; }), { seconds: 4 }));
  check('cut stems get no file and are named', cut.silent.includes('bass') && cut.silent.includes('clap') && !cut.files.some((f) => ['bass', 'clap'].includes(f.id)), `silent: ${cut.silent.join(', ')}`);
  const none = await stems(mixInput(project('warehouse', (p) => { for (const s of Object.values(p.stems)) s.muted = true; }), { seconds: 2 }));
  check('with every stem cut there are no files', none.files.length === 0 && none.silent.length === 9);

  const refused = (input, Engine) => stems(input, {}, Engine).then(() => 'rendered', (e) => e.message);
  check('over ten minutes is refused', /stems export up to 10:00/.test(await refused(mixInput(project('warehouse'), { seconds: 601 }))));
  class Old extends wasm.Engine {}
  Object.defineProperty(Old.prototype, 'set_stem_export', { value: undefined });
  check('an engine without stems refuses in words', /can’t split a render into stems/.test(await refused(plain, Old)));
  const stop = new AbortController();
  check('cancel stops it', await stems(plain, { signal: stop.signal, progress: (n) => { if (n > 30) stop.abort(); } }).then(() => false, (e) => e.name === 'AbortError'));

  // ---- The ZIP -------------------------------------------------------------------------
  const out = await build({ entryPoints: [join(root, 'frontend/lib/zip.ts')], bundle: true, format: 'esm', write: false, logLevel: 'silent' });
  const Z = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].contents).toString('base64')}`);
  check('CRC-32 of the standard test string', Z.crc32(Buffer.from('123456789')) === 0xcbf43926);
  const w = as.wavs[0];
  const whole = Z.crc32(w);
  check('a checksum carried across pieces, or joined, is the whole one', [1, 7, 44, 1000].every((n) => Z.crc32(w.subarray(n), Z.crc32(w.subarray(0, n))) === whole && Z.crc32Join(Z.crc32(w.subarray(0, n)), Z.crc32(w.subarray(n)), w.length - n) === whole));
  const zip = Z.zipLayout(as.files.map((f, i) => ({ name: `Café, r3 stems/${R.stemFileName(f.lane)}`, size: f.bytes, crc: Z.crc32(as.wavs[i]) })));
  const bytes = Buffer.concat([...as.wavs.flatMap((x, i) => [zip.headers[i], x]), zip.end]);
  const folder = mkdtempSync(join(tmpdir(), 'bckgrnd-stems-'));
  try {
    writeFileSync(join(folder, 'set.zip'), bytes);
    const seen = JSON.parse(execFileSync('python3', ['-I', '-c', `
import zipfile, json, hashlib, sys
z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
print(json.dumps([[i.filename, i.file_size, hashlib.sha256(z.read(i)).hexdigest()] for i in z.infolist()]))`, join(folder, 'set.zip')], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).toString());
    check('the ZIP opens elsewhere, with every file intact', bytes.length === zip.bytes && seen.length === as.files.length
      && seen.every(([name, size, sha], i) => name === `Café, r3 stems/${R.stemFileName(as.files[i].lane)}` && size === as.wavs[i].length && sha === shaOf(as.wavs[i])), seen.map(([n]) => n.split('/')[1]).join(', '));
  } finally { rmSync(folder, { recursive: true, force: true }); }
  check('files past 4 GB are refused, not written wrong', (() => { try { Z.zipLayout([{ name: 'a', size: 3e9, crc: 0 }, { name: 'b', size: 3e9, crc: 0 }]); return false; } catch { return true; } })());
}
process.exit(failures.length ? 1 : 0);
