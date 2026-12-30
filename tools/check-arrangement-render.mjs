/**
 * Night 14: the arrangement rendered offline (frontend/lib/arrangement-renderer.ts) on
 * the built wasm engine, against the real Warehouse library track. docs/NIGHT14_SPEC.md.
 *
 * - The render context built from a saved project compiles to the same cues, scenes and
 *   start as live Play's context for the same session.
 * - Musical events: every cue on its arrangement step (counted on the onset serial), the
 *   end on the onset at the arrangement's length, played to its end.
 * - Sample counts: frames = music + tail exactly; the music is cut on the engine's end
 *   onset, within a sample per step of steps × 15 / BPM, at 44.1 and 48 kHz.
 * - The start: tempo and swing from the arrangement's start state, not the project's.
 * - Deterministic: the same bytes twice, and after a mix export on the same thread.
 * - Effect tail: on and off agree to the sample before the fade; the tail is not silent.
 * - Streaming: chunks of at most 64 Ki frames, none kept, the header matching.
 * - Cancellation: an abort mid-render rejects with AbortError.
 * - Refusals: conflicts, another track, too long, an unsupported rate.
 * - Scene lanes (Night 17): a slot's own patterns land with its scene, Fill into and Rise,
 *   live and offline compile the same lanes, and nothing changes before the first lands.
 * - Sweeps (Night 26): the engine takes exactly the controls the app offers, over their
 *   whole ranges; each runs on its own steps, and the render repeats at both rates.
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
export { compileArrangement, ARRANGEMENT_ID_BASE, ARRANGEMENT_EVENT } from './arrangement-playback';
export { emptyArrangement, validate } from './arrangement';
export { SWEEP_TARGETS } from './sweeps';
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
const snapshot = { format: 'bckgrnd-msc/snapshot', version: 1, id: 'check', revision: 7, savedAt: '2026-12-03T00:00:00.000Z', renderer: 'project-renderer-1', source: { trackId: 'warehouse', sha256: '' }, project };
const NOW = new Date('2026-12-03T03:00:00.000Z');
const initial = {
  track: 'warehouse', bpm: 126, swing: 0.22, scene: { slot: null, modified: false },
  mix: { params: { ...project.params }, stems: structuredClone(project.stems) },
  fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0,
};
/** 8 bars, every kind. */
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
const E = { applied: 2, fillStarted: 12, fillEnded: 13, buildApplied: 42, buildStarted: 46, accent: 53, repeatStarted: 61, repeatEnded: 62, started: R.ARRANGEMENT_EVENT.started, ended: R.ARRANGEMENT_EVENT.ended };
const id = (cue) => R.ARRANGEMENT_ID_BASE + 2 * cue;

// ---- The render context against live Play's ----------------------------------------
{
  const sent = R.withFillStyles(source, lib.fillStyles, lib.beatFillStyles);
  const liveCtx = {
    trackId: 'warehouse',
    live: { params: project.params, stems: project.stems, swing: project.params['transport.swing'] },
    scenes: project.scenes.slots,
    fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles,
    fillCount: sent.fills?.length ?? 0,
  };
  const live = R.compileArrangement(demo(), liveCtx);
  const offline = R.compileForRender(input(demo()));
  check('context: no slot sets lanes, so none are sent (the engine plays it as before Night 17)', live.ok && offline.ok && live.compiled.lanes.length === 0 && offline.compiled.lanes.length === 0);
  const same = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  check('context: a saved project compiles to the cues live Play compiles', live.ok && offline.ok && same(live.compiled.cues, offline.compiled.cues));
  check('context: and the same scene vectors and start', live.ok && offline.ok && same(live.compiled.scenes, offline.compiled.scenes)
    && JSON.stringify(live.compiled.start) === JSON.stringify(offline.compiled.start));
}

