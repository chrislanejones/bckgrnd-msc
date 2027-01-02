/**
 * Night 43: a page for choosing the sidechain's presets by ear.
 *
 *   node tools/make-sidechain-listening.mjs <new folder>      needs ffmpeg
 *
 * Writes sidechain-listening.html, which holds its sound and works offline, and wav/ with the
 * same clips. Each track is 12 to 16 seconds of whole bars, so a clip loops, in every
 * variant below, all equally loud. The curve on the page is the gain the
 * engine reported, block by block. The candidates are not app presets: to keep one, change
 * contracts/sidechain.json.
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { loadRenderSet } from './render-set.mjs';

process.on('uncaughtException', (e) => { console.error(`FAIL  ${e.message}`); process.exit(1); });
// Where each clip starts, in bars: whole stretches with the kick in every bar (checked below).
const TRACKS = { warehouse: 12, acid: 12, kettle: 12 };
const root = resolve(import.meta.dirname, '..');
const [dirArg, shard] = process.argv.slice(2);
if (!dirArg) throw new Error('Usage: node tools/make-sidechain-listening.mjs <new folder>');
const dir = resolve(dirArg);
const { R, wasm, index, libraryOf, snapshotFor, engineHash } = await loadRenderSet(root);
const deep = (amountDb, releaseMs) => ({ ...R.withSidechainPreset('deep-pump'), amountDb, releaseMs });
const variants = [
  { id: 'off', name: 'Off', about: 'No sidechain', sidechain: null },
  ...R.SIDECHAIN_PRESETS.map((p) => ({ id: p.id, name: p.name, about: '', sidechain: R.withSidechainPreset(p.id) })),
  { id: 'deep-shorter', name: 'Deep Pump, shorter', about: 'Candidate', sidechain: deep(12, 160) },
  { id: 'deep-shortest', name: 'Deep Pump, shortest', about: 'Candidate', sidechain: deep(12, 120) },
  { id: 'deep-lighter', name: 'Deep Pump, lighter', about: 'Candidate', sidechain: deep(9, 160) },
];
for (const v of variants) if (v.sidechain) v.about = `${v.about ? `${v.about}: ` : ''}${v.sidechain.target}, ${v.sidechain.amountDb} dB, ${v.sidechain.releaseMs} ms`;

const WORKERS = 4;
/** Whole bars, at most 16 seconds. */
function rangeOf(t) {
  const bar = 240 / t.bpm, bars = bar * 8 <= 16 ? 8 : 4;
  return { bars, seconds: bar * bars, startSeconds: bar * TRACKS[t.id] };
}

if (shard) {
  // Every WORKERS-th clip of the whole list, so the tracks share the machine evenly.
  const jobs = Object.keys(TRACKS).flatMap((id) => variants.map((v, i) => ({ id, v, i })));
  const offLufs = {};
  for (const { id, v, i } of jobs.filter((_, n) => n % WORKERS === Number(shard))) {
    const t = index.tracks.find((x) => x.id === id);
    const { seconds, startSeconds } = rangeOf(t);
    const render = async (sidechain, normalize) => {
      const gain = [];
      class Tap extends wasm.Engine { process(l, r) { super.process(l, r); gain.push(this.take_sidechain_reduction()); } }
      const project = { ...R.projectFromTrack(t), ...(sidechain ? { sidechain } : {}) };
      const r = await R.renderProject(Tap, snapshotFor(project), libraryOf(id).track, { ...R.DEFAULT_RENDER, startSeconds, seconds,
        fadeInSeconds: 0.004, fadeOutSeconds: 0.004, sampleRate: 48000, ...(normalize ? { normalize } : {}) });
      return { ...r, gain };
    };
    // Ducking only takes away, so 1.5 dB under Off is a level every variant can be turned to.
    offLufs[id] ??= (await render(null)).loudness.integratedLufs;
    const r = await render(v.sidechain, { targetLufs: offLufs[id] - 1.5, truePeakDbtp: -1 });
    if (!r.loudness.normalize.reached) throw new Error(`${id} ${v.id} was not matched: ${r.loudness.normalize.note}`);
    const wav = join(dir, 'wav', `${id}-${i}-${v.id}.wav`);
    writeFileSync(wav, r.wav);
    // Opus keeps the exact length, so the page can switch between clips mid-bar.
    const opus = join(dir, `${id}-${v.id}.ogg`);
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', wav, '-c:a', 'libopus', '-b:a', '192k', opus]);
    const audio = readFileSync(opus).toString('base64');
    rmSync(opus);
    // The gain over the clip (the last of it: a matched render measures first), one value a
    // block, the deepest of each 480th of the clip kept.
    const blocks = r.gain.slice(-Math.round(seconds * 48000 / 128));
    const lowest = (n, of) => Math.min(0, ...blocks.slice(Math.floor(n * blocks.length / of), Math.floor((n + 1) * blocks.length / of)).filter(Number.isFinite));
    if (v.sidechain) for (let b = 0; b < rangeOf(t).bars; b++) if (lowest(b, rangeOf(t).bars) > -1) throw new Error(`${id}: bar ${TRACKS[id] + b + 1} has no kick; choose another stretch`);
    const curve = v.sidechain ? Array.from({ length: 480 }, (_, n) => Number(lowest(n, 480).toFixed(1))) : null;
    writeFileSync(join(dir, `${id}-${v.id}.json`), JSON.stringify({ id: v.id, lufs: Number(r.loudness.integratedLufs.toFixed(2)), curve, audio }));
  }
  process.exit(0);
}

if (existsSync(dir)) throw new Error(`${dir} already exists; name a new folder`);
mkdirSync(join(dir, 'wav'), { recursive: true });
await Promise.all(Array.from({ length: WORKERS }, (_, n) => new Promise((done, fail) => {
  spawn(process.execPath, [process.argv[1], dir, String(n)], { stdio: 'inherit' }).on('exit', (code) => (code ? fail(new Error(`worker ${n} failed`)) : done()));
})));
const tracks = Object.keys(TRACKS).map((id) => {
  const t = index.tracks.find((x) => x.id === id);
  const clips = variants.map((v) => { const file = join(dir, `${id}-${v.id}.json`); const clip = JSON.parse(readFileSync(file, 'utf8')); rmSync(file); return clip; });
  return { id, name: t.name, seconds: rangeOf(t).seconds, clips };
});
const data = { engine: engineHash.slice(0, 8), variants: variants.map(({ id, name, about }) => ({ id, name, about })), tracks };
writeFileSync(join(dir, 'sidechain-listening.html'), readFileSync(join(root, 'tools/sidechain-listening.html'), 'utf8').replace('/*DATA*/null', () => JSON.stringify(data).replaceAll('<', '\\u003c')));
for (const t of tracks) console.log(`${t.id}: ${t.clips.length} clips of ${t.seconds.toFixed(2)} s from bar ${TRACKS[t.id] + 1}, ${Math.min(...t.clips.map((c) => c.lufs))} to ${Math.max(...t.clips.map((c) => c.lufs))} LUFS`);
