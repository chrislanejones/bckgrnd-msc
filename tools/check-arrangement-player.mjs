/**
 * The arrangement compiler (frontend/lib/arrangement-player.ts) and the engine's player
 * (engine-core/src/arrangement.rs) together, without a browser: docs/NIGHT13_SPEC.md.
 *
 * - The cue program for an arrangement with every kind: cues, order, vectors, lanes,
 *   request ids, the header. The same input compiles to the same numbers.
 * - Refusals: conflicts, another track, a missing scene, a beat fill with no beat
 *   fills. A missing `initial` id starts from its default, and says so.
 * - Then the compiled program runs on the built wasm engine (public/wasm) against the
 *   real Warehouse: every cue's event on its exact onset, a scene's lanes landing, a
 *   loop wrap, the same events on a second run, the live state back at the end, and
 *   ordinary playback with no arrangement unchanged.
 *
 * Usage: node tools/check-arrangement-player.mjs   (build the engine first)
 */

import { build } from 'esbuild';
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
export * from './arrangement-player';
export { emptyArrangement, validate } from './arrangement';
export { withFillStyles } from './fills';
export { factoryScenes, projectFromTrack } from './contract';
`;
const bundled = await build({
  stdin: { contents: entry, resolveDir: join(root, 'frontend/lib'), sourcefile: 'entry.ts', loader: 'ts' },
  bundle: true, format: 'esm', platform: 'neutral', write: false, logLevel: 'silent',
});
const P = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);

const lib = JSON.parse(readFileSync(join(root, 'public/library/warehouse.json'), 'utf8'));
const track = P.withFillStyles(lib.track, lib.fillStyles, lib.beatFillStyles);
const scenes = P.factoryScenes(lib.track).slots;
const project = P.projectFromTrack(lib.track);
const live = { mix: { params: project.params, stems: project.stems }, swing: 0.22 };
const NOW = new Date('2026-11-29T01:00:00.000Z');

function ctx(over = {}) {
  return {
    track: 'warehouse',
    scenes: Object.fromEntries(scenes.map((s) => [s.slot, { mix: s, lanes: null }])),
    fillStyles: lib.fillStyles,
    beatFills: lib.beatFillStyles,
    live,
    stemDefaults: project.stems,
    ...over,
  };
}

const initial = {
  track: 'warehouse', bpm: 126, swing: 0.22, scene: { slot: null, modified: false },
  mix: { params: { ...project.params, 'performance.loopBars': 0, 'performance.echoThrow': 0 }, stems: structuredClone(project.stems) },
  fill: { style: 'classic', length: 'bar' }, repeatDivision: 8, loopBars: 0,
};

/** 8 bars: Sparse at 4 (crash), a Busy bar fill at bar 2, a Simple beat fill into Drop at bar 3 beat 4, a 2-bar Rise + Fill to Build at bar 5, a 1/8 repeat at 100 for 8. */
function demo() {
  const a = P.emptyArrangement('warehouse', 126, { lengthBars: 8, initial, now: NOW });
  a.events = [
    { id: 'e1', kind: 'scene', at: 4, slot: 'sparse', crash: true },
    { id: 'e2', kind: 'fill', at: 16, style: 'busy', length: 'bar' },
    { id: 'e3', kind: 'fill', at: 44, style: 'simple', length: 'beat', into: 'drop', crash: false },
    { id: 'e4', kind: 'rise', at: 64, slot: 'build', bars: 2, withFill: true, crash: false },
    { id: 'e5', kind: 'repeat', at: 100, division: 8, length: 8 },
  ];
  return a;
}

// ---- The compiler -----------------------------------------------------------------

const sparseLanes = new Float32Array([1, 2, 0, 256, ...Array.from({ length: 256 }, (_, i) => (i % 2 ? 0 : 0.6))]);
const c1 = P.compileArrangement(demo(), ctx({ scenes: { ...ctx().scenes, sparse: { mix: scenes[1], lanes: sparseLanes } } }));
check('compile: the demo compiles', c1.ok, c1.ok ? '' : c1.reason);
const prog = c1.program;
const cues = [];
for (let i = 0; i < prog.wire.cues.length; i += 8) cues.push(prog.wire.cues.slice(i, i + 8));
const CUE = P.CUE;
check('compile: one or two cues per event, sorted, each on its step',
  JSON.stringify(cues.map((c) => [c[0], c[1], c[2]])) === JSON.stringify([
    [4, CUE.scene, 0], [16, CUE.fill, 1], [44, CUE.fillInto, 2], [64, CUE.rise, 3], [80, CUE.riseFill, 3], [100, CUE.repeatOn, 4], [108, CUE.repeatOff, 4],
  ]), JSON.stringify(cues.map((c) => [c[0], c[1], c[2]])));
check('compile: the header', JSON.stringify(prog.wire.header) === JSON.stringify([1, 128, 126, 0.22, 0, 8, 0, 0]), JSON.stringify(prog.wire.header));
check('compile: vector 0 is the initial state, then one per slot used', prog.wire.vectors.length === 44 * 4);
const fillStyles = lib.fillStyles.map((f) => f.style);
const beatStyles = lib.beatFillStyles.map((f) => f.style);
check('compile: fill styles map to the engine\'s indices (bar styles, then beat fills)',
  cues[1][4] === fillStyles.indexOf('busy') && cues[2][4] === fillStyles.length + beatStyles.indexOf('simple') && cues[2][5] === 1 && cues[4][4] === 0,
  `${cues[1][4]} ${cues[2][4]} ${cues[4][4]}`);
check('compile: accents, bars and the division ride on their cues', cues[0][7] === 1 && cues[3][6] === 2 && cues[5][6] === 8);
check('compile: the scene\'s lanes go with its cue', prog.wire.lanes.length === 1 && prog.wire.lanes[0].cue === 0);
check('compile: request ids name their events', prog.events.get(P.requestIdOf(2, P.PART.scene)) === 'e3' && prog.events.get(P.requestIdOf(2, P.PART.fill)) === 'e3' && prog.events.get(P.requestIdOf(3, P.PART.fill)) === 'e4');
const c2 = P.compileArrangement(demo(), ctx({ scenes: { ...ctx().scenes, sparse: { mix: scenes[1], lanes: sparseLanes } } }));
const flat = (c) => JSON.stringify({ ...c.program.wire, lanes: c.program.wire.lanes.map((l) => ({ cue: l.cue, data: [...l.data] })) });
check('compile: the same input gives the same program', flat(c1) === flat(c2));
check('compile: compiling changes nothing in the arrangement', JSON.stringify(demo()) === JSON.stringify((() => { const a = demo(); P.compileArrangement(a, ctx()); return a; })()));

const refused = (name, a, c, re) => {
  const r = P.compileArrangement(a, c);
  check(`compile refuses ${name}`, !r.ok && re.test(r.reason), r.ok ? 'compiled' : r.reason);
};
{
  const a = demo();
  a.events.push({ id: 'x', kind: 'scene', at: 70, slot: 'full', crash: false });
  refused('a conflict', a, ctx(), /conflict to fix first/);
}
refused('another track', { ...demo(), track: 'acid' }, ctx(), /for acid: load that track/);
refused('a missing scene', demo(), ctx({ scenes: { full: ctx().scenes.full } }), /no Sparse scene/);
refused('a beat fill with no beat fills', demo(), ctx({ beatFills: undefined }), /no beat fills/);
{
  const a = demo();
  delete a.initial.mix.params['fx.filter'];
  delete a.initial.mix.stems.bass;
  const r = P.compileArrangement(a, ctx());
  check('compile: a missing initial id starts from its default, and says so',
    r.ok && r.program.wire.vectors[32] === 1 && r.program.wire.vectors[12] === project.stems.bass.volume && /fx\.filter, stem bass/.test(r.program.notes.join(' ')),
    r.ok ? r.program.notes.join(' | ') : r.reason);
  const b = demo();
  delete b.initial;
  const r2 = P.compileArrangement(b, ctx());
  check('compile: no initial at all starts from the live mix, and says so', r2.ok && /no starting state/.test(r2.program.notes.join(' ')) && r2.program.wire.header[3] === 0.22);
}
check('positionLabel', P.positionLabel(0) === '1.1' && P.positionLabel(21) === '2.2' && P.positionLabel(-1) === '—');

// ---- On the engine --------------------------------------------------------------------

const wasmJs = join(root, 'public/wasm/bckgrnd_msc_engine.js');
if (!existsSync(wasmJs)) {
  check('engine: public/wasm is built', false, 'run pnpm run build:engine');
} else {
  const wasm = await import(pathToFileURL(wasmJs).href);
  wasm.initSync({ module: readFileSync(join(root, 'public/wasm/bckgrnd_msc_engine_bg.wasm')) });
  const ID = P.ID_BASE;
  const E = { applied: 2, fillStarted: 12, fillEnded: 13, patternsApplied: 32, buildStarted: 46, buildApplied: 42, fillLinked: 51, accent: 53, repeatStarted: 61, repeatEnded: 62, started: 71, cue: 72, wrapped: 73, ended: 74 };
  const make = () => {
    const e = new wasm.Engine(48000);
    if (!e.load_track_wasm(JSON.stringify(track))) throw new Error('track refused');
    return e;
  };
  const load = (e, program, loop = false) => {
    const w = program.wire;
    if (e.arrangement_load(Float64Array.from(w.header), Float64Array.from(w.cues), Float32Array.from(w.vectors)) !== 0) throw new Error('program refused');
    for (const l of w.lanes) if (!e.arrangement_lanes(l.cue, l.data)) throw new Error('lanes refused');
    if (e.arrangement_play(loop) !== 0) throw new Error('play refused');
  };
  const drain = (e, out) => {
    const buf = new Float64Array(64 * 5);
    const n = e.take_events_into(buf);
    for (let k = 0; k < n; k++) out.push([...buf.slice(k * 5, k * 5 + 5)]);
  };
  const runUntil = (e, stop, max = 200000) => {
    const out = [];
    const l = new Float32Array(128), r = new Float32Array(128);
    for (let i = 0; i < max; i++) {
      e.process(l, r);
      const before = out.length;
      drain(e, out);
      if (out.slice(before).some(stop)) break;
    }
    return out;
  };
  const playThrough = (e, program, loop = false) => {
    load(e, program, loop);
    const s = e.onset_serial() + 1;
    const out = [];
    drain(e, out);
    out.push(...runUntil(e, (x) => x[0] === E.ended));
    return { out, s };
  };
  const when = (out, s, kind, id) => {
    const x = out.find((v) => v[0] === kind && v[1] === id);
    return x ? x[4] - s : null;
  };
  const rid = P.requestIdOf;

  const e = make();
  e.set_bpm(110);
  const { out, s } = playThrough(e, prog);
  const at = (kind, id) => when(out, s, kind, id);
  check('engine: the scene applies on step 4 with its crash and lanes',
    at(E.applied, rid(0, 0)) === 4 && at(E.accent, rid(0, 0)) === 4 && at(E.patternsApplied, rid(0, 0)) === 4);
  check('engine: the Busy fill plays bar 2', at(E.fillStarted, rid(1, 1)) === 16 && at(E.fillEnded, rid(1, 1)) === 32);
  check('engine: the beat fill into Drop plays bar 3 beat 4 and lands on bar 4',
    at(E.fillStarted, rid(2, 1)) === 44 && at(E.fillLinked, rid(2, 1)) === 44 && at(E.applied, rid(2, 2)) === 48);
  check('engine: the Rise starts on bar 5, its fill plays bar 6, it lands on bar 7',
    at(E.buildStarted, rid(3, 0)) === 64 && at(E.fillStarted, rid(3, 1)) === 80 && at(E.buildApplied, rid(3, 0)) === 96);
  check('engine: the repeat holds from 100 to 108', at(E.repeatStarted, rid(4, 0)) === 100 && at(E.repeatEnded, rid(4, 0)) === 108);
  const ended = out.find((x) => x[0] === E.ended);
  check('engine: it ends on step 128, having played to the end', ended && ended[4] - s === 128 && ended[3] === 0 && !e.is_playing());
  check('engine: no live request id is touched', out.every((x) => x[1] >= ID || x[0] < 1));
  const base = new Float32Array(44);
  e.base_into(base);
  check('engine: the live mix is back after the end', Math.abs(base[0] - project.stems.kick.volume) < 1e-6, String(base[0]));
  const again = playThrough(e, prog);
  const rel = (o, s0) => JSON.stringify(o.filter((x) => x[0] !== E.started).map((x) => [x[0], x[1], x[2], x[3], x[4] - s0]));
  check('engine: a second run gives the same events on the same onsets', rel(out, s) === rel(again.out, again.s));
  e.free();

  // A loop wrap: the cues again from the top, on every pass.
  {
    const a = demo();
    a.lengthBars = 2;
    a.events = [{ id: 'w1', kind: 'scene', at: 8, slot: 'drop', crash: false }, { id: 'w2', kind: 'repeat', at: 28, division: 16, length: 4 }];
    const c = P.compileArrangement(a, ctx());
    const e2 = make();
    load(e2, c.program, true);
    const s2 = e2.onset_serial() + 1;
    const out2 = runUntil(e2, (x) => x[0] === E.wrapped && x[2] === 3);
    const list = (kind) => out2.filter((x) => x[0] === kind).map((x) => x[4] - s2);
    check('engine: a loop wraps on the end and plays the cues again',
      JSON.stringify(list(E.wrapped)) === '[32,64]' && JSON.stringify(list(E.applied)) === '[8,40]' && JSON.stringify(list(E.repeatEnded)) === '[32,64]',
      `${list(E.wrapped)} ${list(E.applied)} ${list(E.repeatEnded)}`);
    e2.stop();
    e2.free();
  }

  // Positions past the song's 16 bars.
  {
    const a = demo();
    a.lengthBars = 20;
    a.events = [{ id: 'l1', kind: 'scene', at: 300, slot: 'drop', crash: false }];
    const c = P.compileArrangement(a, ctx());
    const e3 = make();
    const r = playThrough(e3, c.program);
    const applied = r.out.find((x) => x[0] === E.applied);
    check('engine: a scene on bar 19 beat 4 applies there, on song step 44', applied && applied[4] - r.s === 300 && applied[2] === 44);
    e3.free();
  }

  // Ordinary playback, no arrangement: no arrangement event, ever.
  {
    const e4 = make();
    e4.play();
    const o = runUntil(e4, () => false, 3000);
    check('engine: ordinary playback reports nothing about arrangements', o.every((x) => x[0] < 71 || x[0] > 74) && e4.arrangement_position() === -1 && e4.is_playing());
    e4.free();
  }
}

if (failures.length) {
  console.error(`\n${failures.length} arrangement playback check(s) failed: ${failures.join(', ')}`);
  process.exit(1);
}
console.log('\nAll arrangement playback checks passed.');