// ---- Events ------------------------------------------------------------------------
const rows = (sink) => (buf, n) => { for (let k = 0; k < n; k++) sink.push([...buf.slice(k * 5, k * 5 + 5)]); };
const events = [];
const r48 = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, { events: rows(events) });
{
  const started = events.find((x) => x[0] === E.started);
  const base = started ? started[4] : NaN; // step k is serial base + 1 + k
  const at = (kind, rid) => { const x = events.find((v) => v[0] === kind && v[1] === rid); return x ? x[4] - base - 1 : null; };
  check('events: the render started the arrangement, 128 steps', Boolean(started) && started[2] === 128);
  check('events: scene Sparse with its crash on step 4', at(E.applied, id(0)) === 4 && at(E.accent, id(0)) === 4, `${at(E.applied, id(0))}, ${at(E.accent, id(0))}`);
  check('events: the Busy fill plays bar 2', at(E.fillStarted, id(1)) === 16 && at(E.fillEnded, id(1)) === 32, `${at(E.fillStarted, id(1))}–${at(E.fillEnded, id(1))}`);
  check('events: beat fill into Drop on bar 3 beat 4, landing bar 4', at(E.fillStarted, id(2) + 1) === 44 && at(E.applied, id(2)) === 48, `${at(E.fillStarted, id(2) + 1)}, ${at(E.applied, id(2))}`);
  check('events: Rise from bar 5, landing bar 7', at(E.buildStarted, id(3)) === 64 && at(E.buildApplied, id(3)) === 96, `${at(E.buildStarted, id(3))}, ${at(E.buildApplied, id(3))}`);
  check('events: the 1/8 repeat holds steps 100 to 108', at(E.repeatStarted, id(4)) === 100 && at(E.repeatEnded, id(4)) === 108, `${at(E.repeatStarted, id(4))}–${at(E.repeatEnded, id(4))}`);
  const end = events.find((x) => x[0] === E.ended);
  // The end is raised on the onset at 128 before the serial counts it (arrange.rs,
  // `arrangement_ends_here`), so it carries step 127's serial.
  check('events: ended on the onset after step 127, played to its end', end && end[4] - base - 1 === 127 && end[2] === 0 && end[3] === 127, end ? `${end[4] - base - 1}, a=${end[2]}, b=${end[3]}` : 'none');
}

// ---- Sample counts -----------------------------------------------------------------
for (const [res, rate] of [[r48, 48000], [await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 44100, tail: true }), 44100]]) {
  const nominal = (128 * 15 / 126) * rate;
  check(`samples ${rate}: frames = music + 2 s tail`, res.frames === res.musicFrames + 2 * rate && res.tailFrames === 2 * rate);
  check(`samples ${rate}: music within a sample a step of 128 × 15 / 126 BPM`, Math.abs(res.musicFrames - nominal) <= 128, `${res.musicFrames} vs ${nominal.toFixed(1)}`);
  check(`samples ${rate}: the file is the header plus frames × 4 bytes`, res.bytes === 44 + res.frames * 4 && pcm(res).length === res.frames * 4);
  const h = Buffer.from(res.header);
  check(`samples ${rate}: the header says RIFF/WAVE, 16-bit stereo at ${rate}`, h.toString('ascii', 0, 4) === 'RIFF' && h.toString('ascii', 8, 12) === 'WAVE'
    && h.readUInt16LE(22) === 2 && h.readUInt32LE(24) === rate && h.readUInt16LE(34) === 16 && h.readUInt32LE(40) === res.frames * 4 && h.readUInt32LE(4) === 36 + res.frames * 4);
  check(`samples ${rate}: it is music, not silence, and doesn't clip`, res.rms > 0.01 && res.peak <= 1, `rms ${res.rms.toFixed(4)}, peak ${res.peak.toFixed(3)}`);
  const last = pcm(res).readInt16LE(res.frames * 4 - 4);
  check(`samples ${rate}: the last sample is faded to 0`, last === 0, String(last));
}

