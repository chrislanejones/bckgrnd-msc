/**
 * Night 14: the arrangement rendered offline (frontend/lib/arrangement-renderer.ts) on
 * the built wasm engine, against the real Warehouse library track. docs/NIGHT14_SPEC.md.
 *
 * - The render context built from a saved project compiles to the same cue program as
 *   live Play's context, end mode aside.
 * - Musical events: every cue on its exact onset, and the offline render runs the same
 *   events on the same onsets as a live (end mode stop) run of the same program.
 * - Sample counts: frames = music + tail exactly; the music is cut on the engine's end
 *   onset, within a sample per step of steps × 15 / BPM, at 44.1 and 48 kHz.
 * - Deterministic: the same bytes twice, and after other renders on the same thread.
 * - Effect tail: on and off agree to the sample before the fade; the tail is not silent.
 * - Source-loop boundaries: a 40-bar arrangement over the 16-bar source, plain and with
 *   an initial 4-bar loop, applies its scenes on the right song steps.
 * - Streaming: chunks of at most 64 Ki frames, none kept, the header matching.
 * - Cancellation: an abort mid-render rejects with AbortError and leaves nothing.
 * - Refusals: conflicts, another track, too long, an unsupported rate.
 * - The single-track export (renderProject) is unchanged by the build.
 *
 * Usage: node tools/check-arrangement-render.mjs   (build the engine first)
 */

import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];
const check = (name, ok, detail) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures.push(name);
};

