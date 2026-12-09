/**
 * Harmony and melodic variation (frontend/lib/harmony.ts, frontend/lib/melody.ts),
 * checked without a browser, against every library track.
 *
 * Holds what the chord editor depends on and a listening pass can't prove: every
 * track's recorded progression matches its notes; an unchanged harmony changes
 * nothing; going back to the original brings back the factory lanes exactly; A → B
 * → C lands where A → C does; the bass follows the new roots; held notes split at a
 * changed bar line; every result is a valid pattern inside its lane's range; and the
 * melodic generator is seeded, keeps locks and empty bars, and does nothing at its
 * neutral settings.
 *
 * Usage: node tools/check-harmony.mjs
 */

import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundled = await build({
  stdin: {
    contents:
      "export * from './frontend/lib/harmony.ts'; export * from './frontend/lib/melody.ts'; export * from './frontend/lib/patterns.ts'; export { applyChange } from './frontend/lib/editing.ts';",
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  write: false,
  logLevel: 'silent',
});
const h = await import(`data:text/javascript;base64,${Buffer.from(bundled.outputFiles[0].text).toString('base64')}`);
const registry = JSON.parse(readFileSync(join(root, 'contracts/harmony.json'), 'utf8'));
const index = JSON.parse(readFileSync(join(root, 'public/library/index.json'), 'utf8'));
const trackIds = (index.tracks ?? index).map((t) => t.id);
const load = (id) => JSON.parse(readFileSync(join(root, `public/library/${id}.json`), 'utf8')).track;

let failed = 0;
let passed = 0;
function check(name, ok, detail = '') {
  if (!ok) console.log(`FAIL  ${name}${detail ? ` — ${detail}` : ''}`);
  if (ok) passed += 1;
  else failed += 1;
}
const NOTE_LANES = h.HARMONY_LANES;
const pc = (p) => ((p % 12) + 12) % 12;

// ---- Names -------------------------------------------------------------------
check('names: vi of C major is Am', h.chordName(0, 'major', 6) === 'Am');
check('names: vii° of C major', h.roman('major', 7) === 'vii°' && h.chordName(0, 'major', 7) === 'Bdim');
check('names: VI of A minor is F', h.chordName(9, 'minor', 6) === 'F' && h.roman('minor', 6) === 'VI');
check('names: ii° of A minor', h.roman('minor', 2) === 'ii°');
check('names: describe', h.describe({ key: 9, scale: 'minor', bars: 4, chords: [1, 1, 6, 5] }) === 'A minor · Am | Am | F | Em (i i VI v)');
check('twelve keys, two scales, 4 and 8 bars', h.KEY_NAMES.length === 12 && h.SCALE_IDS.join() === 'major,minor' && h.LENGTHS.join() === '4,8');
check('four presets, each 8 bars in both scales', h.PRESETS.map((p) => p.name).join() === 'Classic,Cinematic,Smooth,Minimal'
  && h.PRESETS.every((p) => p.major.length === 8 && p.minor.length === 8 && [...p.major, ...p.minor].every((d) => d >= 1 && d <= 7)));

// ---- Reading -----------------------------------------------------------------
const good = { key: 2, scale: 'minor', bars: 4, chords: [1, 6, 3, 7] };
check('read: a good harmony', isDeepStrictEqual(h.readHarmony(good), good));
for (const [name, bad] of [
  ['extra key', { ...good, x: 1 }],
  ['missing chords', { key: 2, scale: 'minor', bars: 4 }],
  ['key 12', { ...good, key: 12 }],
  ['key 1.5', { ...good, key: 1.5 }],
  ['dorian', { ...good, scale: 'dorian' }],
  ['6 bars', { ...good, bars: 6, chords: [1, 1, 1, 1, 1, 1] }],
  ['chords too short', { ...good, chords: [1, 6, 3] }],
  ['degree 8', { ...good, chords: [1, 6, 3, 8] }],
  ['degree 0', { ...good, chords: [0, 6, 3, 7] }],
  ['not an object', [1, 2]],
]) {
  let threw = false;
  try { h.readHarmony(bad); } catch { threw = true; }
  check(`read: refuses ${name}`, threw);
}

// ---- Every track's progression matches its notes ------------------------------
check('every library track records its harmony', trackIds.every((id) => registry.tracks[id]), trackIds.filter((id) => !registry.tracks[id]).join());
check('no harmony for a track that is not in the library', Object.keys(registry.tracks).every((id) => trackIds.includes(id)));
for (const id of trackIds) {
  const t = load(id);
  const orig = h.originalHarmony(id);
  let tones = 0;
  let total = 0;
  let roots = 0;
  let downbeats = 0;
  for (let bar = 4; bar < 8; bar += 1) {
    const chord = h.triad(orig, h.chordAt(orig, bar)).concat(h.triad(orig, ((h.chordAt(orig, bar) + 5) % 7) + 1)[0]); // triad + 7th
    for (const lane of ['pad', 'bass']) {
      for (let s = bar * 16; s < bar * 16 + 14; s += 1) {
        const e = t[lane][s];
        if (!e) continue;
        for (const n of e.notes) { total += 1; if (chord.includes(pc(n))) tones += 1; }
        if (lane === 'bass' && s === bar * 16) { downbeats += 1; if (pc(e.notes[0]) === h.rootOf(orig.key, orig.scale, h.chordAt(orig, bar))) roots += 1; }
      }
    }
  }
  check(`${id}: pad and bass sit on the recorded chords`, total > 0 ? tones / total >= 0.6 : true, `${tones}/${total}`);
  check(`${id}: the bass plays the recorded roots on the downbeat`, downbeats === 0 || roots / downbeats >= 0.75, `${roots}/${downbeats}`);
}

// ---- Identity and restore -----------------------------------------------------
const H = (key, scale, chords) => ({ key, scale, bars: chords.length, chords });
for (const id of trackIds) {
  const t = load(id);
  const orig = h.originalHarmony(id);
  const same = h.harmonyChange(t, {}, orig, orig);
  check(`${id}: the original harmony changes nothing`, Object.keys(same).length === 0);
  const eight = h.harmonyChange(t, {}, orig, h.withLength(orig, 8));
  check(`${id}: the original at 8 bars changes nothing`, Object.keys(eight).length === 0);
  for (const lane of NOTE_LANES) {
    const f = h.factoryPattern(t, lane).events;
    const moved = h.moveEvents(lane, f, { from: orig, to: orig, orig });
    if (!isDeepStrictEqual(moved, f)) check(`${id} ${lane}: identity move`, false);
  }
  const targets = [
    H(0, 'major', [1, 5, 6, 4]),
    H(7, 'minor', [1, 6, 3, 7, 1, 6, 4, 7]),
    H((orig.key + 6) % 12, orig.scale, orig.chords),
    H(orig.key, orig.scale === 'major' ? 'minor' : 'major', orig.chords),
    H(orig.key, orig.scale, [orig.chords[3], orig.chords[2], orig.chords[1], orig.chords[0]]),
  ];
  for (const next of targets) {
    const change = h.harmonyChange(t, {}, orig, next);
    const working = h.applyChange({}, change);
    let valid = true;
    let inRange = true;
    for (const [lane, p] of Object.entries(change)) {
      try { h.readPattern(JSON.parse(JSON.stringify(p)), lane, 'harmony'); } catch (e) { valid = false; console.log(e.message); }
      const [lo, hi] = h.laneSpec(lane).range;
      const factory = new Map(h.factoryPattern(t, lane).events.map((e) => [e.step, e]));
      for (const e of p.events) {
        const was = factory.get(e.step);
        const wasIn = !was || was.notes.every((n) => n >= lo && n <= hi);
        if (wasIn && e.notes.some((n) => n < lo || n > hi)) inRange = false;
      }
      if (p.origin.kind !== 'harmony' || p.origin.base !== 'factory') valid = false;
    }
    check(`${id} → ${h.describe(next)}: valid patterns`, valid);
    check(`${id} → ${h.describe(next)}: pitches stay in each lane's range`, inRange);
    // Back to the original: every lane returns to the factory exactly.
    const back = h.applyChange(working, h.harmonyChange(t, working, next, orig));
    check(`${id} → ${h.describe(next)} → original: factory lanes back exactly`, Object.keys(back).length === 0);
    // The bass follows the roots: where the track's bass plays the root on the downbeat, it still does.
    {
      const bass = working.bass ?? h.factoryPattern(t, 'bass');
      let follow = 0;
      let tried = 0;
      for (let bar = 0; bar < 16; bar += 1) {
        const before = h.factoryPattern(t, 'bass').events.find((e) => e.step === bar * 16);
        const after = bass.events.find((e) => e.step === bar * 16);
        if (!before || !after) continue;
        if (pc(before.notes[0]) !== h.rootOf(orig.key, orig.scale, h.chordAt(orig, bar))) continue;
        tried += 1;
        if (pc(after.notes[0]) === h.rootOf(next.key, next.scale, h.chordAt(next, bar))) follow += 1;
      }
      check(`${id} → ${h.describe(next)}: the bass follows the new roots`, follow === tried, `${follow}/${tried}`);
    }
  }
}

// ---- A → B → C lands where A → C does (an edited lane, moved twice) ----------
{
  const t = load('warehouse');
  const orig = h.originalHarmony('warehouse');
  const lead = h.factoryPattern(t, 'lead');
  // An edited lane, in the scale: moved relative to the harmony each time.
  const edited = { ...lead, id: 'p-lead', revision: 2, origin: { kind: 'edit' } };
  const B = H(0, 'major', [1, 5, 6, 4]);
  const C = H(2, 'minor', [4, 7, 3, 6, 1, 1, 6, 5]);
  const viaB = h.applyChange({ lead: edited }, h.harmonyChange(t, { lead: edited }, orig, B));
  const viaC = h.applyChange(viaB, h.harmonyChange(t, viaB, B, C));
  const direct = h.applyChange({ lead: edited }, h.harmonyChange(t, { lead: edited }, orig, C));
  check('edited lane: A → B → C equals A → C', isDeepStrictEqual(viaC.lead.events, direct.lead.events));
  check('edited lane: moved with base "pattern"', viaB.lead.origin.base === 'pattern');
  const home = h.applyChange(viaC, h.harmonyChange(t, viaC, C, orig));
  check('edited lane: back to the original restores the notes', isDeepStrictEqual(home.lead.events, lead.events));
}

// ---- A change of key alone is a transposition ---------------------------------
{
  const t = load('boulevard'); // G7 in C minor: B natural, an accidental
  const orig = h.originalHarmony('boulevard');
  const up = { ...orig, key: (orig.key + 2) % 12 };
  const change = h.harmonyChange(t, {}, orig, up);
  let exact = true;
  for (const lane of NOTE_LANES) {
    const f = h.factoryPattern(t, lane).events;
    const p = change[lane];
    if (!p) continue;
    f.forEach((e, i) => {
      const [, hi] = h.laneSpec(lane).range;
      const want = e.notes.map((n) => { let q = n + 2; while (q > hi) q -= 12; return q; });
      if (!isDeepStrictEqual(p.events[i].notes, [...new Set(want)])) exact = false;
    });
  }
  check('key change alone: every note, accidentals too, moves 2 semitones', exact);
}

// ---- Held notes split at a changed bar line; anticipations follow ---------------
{
  const t = load('warehouse');
  const orig = h.originalHarmony('warehouse'); // Am Am F Em; the pad holds Am7 for bars 1-2
  const next = H(9, 'minor', [1, 4, 6, 5]); // bar 2 becomes Dm
  const change = h.harmonyChange(t, {}, orig, next);
  const pad = change.pad.events;
  const first = pad.find((e) => e.step === 0);
  const split = pad.find((e) => e.step === 16);
  check('held pad: cut at the bar that changed', first && first.len === 16 && split && split.len === 16);
  check('held pad: the second half plays the new chord', split && split.notes.map(pc).sort().join() === [2, 5, 9, 0].sort((a, b) => a - b).join(),
    split ? split.notes.join() : 'none');
  check('held pad: the first half keeps Am7', first && isDeepStrictEqual(first.notes, h.factoryPattern(t, 'pad').events.find((e) => e.step === 0).notes));
  // The stab on song bar 6's last sixteenth (groove bar 2) anticipates bar 7 (F). That bar is unchanged, so it stays F.
  const stabBefore = h.factoryPattern(t, 'stab').events.find((e) => e.step === 5 * 16 + 15);
  const stabAfter = change.stab.events.find((e) => e.step === 5 * 16 + 15);
  check('anticipation: a stab leading into an unchanged bar keeps its chord', isDeepStrictEqual(stabBefore.notes, stabAfter.notes));
  const stabOn = change.stab.events.find((e) => e.step === 5 * 16 + 7);
  check('the stab on song bar 6 plays Dm', stabOn && stabOn.notes.map(pc).sort((a, b) => a - b).join() === '2,5,9', stabOn?.notes.join());
}

// ---- Melodic variation ------------------------------------------------------------
{
  const t = load('warehouse');
  const orig = h.originalHarmony('warehouse');
  const lead = h.factoryPattern(t, 'lead');
  const bass = h.factoryPattern(t, 'bass');
  const locks = { lanes: [], events: {} };
  const whole = { from: 0, to: 255 };
  const neutral = { ...h.DEFAULT_MELODY, density: 0.5, variation: 0, octave: 0, scaleLock: false, chordAware: true, seed: 7, ...whole };
  check('melody: neutral settings change nothing', isDeepStrictEqual(h.generateMelody(lead, orig, neutral, locks).events, lead.events));
  check('melody: scale lock on an in-scale lane changes nothing', isDeepStrictEqual(h.generateMelody(lead, orig, { ...neutral, scaleLock: true }, locks).events, lead.events));
  const s = { ...h.DEFAULT_MELODY, density: 0.8, variation: 0.6, seed: 42, ...whole };
  const a = h.generateMelody(lead, orig, s, locks);
  const b = h.generateMelody(lead, orig, s, locks);
  const c = h.generateMelody(lead, orig, { ...s, seed: 43 }, locks);
  check('melody: the same seed gives the same notes', isDeepStrictEqual(a, b));
  check('melody: another seed gives other notes', !isDeepStrictEqual(a.events, c.events));
  check('melody: origin records generator and settings', a.origin.kind === 'melody' && a.origin.generator === h.MELODY_GENERATOR && a.origin.seed === 42);
  for (const [name, p] of [['lead', a], ['bass', h.generateMelody(bass, orig, s, locks)], ['sparse bass', h.generateMelody(bass, orig, { ...s, density: 0 }, locks)]]) {
    let valid = true;
    try { h.readPattern(JSON.parse(JSON.stringify(p)), p.lane, 'melody'); } catch (e) { valid = false; console.log(e.message); }
    check(`melody ${name}: a valid pattern`, valid);
    const [lo, hi] = h.laneSpec(p.lane).range;
    check(`melody ${name}: inside the lane's range`, p.events.every((e) => e.notes.every((n) => n >= lo && n <= hi)));
    const scale = h.scalePitchClasses(orig);
    check(`melody ${name}: scale-locked`, p.events.every((e) => e.notes.every((n) => scale.includes(pc(n)))));
    const sorted = [...p.events].sort((x, y) => x.step - y.step);
    const src = name === 'lead' ? lead : bass;
    const srcOverlap = src.events.some((e, i) => src.events[i + 1] && e.step + e.len > src.events[i + 1].step);
    const overlap = sorted.some((e, i) => sorted[i + 1] && e.step + e.len > sorted[i + 1].step);
    check(`melody ${name}: adds no overlapping notes`, srcOverlap || !overlap);
  }
  // Empty bars stay empty (the lead is silent in the intro).
  const emptyBars = [...Array(16).keys()].filter((bar) => !lead.events.some((e) => Math.floor(e.step / 16) === bar));
  check('melody: silent bars stay silent', emptyBars.length > 0 && emptyBars.every((bar) => !a.events.some((e) => Math.floor(e.step / 16) === bar)));
  // Density.
  const count = (p, bar) => p.events.filter((e) => Math.floor(e.step / 16) === bar).length;
  const busyBar = [...Array(16).keys()].find((bar) => count(lead, bar) >= 2);
  const thin = h.generateMelody(lead, orig, { ...neutral, density: 0 }, locks);
  check('melody: density 0 leaves one note a bar', count(thin, busyBar) === 1);
  const thick = h.generateMelody(bass, orig, { ...neutral, density: 1 }, locks);
  check('melody: density 100% adds notes', thick.events.length > bass.events.length);
  // Octave.
  const up = h.generateMelody(lead, orig, { ...neutral, octave: 1 }, locks);
  check('melody: octave +1 raises the lead an octave', up.events.every((e, i) => e.notes[0] === lead.events[i].notes[0] + 12 || e.notes[0] + 12 > 96));
  // Locks.
  const lockedId = lead.events[3].id;
  const withLock = h.generateMelody(lead, orig, { ...s, variation: 1, octave: 1 }, { lanes: [], events: { lead: [lockedId] } });
  check('melody: a locked note is untouched', isDeepStrictEqual(withLock.events.find((e) => e.id === lockedId), lead.events[3]));
  check('melody: a locked lane gives nothing', h.generateMelody(lead, orig, s, { lanes: ['lead'], events: {} }) === null);
  check('melody: not for the pad', h.generateMelody(h.factoryPattern(t, 'pad'), orig, s, locks) === null);
  // Scope: notes outside it are untouched.
  const scoped = h.generateMelody(lead, orig, { ...s, from: 64, to: 127 }, locks);
  const outside = (p) => p.events.filter((e) => e.step < 64 || e.step > 127);
  check('melody: outside its scope nothing changes', isDeepStrictEqual(outside(scoped), outside(lead)));
  // Chord-aware: changed pitches land on chord tones.
  const aware = h.generateMelody(lead, orig, { ...neutral, variation: 1, seed: 9 }, locks);
  const onChord = aware.events.every((e) => {
    const was = lead.events.find((x) => x.id === e.id);
    if (!was || isDeepStrictEqual(was.notes, e.notes)) return true;
    return e.notes.every((n) => h.triad(orig, h.chordAt(orig, Math.floor(e.step / 16))).includes(pc(n)));
  });
  check('melody: chord-aware moves land on chord tones', onChord);
}

console.log(`${failed ? 'FAILED' : 'ok'}: ${passed} harmony checks passed${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);