// ---- The start state -----------------------------------------------------------------
{
  const slow = await R.renderArrangement(wasm.Engine, input(demo({ bpm: 100 })), { sampleRate: 48000, tail: false });
  check('start: the arrangement plays at its start tempo, not the project\'s', Math.abs(slow.musicFrames - (128 * 15 / 100) * 48000) <= 128 && slow.bpm === 100, `${slow.musicFrames}`);
}

// ---- Determinism ---------------------------------------------------------------------
{
  const again = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true });
  check('deterministic: the same bytes twice', sha(again) === sha(r48));
  await R.renderProject(wasm.Engine, snapshot, source, { ...R.DEFAULT_RENDER, seconds: 2 });
  const after = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true });
  check('deterministic: the same bytes after a mix export on the same thread', sha(after) === sha(r48));
}

// ---- The tail ------------------------------------------------------------------------
{
  const cut = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: false });
  const fade = Math.round(0.02 * 48000);
  check('tail: the same end sample with and without it', cut.musicFrames === r48.musicFrames && cut.frames === cut.musicFrames);
  const a = pcm(r48), b = pcm(cut);
  check('tail: on and off agree to the sample before the fade', a.subarray(0, (cut.frames - fade) * 4).equals(b.subarray(0, (cut.frames - fade) * 4)));
  const tail = a.subarray(r48.musicFrames * 4, (r48.musicFrames + 12000) * 4);
  let e = 0; for (let i = 0; i < tail.length; i += 2) e += tail.readInt16LE(i) ** 2;
  check('tail: the first quarter second after the end is not silent', e > 0, `energy ${e}`);
}

// ---- Streaming -----------------------------------------------------------------------
{
  const sizes = [];
  const res = await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, { chunk: (c) => sizes.push(c.length) });
  check('streaming: chunks of at most 64 Ki frames, none kept', res.chunks.length === 0 && sizes.length > 1 && sizes.every((n) => n <= 65536 * 4), `${sizes.length} chunks`);
  check('streaming: the chunks add up to the file', sizes.reduce((s, n) => s + n, 0) === res.frames * 4);
}

// ---- Cancellation --------------------------------------------------------------------
{
  const controller = new AbortController();
  let error = null;
  try {
    await R.renderArrangement(wasm.Engine, input(demo()), { sampleRate: 48000, tail: true }, { signal: controller.signal, progress: (p) => { if (p > 10) controller.abort(); } });
  } catch (e) { error = e; }
  check('cancel: an abort mid-render rejects with AbortError', error?.name === 'AbortError', error?.name ?? 'resolved');
}

// ---- Refusals --------------------------------------------------------------------------
const refused = async (arrangement, settings = { sampleRate: 48000, tail: true }) => {
  try { await R.renderArrangement(wasm.Engine, input(arrangement), settings); return null; } catch (e) { return e.message; }
};
{
  const clash = demo(); clash.events.push({ id: 'e6', kind: 'scene', at: 4, slot: 'drop', crash: false });
  const m1 = await refused(clash);
  check('refusal: an arrangement with conflicts', /conflict/i.test(m1 ?? ''), m1);
  const other = demo(); other.track = 'nowhere';
  const m2 = await refused(other);
  check('refusal: an arrangement for another track', /nowhere/.test(m2 ?? ''), m2);
  const long = demo(); long.lengthBars = 1024; long.initial = { ...long.initial, bpm: 60 };
  const m3 = await refused(long);
  check('refusal: longer than 30 minutes', /30:00/.test(m3 ?? ''), m3);
  const m4 = await refused(demo(), { sampleRate: 96000, tail: true });
  check('refusal: a rate other than 44.1 or 48 kHz', /44\.1 or 48/.test(m4 ?? ''), m4);
  const est = R.estimateArrangement(demo(), { sampleRate: 48000, tail: true });
  check('estimate: the frames the render makes, to within a step', Math.abs(est.frames - r48.frames) <= 128 && est.refusal === null, `${est.frames} vs ${r48.frames}`);
}