const entry = `
export * from './arrangement-renderer';
export { compileArrangement, requestIdOf, ID_BASE } from './arrangement-player';
export { emptyArrangement } from './arrangement';
export { withFillStyles } from './fills';
export { projectFromTrack } from './contract';
export { renderProject, DEFAULT_RENDER } from './project-renderer';
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: join(root, 'frontend/lib'), sourcefile: 'entry.ts', loader: 'ts' },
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

const lib = JSON.parse(readFileSync(join(root, 'public/library/warehouse.json'), 'utf8'));
const source = lib.track;
const project = R.projectFromTrack(source);
const snapshot = { format: 'bckgrnd-msc/snapshot', version: 1, id: 'check', revision: 7, savedAt: '2026-12-01T00:00:00.000Z', renderer: 'project-renderer-1', source: { trackId: 'warehouse', sha256: '' }, project };
const NOW = new Date('2026-12-01T01:00:00.000Z');
const initial = {
  track: 'warehouse', bpm: 126, swing: 0.22, scene: { slot: null, modified: false },
  mix: { params: { ...project.params, 'performance.loopBars': 0, 'performance.echoThrow': 0 }, stems: structuredClone(project.stems) },
  fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0,
};
/** 8 bars, every kind: the Night 13 demo. */
function demo(over = {}) {
  const a = R.emptyArrangement('warehouse', 126, { lengthBars: 8, initial: { ...initial, ...over }, now: NOW });
  a.events = [
    { id: 'e1', kind: 'scene', at: 4, slot: 'sparse', crash: true },
    { id: 'e2', kind: 'fill', at: 16, style: 'busy', length: 'bar' },
    { id: 'e3', kind: 'fill', at: 44, style: 'simple', length: 'beat', into: 'drop', crash: false },
    { id: 'e4', kind: 'rise', at: 64, slot: 'build', bars: 2, withFill: true, crash: false },
    { id: 'e5', kind: 'repeat', at: 100, division: 8, length: 8 },
  ];
  return a;
}
const input = (arrangement) => ({ snapshot, source, fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles, arrangement });
const sha = (res) => {
  const h = createHash('sha256');
  h.update(res.header);
  for (const c of res.chunks) h.update(c);
  return h.digest('hex');
};
const pcm = (res) => Buffer.concat(res.chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength)));
const E = { applied: 2, fillStarted: 12, fillEnded: 13, patternsApplied: 32, buildApplied: 42, buildStarted: 46, fillLinked: 51, accent: 53, repeatStarted: 61, repeatEnded: 62, started: 71, cue: 72, ended: 74 };
const rid = R.requestIdOf;

// ---- The render context against live Play's ----------------------------------------
{
  const liveCtx = {
    track: 'warehouse',
    // Live Play: the instrument's scene slots, lanes from the workspace (none here).
    scenes: Object.fromEntries(project.scenes.slots.map((s) => [s.slot, { mix: s, lanes: null }])),
    fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles,
    live: { mix: { params: project.params, stems: project.stems }, swing: project.params['transport.swing'] },
    stemDefaults: project.stems,
  };
  const live = R.compileArrangement(demo(), liveCtx);
  const offline = R.compileForRender(input(demo()));
  const strip = (w) => JSON.stringify({ ...w, header: w.header.slice(0, 7) });
  check('context: a saved project compiles to the program live Play compiles', live.ok && offline.ok && strip(live.program.wire) === strip(offline.program.wire));
  check('context: the render compiles in end mode tail, live in stop', live.ok && offline.ok && live.program.wire.header[7] === 0 && offline.program.wire.header[7] === 1);
}

// ---- Events: offline against live --------------------------------------------------
const rows = (sink) => (buf, n) => { for (let k = 0; k < n; k++) sink.push([...buf.slice(k * 5, k * 5 + 5)]); };
const offlineEvents = [];
const r48 = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, { events: rows(offlineEvents) });
{
  const started = offlineEvents.find((x) => x[0] === E.started);
  const s = offlineEvents.find((x) => x[0] === E.cue)?.[4] - 4; // the first cue is at 4
  const at = (kind, id) => { const x = offlineEvents.find((v) => v[0] === kind && v[1] === id); return x ? x[4] - s : null; };
  check('events: the render started the arrangement', Boolean(started));
  check('events: scene + crash + its lanes on step 4', at(E.applied, rid(0, 0)) === 4 && at(E.accent, rid(0, 0)) === 4);
  check('events: the Busy fill plays bar 2', at(E.fillStarted, rid(1, 1)) === 16 && at(E.fillEnded, rid(1, 1)) === 32);
  check('events: beat fill into Drop on bar 3 beat 4, landing bar 4', at(E.fillStarted, rid(2, 1)) === 44 && at(E.applied, rid(2, 2)) === 48);
  check('events: Rise on bar 5, its fill on bar 6, landing bar 7', at(E.buildStarted, rid(3, 0)) === 64 && at(E.fillStarted, rid(3, 1)) === 80 && at(E.buildApplied, rid(3, 0)) === 96);
  check('events: Beat Repeat holds 100 to 108', at(E.repeatStarted, rid(4, 0)) === 100 && at(E.repeatEnded, rid(4, 0)) === 108);
  const ended = offlineEvents.find((x) => x[0] === E.ended);
  check('events: it ends on step 128, reason 0', ended && ended[4] - s === 128 && ended[2] === 128 && ended[3] === 0);

  // The same program, live: compiled with live Play's end mode, played on a wasm engine
  // set up the same way, in 128-frame blocks, as the worklet does.
  const prog = R.compileArrangement(demo(), { ...R.renderContext(project, source, lib.fillStyles, lib.beatFillStyles), endMode: 'stop' }).program;
  const e = new wasm.Engine(48000);
  if (!e.load_track_wasm(JSON.stringify(R.withFillStyles(source, lib.fillStyles, lib.beatFillStyles)))) throw new Error('track');
  e.set_bpm(project.params['transport.bpm']); e.set_swing(project.params['transport.swing']); e.set_master(project.params['master.level']);
  const w = prog.wire;
  e.arrangement_load(Float64Array.from(w.header), Float64Array.from(w.cues), Float32Array.from(w.vectors));
  for (const l of w.lanes) e.arrangement_lanes(l.cue, l.data);
  e.arrangement_play(false);
  const liveEvents = [];
  const buf = new Float64Array(512 * 5);
  const sink = rows(liveEvents);
  const L = new Float32Array(128), Rr = new Float32Array(128);
  for (let i = 0; i < 200000 && !liveEvents.some((x) => x[0] === E.ended); i++) {
    e.process(L, Rr);
    let n; while ((n = e.take_events_into(buf)) > 0) sink(buf, n);
  }
  e.free();
  // Everything up to the end, relative to each run's first onset, ids and values too.
  const upToEnd = (list) => {
    const first = list.find((x) => x[0] === E.started);
    const base = list.find((x) => x[0] === E.cue)[4] - 4;
    const out = [];
    for (const x of list.slice(list.indexOf(first) + 1)) {
      if (x[0] === E.ended) { out.push([x[0], x[1], x[2], x[3], x[4] - base]); break; }
      out.push([x[0], x[1], x[2], x[3], x[4] - base]);
    }
    return out;
  };
  const a = upToEnd(offlineEvents), b = upToEnd(liveEvents);
  const same = a.length === b.length && a.every((x, i) => x.every((v, j) => v === b[i][j]));
  check('events: the offline render runs the same events on the same onsets as a live run', same, `${a.length} vs ${b.length} events`);
}

// ---- Sample counts, rates, header --------------------------------------------------
{
  const steps = 128;
  for (const [res, rate] of [[r48, 48000], [await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 44100, tail: true }), 44100]]) {
    const nominal = (steps * 15 / 126) * rate;
    check(`samples ${rate}: frames = music + 2 s tail exactly`, res.frames === res.musicFrames + 2 * rate && res.tailFrames === 2 * rate);
    check(`samples ${rate}: the music is within a sample per step of ${nominal.toFixed(1)}`, Math.abs(res.musicFrames - nominal) <= steps, `${res.musicFrames}`);
    const h = new DataView(res.header.buffer);
    const data = pcm(res);
    check(`samples ${rate}: the header says ${rate} Hz, 16-bit stereo, and the data size`,
      h.getUint32(24, true) === rate && h.getUint16(22, true) === 2 && h.getUint16(34, true) === 16 && h.getUint32(40, true) === data.length && data.length === res.frames * 4 && res.bytes === 44 + data.length);
    const est = R.estimateArrangement(demo(), { sampleRate: rate, tail: true });
    check(`samples ${rate}: the estimate is within a sample per step`, Math.abs(est.frames - res.frames) <= steps, `${est.frames} vs ${res.frames}`);
  }
  check('samples: peak and RMS are sound, not silence', r48.peak > 0.05 && r48.peak <= 1 && r48.rms > 0.005, `peak ${r48.peak.toFixed(3)} rms ${r48.rms.toFixed(4)}`);
}

// ---- Determinism -------------------------------------------------------------------
{
  const again = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true });
  check('deterministic: the same bytes twice on one thread', sha(again) === sha(r48), sha(r48).slice(0, 16));
  // A single-track render on the thread in between moves the noise stream on.
  await R.renderProject(wasm.Engine, snapshot, source, { ...R.DEFAULT_RENDER, seconds: 1 });
  const third = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true });
  check('deterministic: the same bytes after another render on the thread', sha(third) === sha(r48));
}

// ---- Effect tail -------------------------------------------------------------------
{
  const off = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: false });
  const on = pcm(r48), cut = pcm(off);
  const fade = Math.round(0.02 * 48000);
  check('tail: without it the file ends on the end onset', off.frames === off.musicFrames && off.musicFrames === r48.musicFrames && off.tailFrames === 0);
  const before = (off.musicFrames - fade) * 4;
  check('tail: on and off are the same bytes up to the fade before the end', on.subarray(0, before).equals(cut.subarray(0, before)));
  const rms = (b, from, to) => { let s = 0; for (let i = from; i < to; i += 2) { const v = b.readInt16LE(i) / 32768; s += v * v; } return Math.sqrt(s / ((to - from) / 2)); };
  const tailStart = r48.musicFrames * 4;
  const ring = rms(on, tailStart, tailStart + 0.5 * 48000 * 4);
  check('tail: the first half second after the end rings', ring > 1e-4, ring.toExponential(2));
  const last = on.length - 4;
  check('tail: the file fades to zero', on.readInt16LE(last) === 0 && on.readInt16LE(last + 2) === 0);
}

// ---- Source-loop boundaries --------------------------------------------------------
for (const [loopBars, song] of [[0, 256], [4, 64]]) {
  const a = R.emptyArrangement('warehouse', 126, { lengthBars: 40, initial: { ...initial, loopBars }, now: NOW });
  a.events = [
    { id: 's1', kind: 'scene', at: 255, slot: 'sparse', crash: false },
    { id: 'f1', kind: 'fill', at: 256, style: 'classic', length: 'bar' },
    { id: 's2', kind: 'scene', at: 257, slot: 'drop', crash: false },
    { id: 's3', kind: 'scene', at: 512, slot: 'full', crash: false },
    { id: 'r1', kind: 'rise', at: 560, slot: 'build', bars: 4, withFill: false, crash: false },
  ];
  const evs = [];
  const res = await R.renderArrangement(wasm.Engine, input(a), { sampleRate: 48000, tail: false }, { events: rows(evs) });
  const base = evs.find((x) => x[0] === E.cue)[4] - 255;
  const applied = (id) => evs.find((x) => x[0] === E.applied && x[1] === id);
  const ok = [[0, 255], [2, 257], [3, 512]].every(([ev, pos]) => {
    const x = applied(rid(ev, 0));
    return x && x[4] - base === pos && x[2] === pos % song;
  });
  const fill = evs.find((x) => x[0] === E.fillStarted && x[1] === rid(1, 1));
  const rise = evs.find((x) => x[0] === E.buildApplied && x[1] === rid(4, 0));
  check(`loops (${loopBars ? `${loopBars}-bar loop` : 'whole song'}): scenes, fill and Rise on their positions and song steps`,
    ok && fill && fill[4] - base === 256 && fill[2] === 256 % song && rise && rise[4] - base === 624);
  check(`loops (${loopBars ? `${loopBars}-bar loop` : 'whole song'}): 40 bars of music`, Math.abs(res.musicFrames - 640 * 15 / 126 * 48000) <= 640);
}

// ---- Streaming and bounded memory ---------------------------------------------------
{
  const sizes = [];
  const res = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, { chunk: (c) => sizes.push(c.byteLength) });
  const total = sizes.reduce((x, y) => x + y, 0);
  check('streaming: every chunk is at most 64 Ki frames and none is kept', res.chunks.length === 0 && sizes.every((n) => n <= R.CHUNK_FRAMES * 4) && sizes.length > 1);
  check('streaming: the chunks add up to the header\'s data size', total === res.frames * 4);
}

// ---- Cancellation ------------------------------------------------------------------
{
  const controller = new AbortController();
  let seen = 0;
  let error = null;
  try {
    await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, {
      signal: controller.signal,
      progress: (p) => { seen = p; if (p >= 40) controller.abort(); },
      chunk: () => {},
    });
  } catch (e) { error = e; }
  check('cancel: an abort mid-render rejects with AbortError', error?.name === 'AbortError' && seen >= 40 && seen < 100, `${error?.name} at ${seen}%`);
  const after = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true });
  check('cancel: the next render is unaffected', sha(after) === sha(r48));
}

// ---- Refusals ----------------------------------------------------------------------
const refused = async (name, a, settings, want) => {
  try { await R.renderArrangement(wasm.Engine, input(a), settings); check(name, false, 'rendered'); }
  catch (e) { check(name, want.test(e.message), e.message); }
};
{
  const conflict = demo();
  conflict.events.push({ id: 'x', kind: 'scene', at: 4, slot: 'drop', crash: false });
  await refused('refused: an arrangement with a conflict', conflict, { sampleRate: 48000, tail: true }, /conflict/);
  const other = demo(); other.track = 'nightdrive'; if (other.initial) other.initial.track = 'nightdrive';
  await refused('refused: an arrangement for another track', other, { sampleRate: 48000, tail: true }, /load that track/);
  const long = R.emptyArrangement('warehouse', 40, { lengthBars: 1024, initial: { ...initial, bpm: 40 }, now: NOW });
  await refused('refused: longer than 30 minutes', long, { sampleRate: 48000, tail: true }, /up to 30:00/);
  await refused('refused: 22.05 kHz', demo(), { sampleRate: 22050, tail: true }, /44\.1 or 48/);
  const est = R.estimateArrangement(long, { sampleRate: 48000, tail: true });
  check('refused: the estimate says so before rendering', /up to 30:00/.test(est.refusal ?? ''));
}

// ---- The single-track export --------------------------------------------------------
{
  const one = await R.renderProject(wasm.Engine, snapshot, source, { ...R.DEFAULT_RENDER, seconds: 2 });
  check('single-track: renderProject still renders its fixed length', one.frames === 96000 && one.wav.length === 44 + 96000 * 4);
}

console.log(failures.length ? `\n${failures.length} arrangement render check(s) failed.` : '\nAll arrangement render checks passed.');
process.exit(failures.length ? 1 : 0);