// ---- Scene lanes (Night 17) -----------------------------------------------------------
// Sparse carries its own kick (one hit a bar), Drop puts the track's own kick back, Build
// sets none. Each lands with its cue, as a launch's lanes land with the launch.
{
  const withLanes = structuredClone(project);
  const kick = { id: 'sparse-kick', revision: 1, lane: 'kick', length: 256, events: Array.from({ length: 16 }, (_, b) => ({ id: `k${b}`, step: b * 16, vel: 1 })) };
  withLanes.scenes.slots[1].patterns = { kick };
  withLanes.scenes.slots[3].patterns = { kick: { factory: true } };
  const laneInput = { ...input(demo()), snapshot: { ...snapshot, project: withLanes } };
  const sent = R.withFillStyles(source, lib.fillStyles, lib.beatFillStyles);
  const liveCtx = {
    trackId: 'warehouse',
    live: { params: withLanes.params, stems: withLanes.stems, swing: withLanes.params['transport.swing'] },
    scenes: withLanes.scenes.slots, track: source,
    fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles,
    fillCount: sent.fills?.length ?? 0,
  };
  const live = R.compileArrangement(demo(), liveCtx);
  const offline = R.compileForRender(laneInput);
  const lanes = live.ok ? live.compiled.lanes : new Float32Array(0);
  check('lanes: live and offline compile the same slot lanes', live.ok && offline.ok && lanes.length > 0
    && lanes.length === offline.compiled.lanes.length && lanes.every((v, i) => Object.is(v, offline.compiled.lanes[i])));
  check('lanes: Full and Build set none (count 0)', lanes[0] === 0 && lanes[1 + lanes[1] + 1] === 0, `${lanes[0]}, ${lanes[1 + lanes[1] + 1]}`);
  check('lanes: the note no longer says pattern changes are left out', live.ok && !live.compiled.notes.some((n) => /pattern/.test(n)), live.ok ? live.compiled.notes.join(' / ') : '');
  const noTrack = R.compileArrangement(demo(), { ...liveCtx, track: undefined });
  check('lanes: without the track, none are sent and the note says so', noTrack.ok && noTrack.compiled.lanes.length === 0 && noTrack.compiled.notes.some((n) => /without their pattern changes/.test(n)));

  const seen = [];
  const res = await R.renderArrangement(wasm.Engine, laneInput, { sampleRate: 48000, tail: true }, { events: rows(seen) });
  const started = seen.find((x) => x[0] === E.started);
  const base = started ? started[4] : NaN;
  const at = (kind, rid) => { const x = seen.find((v) => v[0] === kind && v[1] === rid); return x ? x[4] - base - 1 : null; };
  const PATTERNS_APPLIED = 32;
  check("lanes: Sparse's kick lands with its scene on step 4", at(PATTERNS_APPLIED, id(0)) === 4, String(at(PATTERNS_APPLIED, id(0))));
  check("lanes: Drop's factory kick lands with the Fill into on step 48", at(PATTERNS_APPLIED, id(2)) === 48, String(at(PATTERNS_APPLIED, id(2))));
  check('lanes: the Rise into Build lands none', at(PATTERNS_APPLIED, id(3)) === null);
  const before = pcm(r48), after = pcm(res);
  const step4 = Math.floor(4 * 15 / 126 * 48000) * 4;
  check('lanes: the same samples up to step 4', before.subarray(0, step4).equals(after.subarray(0, step4)));
  check('lanes: and a different render after it', sha(res) !== sha(r48) && res.frames === r48.frames);
  const twice = await R.renderArrangement(wasm.Engine, laneInput, { sampleRate: 48000, tail: true });
  check('lanes: the same bytes twice', sha(twice) === sha(res));
}

// ---- Sweeps (Night 26, ADR-040) -----------------------------------------------------
{
  const swept = demo();
  const sweep = (id, at, target, length, to, from) => ({ id, kind: 'sweep', at, target, length, to, ...(from === undefined ? {} : { from }) });
  swept.version = 2;
  swept.events.push(sweep('w1', 20, 'fx.filter', 32, 0.2), sweep('w2', 48, 'bass.volume', 16, 0, 0.8), sweep('w3', 104, 'fx.echoReturn', 24, 0.5));
  swept.events.sort((x, y) => x.at - y.at);
  const none = R.validate(swept);
  check('sweeps: the demo has no conflicts', none.length === 0, none.map((c) => c.message).join('; '));

  const sent = R.withFillStyles(source, lib.fillStyles, lib.beatFillStyles);
  const live = R.compileArrangement(swept, {
    trackId: 'warehouse', live: { params: project.params, stems: project.stems, swing: project.params['transport.swing'] },
    scenes: project.scenes.slots, fillStyles: lib.fillStyles, beatFills: lib.beatFillStyles, fillCount: sent.fills?.length ?? 0,
  });
  const offline = R.compileForRender(input(swept));
  check('sweeps: live and offline compile the same cues', live.ok && offline.ok && live.compiled.cues.length === 64
    && live.compiled.cues.every((v, i) => Object.is(v, offline.compiled.cues[i])));

  // Every target, against the engine's own idea of what can sweep.
  const e = new wasm.Engine(48000);
  e.load_track_wasm(JSON.stringify(sent));
  const scenes = offline.compiled.scenes;
  const cue = (slot, to) => Float32Array.from([5, 0, slot, 16, to, 0, 0, 0]);
  const takes = R.SWEEP_TARGETS.filter((t) => [t.min, t.max, t.to].every((v) => e.arrangement_load(cue(t.slot, v), scenes, 32) === 0));
  check('sweeps: the engine takes every control the app offers, over its whole range', takes.length === 27, `${takes.length} of 27`);
  const over = R.SWEEP_TARGETS.filter((t) => e.arrangement_load(cue(t.slot, t.max + 0.01), scenes, 32) === 0);
  check('sweeps: and none past it', over.length === 0, over.map((t) => t.id).join(', '));
  const slots = new Set(R.SWEEP_TARGETS.map((t) => t.slot));
  const extra = Array.from({ length: 44 }, (_, i) => i).filter((i) => !slots.has(i) && e.arrangement_load(cue(i, 0.5), scenes, 32) === 0);
  check('sweeps: and no other', extra.length === 0, extra.join(', '));
  e.free();

  const render = (sampleRate, observe) => R.renderArrangement(wasm.Engine, input(swept), { sampleRate, tail: true }, observe);
  const events = [];
  const res = await render(48000, { events: rows(events) });
  const base = events.find((x) => x[0] === E.started)[4];
  const steps = (kind) => events.filter((x) => x[0] === kind).map((x) => `${x[4] - base - 1}:${x[2]}`).join(' ');
  // The last one ends with the arrangement, on the onset that still carries step 127's serial.
  check('sweeps: each starts and ends on its own steps', steps(R.ARRANGEMENT_EVENT.sweepStarted) === '20:32 48:12 104:39' && steps(R.ARRANGEMENT_EVENT.sweepEnded) === '52:32 64:12 127:39',
    `${steps(R.ARRANGEMENT_EVENT.sweepStarted)} / ${steps(R.ARRANGEMENT_EVENT.sweepEnded)}`);
  const [a, b] = [pcm(r48), pcm(res)];
  const step20 = Math.floor((20 * 15 / 126) * 48000 - 128) * 4;
  check('sweeps: the same samples up to the first, and different after', a.subarray(0, step20).equals(b.subarray(0, step20)) && sha(res) !== sha(r48) && res.frames === r48.frames);
  for (const [first, rate] of [[res, 48000], [await render(44100), 44100]]) {
    check(`sweeps ${rate}: the same bytes twice`, sha(await render(rate)) === sha(first), sha(first).slice(0, 16));
  }
}

// ---- The worklet: what an arrangement moves reaches the idle deck (Night 26) ----------
//
// The real processor in Node, with the port and the base class stubbed. An auto mix starts
// from the idle deck and the worklet's own copies, so both must hold the mix you hear.
{
  const out = await build({
    entryPoints: [join(root, process.env.WORKLET_SOURCE ?? 'frontend/worklets/engine-processor.ts')], bundle: true, format: 'iife', platform: 'browser',
    write: false, logLevel: 'silent', define: { 'import.meta.url': '""' }, alias: { '@wasm': wasmJs },
  });
  const posted = [];
  let Processor;
  const scope = {
    AudioWorkletProcessor: class { port = { postMessage: (m) => posted.push(m), onmessage: null }; },
    registerProcessor: (_, c) => { Processor = c; },
  };
  new Function(...Object.keys(scope), 'sampleRate', 'currentFrame', 'currentTime', out.outputFiles[0].text)(...Object.values(scope), 48000, 0, 0);
  const p = new Processor();
  const send = (m) => p.port.onmessage({ data: m });
  const bytes = readFileSync(join(root, 'public/wasm/bckgrnd_msc_engine_bg.wasm'));
  send({ type: 'init', wasm: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), sampleRate: 48000 });
  const json = JSON.stringify(R.withFillStyles(source, lib.fillStyles, lib.beatFillStyles));
  for (const deck of ['a', 'b']) send({ type: 'track', deck, json, generation: 1 });
  const doc = R.emptyArrangement('warehouse', 126, { lengthBars: 4, initial, now: NOW });
  doc.version = 2;
  doc.events = [
    { id: 's', kind: 'scene', at: 8, slot: 'sparse', crash: false },
    { id: 'w', kind: 'sweep', at: 16, target: 'bass.volume', length: 32, from: 1, to: 0.25 },
    { id: 'x', kind: 'sweep', at: 16, target: 'fx.filter', length: 32, to: 0.4 },
  ];
  const { compiled } = R.compileForRender(input(doc));
  send({ type: 'arrangement', deck: 'a', cues: compiled.cues, scenes: compiled.scenes, length: compiled.lengthSteps, generation: 1 });
  const block = [[new Float32Array(128), new Float32Array(128)]];
  const [live, idle] = [new Float32Array(44), new Float32Array(44)];
  const until = (step) => {
    for (let i = 0; i < 20000 && p.engines.a.arrangement_step() < step && p.engines.a.arrangement_playing(); i += 1) p.process([], block, {});
    // Past the next telemetry, which carries what moved.
    for (let i = 0; i < 14; i += 1) p.process([], block, {});
    p.engines.a.base_into(live); p.engines.b.base_into(idle);
  };
  const same = () => live.every((v, i) => Object.is(v, idle[i])) && p.stemVol[3] === live[12] && p.filterOpen === live[32];
  until(9);
  check('worklet: a scene the arrangement lands is on the idle deck and in the copies a mix starts from', same() && live.some((v, i) => i % 4 === 0 && i < 32 && Math.abs(v - Object.values(project.stems)[i / 4].volume) > 0.01));
  until(24);
  check('worklet: so is a sweep part way', same() && live[12] < 1 && live[12] > 0.25, `bass ${live[12].toFixed(3)}, idle ${idle[12].toFixed(3)}`);
  until(50);
  check('worklet: and its end, exactly', same() && live[12] === 0.25 && live[32] === Math.fround(0.4), `bass ${live[12]}, filter ${live[32]}`);
  const pairs = posted.filter((m) => m.type === 'sweeps').map((m) => m.values);
  const n = pairs.length;
  for (let i = 0; i < 200; i += 1) p.process([], block, {});
  check('worklet: the host is told while they move, and not after', n > 10 && pairs.every((v) => v.length % 2 === 0) && posted.filter((m) => m.type === 'sweeps').length === n && !posted.some((m) => m.type === 'error'), `${n} messages`);
}

console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
