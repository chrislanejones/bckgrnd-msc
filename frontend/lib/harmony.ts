/**
 * Harmony (Night 16): a song's key, scale and chord progression, and the one rule
 * that moves notes when they change.
 *
 * A progression is a scale degree (1..7) per bar, 4 or 8 bars long; song bar `b`
 * plays chord `b mod length`. Every library track records its own progression in
 * `contracts/harmony.json`, so "the original harmony" is data, not a guess.
 *
 * Changing the harmony never adds a new playback path. It rewrites the note lanes
 * (bass, stab, lead, pad, arp) as ordinary pattern revisions, which the workspace
 * stages like any edit: the engine swaps them in at the next bar, releases any voice
 * whose note changed, and the arrangement player and the WAV export read the same
 * patterns. Leaving the harmony alone leaves every lane exactly as it was.
 *
 * The rule (`reharmonize`), for each pitch of each note:
 *
 * 1. Read it as a scale step of the harmony it was written in, plus an accidental
 *    (0, or +1 for a note between two scale steps).
 * 2. Move it by the change of the bar's chord, in scale steps. Each harmony's shift
 *    is measured from the track's **original** chord for that bar, folded to the
 *    nearest (-3..+3 steps), and the key's from the original key (-6..+5
 *    semitones). Shifts are differences of those, so changing A → B → C lands
 *    exactly where A → C does, and going back restores every in-scale note.
 * 3. Keep the accidental only when the bar's chord and the scale are unchanged (a
 *    plain change of key is a transposition); otherwise the note snaps into the new
 *    scale, so a changed bar is diatonic.
 * 4. A note starting on the last eighth of a bar that fits the next bar's chord
 *    better (a stab anticipating the change) follows the next bar.
 * 5. A note held across a bar line into a bar that moves differently is split at the
 *    bar line, so a held pad changes chord with the song. If another note already
 *    starts there, the held note stops at the bar line instead.
 * 6. A pitch pushed outside its lane's range (`contracts/patterns.json`) folds back
 *    by octaves; pitches in one event never double up.
 */

import registry from '../../contracts/harmony.json';
import {
  STEPS,
  STEPS_PER_BAR,
  factoryPattern,
  laneSpec,
  type LaneId,
  type NoteEvent,
  type Origin,
  type Pattern,
  type Patterns,
} from './patterns';
import type { Project } from './contract';
import type { TrackArrangement } from './types';

export type ScaleId = 'major' | 'minor';
export type Quality = 'maj' | 'min' | 'dim';
export type Harmony = { key: number; scale: ScaleId; bars: number; chords: number[] };

export const KEY_NAMES: string[] = registry.keys;
export const SCALE_IDS = Object.keys(registry.scales) as ScaleId[];
export const SCALE_LABEL = Object.fromEntries(SCALE_IDS.map((s) => [s, registry.scales[s].label])) as Record<ScaleId, string>;
export const LENGTHS: number[] = registry.lengths;
export const HARMONY_LANES = registry.noteLanes as LaneId[];
export type Preset = { id: string; name: string; major: number[]; minor: number[] };
export const PRESETS: Preset[] = registry.presets;
const BARS_IN_SONG = STEPS / STEPS_PER_BAR;

const steps = (s: ScaleId): number[] => registry.scales[s].steps;
export const quality = (s: ScaleId, degree: number): Quality => registry.scales[s].qualities[degree - 1] as Quality;

// ---- Names -----------------------------------------------------------------

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

/** `vi`, `IV`, `vii°`: case follows the chord's quality. */
export function roman(scale: ScaleId, degree: number): string {
  const q = quality(scale, degree);
  const r = ROMAN[degree - 1]!;
  return q === 'maj' ? r : q === 'min' ? r.toLowerCase() : `${r.toLowerCase()}°`;
}

/** The root's pitch class of a degree in a key. */
export const rootOf = (key: number, scale: ScaleId, degree: number) => (key + steps(scale)[degree - 1]!) % 12;

/** `Am`, `F`, `Bdim`. */
export function chordName(key: number, scale: ScaleId, degree: number): string {
  const q = quality(scale, degree);
  return `${KEY_NAMES[rootOf(key, scale, degree)]}${q === 'min' ? 'm' : q === 'dim' ? 'dim' : ''}`;
}

export const keyLabel = (h: Pick<Harmony, 'key' | 'scale'>) => `${KEY_NAMES[h.key]} ${h.scale}`;

/** One line for the clipboard: `A minor · Am | Am | F | Em (i i VI v)`. */
export function describe(h: Harmony): string {
  const names = h.chords.map((d) => chordName(h.key, h.scale, d)).join(' | ');
  const numerals = h.chords.map((d) => roman(h.scale, d)).join(' ');
  return `${keyLabel(h)} · ${names} (${numerals})`;
}

// ---- The track's own harmony -------------------------------------------------

const TRACKS = registry.tracks as Record<string, { key: number; scale: ScaleId; chords: number[] }>;

/** The progression a library track was written in, or null for a track with none recorded. */
export function originalHarmony(trackId: string): Harmony | null {
  const t = TRACKS[trackId];
  return t ? { key: t.key, scale: t.scale, bars: t.chords.length, chords: [...t.chords] } : null;
}

/** The chord (degree) song bar `bar` plays. */
export const chordAt = (h: Harmony, bar: number) => h.chords[((bar % h.bars) + h.bars) % h.bars]!;

/** Whether two harmonies sound the same in every bar of the song (length aside). */
export function sameChords(a: Harmony, b: Harmony): boolean {
  if (a.key !== b.key || a.scale !== b.scale) return false;
  for (let bar = 0; bar < BARS_IN_SONG; bar += 1) if (chordAt(a, bar) !== chordAt(b, bar)) return false;
  return true;
}

/** Whether two harmonies are the same record (length and every chord). */
export const sameHarmony = (a: Harmony, b: Harmony) =>
  a.key === b.key && a.scale === b.scale && a.bars === b.bars && a.chords.every((c, i) => c === b.chords[i]);

/** `h` at another length: 4 → 8 repeats the four bars, 8 → 4 keeps the first four. */
export function withLength(h: Harmony, bars: number): Harmony {
  return { ...h, bars, chords: Array.from({ length: bars }, (_, i) => h.chords[i % h.bars]!) };
}

/** A preset at the harmony's scale and length. */
export function withPreset(h: Harmony, preset: Preset): Harmony {
  return { ...h, chords: preset[h.scale].slice(0, h.bars) };
}

// ---- Reading -----------------------------------------------------------------

type Loose = Record<string, unknown>;
const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Read a project's `harmony` strictly (version 5): exactly `key` (0..11), `scale`,
 * `bars` (4 or 8) and `chords` (that many degrees, 1..7). Mirrors
 * `Harmony::read()` in PHP.
 */
export function readHarmony(raw: unknown): Harmony {
  const fail = (why: string): never => {
    throw new Error(`Harmony is malformed: ${why}`);
  };
  if (!isObj(raw)) fail('expected an object');
  const h = raw as Loose;
  const keys = Object.keys(h);
  if (keys.length !== 4 || !['key', 'scale', 'bars', 'chords'].every((k) => keys.includes(k))) {
    fail('must have exactly key, scale, bars and chords');
  }
  if (typeof h.key !== 'number' || !Number.isInteger(h.key) || h.key < 0 || h.key > 11) fail('key must be a whole number from 0 to 11');
  if (typeof h.scale !== 'string' || !SCALE_IDS.includes(h.scale as ScaleId)) fail(`scale must be one of ${SCALE_IDS.join(', ')}`);
  if (typeof h.bars !== 'number' || !LENGTHS.includes(h.bars)) fail(`bars must be one of ${LENGTHS.join(', ')}`);
  if (!Array.isArray(h.chords) || h.chords.length !== h.bars) fail('chords must hold one degree per bar');
  for (const c of h.chords as unknown[]) {
    if (typeof c !== 'number' || !Number.isInteger(c) || c < 1 || c > 7) fail('every chord must be a degree from 1 to 7');
  }
  return { key: h.key as number, scale: h.scale as ScaleId, bars: h.bars as number, chords: [...(h.chords as number[])] };
}

// ---- Moving notes ------------------------------------------------------------

/** Fold into -3..+3 scale steps. */
const near7 = (x: number) => ((((x + 3) % 7) + 7) % 7) - 3;
/** Fold into -6..+5 semitones. */
const near12 = (x: number) => ((((x + 6) % 12) + 12) % 12) - 6;

/** The tonic as a pitch near the original's, so a change of key moves notes the short way. */
const tonicOf = (h: Harmony, orig: Harmony) => orig.key + near12(h.key - orig.key);
/** Bar `bar`'s chord as a shift in scale steps from the original's chord there. */
const shiftOf = (h: Harmony, orig: Harmony, bar: number) => near7(chordAt(h, bar) - chordAt(orig, bar));

/** A pitch as (scale step, accidental) above `tonic`: accidental 0 or 1. */
function toStep(p: number, tonic: number, scale: ScaleId): [number, number] {
  const rel = p - tonic;
  const oct = Math.floor(rel / 12);
  const r = rel - oct * 12;
  const st = steps(scale);
  let i = 0;
  while (i < 6 && st[i + 1]! <= r) i += 1;
  return [oct * 7 + i, r - st[i]!];
}

function fromStep(step: number, acc: number, tonic: number, scale: ScaleId): number {
  const oct = Math.floor(step / 7);
  return tonic + oct * 12 + steps(scale)[step - oct * 7]! + acc;
}

/** How a bar moves: the same signature means the same mapping. */
type Move = { from: Harmony; to: Harmony; orig: Harmony };
const signature = (m: Move, bar: number) =>
  `${shiftOf(m.to, m.orig, bar) - shiftOf(m.from, m.orig, bar)}:${keepsAccidentals(m, bar) ? 1 : 0}:${tonicOf(m.to, m.orig) - tonicOf(m.from, m.orig)}`;
const keepsAccidentals = (m: Move, bar: number) => m.from.scale === m.to.scale && chordAt(m.from, bar) === chordAt(m.to, bar);

/** One pitch from `m.from` to `m.to` as song bar `bar` moves it. */
export function movePitch(p: number, bar: number, m: Move): number {
  const [step, acc] = toStep(p, tonicOf(m.from, m.orig), m.from.scale);
  const next = step + shiftOf(m.to, m.orig, bar) - shiftOf(m.from, m.orig, bar);
  return fromStep(next, keepsAccidentals(m, bar) ? acc : 0, tonicOf(m.to, m.orig), m.to.scale);
}

/** How many of `notes` are root, third or fifth of the chord `h` plays in `bar`. */
function fit(notes: number[], h: Harmony, orig: Harmony, bar: number): number {
  const tonic = tonicOf(h, orig);
  const root = chordAt(h, bar) - 1;
  let n = 0;
  for (const p of notes) {
    const rel = (((toStep(p, tonic, h.scale)[0] - root) % 7) + 7) % 7;
    if (rel === 0 || rel === 2 || rel === 4) n += 1;
  }
  return n;
}

/** The bar a note follows: its own, or the next one for an anticipation. */
function barOf(e: NoteEvent, m: Move): number {
  const bar = Math.floor(e.step / STEPS_PER_BAR);
  if (e.step % STEPS_PER_BAR < STEPS_PER_BAR - 2) return bar;
  const next = (bar + 1) % BARS_IN_SONG;
  if (signature(m, next) === signature(m, bar)) return bar;
  return fit(e.notes, m.from, m.orig, next) > fit(e.notes, m.from, m.orig, bar) ? next : bar;
}

function inRange(p: number, lo: number, hi: number, was: number): number {
  let q = p;
  // Fold only what this change pushed out; a note the track wrote outside stays.
  if (was >= lo && was <= hi) {
    while (q > hi) q -= 12;
    while (q < lo) q += 12;
  }
  while (q > 127) q -= 12;
  while (q < 0) q += 12;
  return q;
}

function movedNotes(notes: number[], bar: number, m: Move, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (const p of notes) {
    const q = inRange(movePitch(p, bar, m), lo, hi, p);
    if (!out.includes(q)) out.push(q);
  }
  return out;
}

/**
 * The events of a note lane moved from one harmony to another (the rule above).
 * Identity when nothing moves: `from` and `to` the same music returns `events` as
 * they are. Event ids are kept; a split's second half gets `<id>h<bar>`.
 */
export function moveEvents(lane: LaneId, events: NoteEvent[], m: Move): NoteEvent[] {
  if (sameChords(m.from, m.to)) return events.map((e) => ({ ...e, notes: [...e.notes] }));
  const [lo, hi] = laneSpec(lane).range ?? [0, 127];
  const starts = new Set(events.map((e) => e.step));
  const ids = new Set(events.map((e) => e.id));
  const out: NoteEvent[] = [];
  for (const e of events) {
    const bar = barOf(e, m);
    const end = e.step + e.len;
    // Where a held note crosses into a bar that moves differently, cut it there.
    const cuts: number[] = [];
    let sig = signature(m, bar);
    for (let b = Math.floor(e.step / STEPS_PER_BAR) + 1; b * STEPS_PER_BAR < end; b += 1) {
      const s = signature(m, b);
      if (s !== sig) {
        cuts.push(b * STEPS_PER_BAR);
        sig = s;
      }
    }
    const firstCut = cuts[0] ?? end;
    out.push({ ...e, len: firstCut - e.step, notes: movedNotes(e.notes, bar, m, lo, hi) });
    for (let i = 0; i < cuts.length; i += 1) {
      const at = cuts[i]!;
      if (starts.has(at)) break;
      let id = `${e.id}h${at / STEPS_PER_BAR}`.slice(0, 24);
      for (let k = 2; ids.has(id); k += 1) id = `${e.id.slice(0, 18)}h${at / STEPS_PER_BAR}x${k}`;
      ids.add(id);
      starts.add(at);
      const until = cuts[i + 1] ?? end;
      out.push({ id, step: at, len: until - at, vel: e.vel, accent: false, notes: movedNotes(e.notes, at / STEPS_PER_BAR, m, lo, hi) });
    }
  }
  return out.sort((a, b) => a.step - b.step);
}

/** Provenance of a lane the harmony wrote. `base` says what it was moved from. */
export type HarmonyOrigin = Origin & {
  kind: 'harmony';
  base: 'factory' | 'pattern';
  key: number;
  scale: ScaleId;
  bars: number;
  chords: number[];
};

const isHarmonyOrigin = (o: Origin | undefined): o is HarmonyOrigin => o?.kind === 'harmony';

/** Whether a lane is the factory lane moved to a harmony (so it can be worked out again from the factory, exactly). */
export const fromFactory = (p: Pattern | undefined) => !p || (isHarmonyOrigin(p.origin) && p.origin.base === 'factory');

/**
 * The lane changes that take the working patterns from harmony `current` to `next`:
 * a map of lane to its new pattern, or null for "back to the factory lane". Lanes
 * that would not change are left out, so an unchanged harmony is no change at all.
 *
 * A lane that is the factory's (or the factory moved by an earlier harmony) is worked
 * out from the factory each time, so it never wears down and the original harmony
 * brings the factory lane back exactly. A lane the user has edited is moved from the
 * harmony it was last moved to, or from `current`.
 */
export function harmonyChange(
  track: TrackArrangement,
  working: Patterns,
  current: Harmony,
  next: Harmony,
): Partial<Record<LaneId, Pattern | null>> {
  const orig = originalHarmony(track.id);
  if (!orig) return {};
  const out: Partial<Record<LaneId, Pattern | null>> = {};
  const backToOriginal = sameChords(next, orig);
  for (const lane of HARMONY_LANES) {
    const have = working[lane];
    let events: NoteEvent[];
    let base: 'factory' | 'pattern';
    if (fromFactory(have)) {
      if (backToOriginal) {
        if (have) out[lane] = null;
        continue;
      }
      base = 'factory';
      events = moveEvents(lane, factoryPattern(track, lane).events as NoteEvent[], { from: orig, to: next, orig });
    } else {
      const from = (isHarmonyOrigin(have!.origin) && harmonyOf(have!.origin)) || current;
      if (sameChords(from, next)) continue;
      base = 'pattern';
      events = moveEvents(lane, have!.events as NoteEvent[], { from, to: next, orig });
    }
    const was = have ?? factoryPattern(track, lane);
    // Nothing moved (an empty lane, say): no revision, so nothing is sent or saved.
    if (JSON.stringify(events) === JSON.stringify(was.events)) continue;
    out[lane] = {
      id: was.id.startsWith('factory-') ? `p-${lane}` : was.id,
      revision: was.revision + 1,
      lane,
      length: STEPS,
      events,
      origin: { kind: 'harmony', base, key: next.key, scale: next.scale, bars: next.bars, chords: [...next.chords] },
    };
  }
  return out;
}

/** The harmony a lane's origin says it was moved to, if it says so cleanly. */
function harmonyOf(o: HarmonyOrigin): Harmony | null {
  try {
    return readHarmony({ key: o.key, scale: o.scale, bars: o.bars, chords: o.chords });
  } catch {
    return null;
  }
}

/** The pitch classes of a degree's triad, for showing chord tones. */
export function triad(h: Pick<Harmony, 'key' | 'scale'>, degree: number): number[] {
  const st = steps(h.scale);
  return [0, 2, 4].map((k) => (h.key + st[(degree - 1 + k) % 7]!) % 12);
}

/** The scale's pitch classes. */
export const scalePitchClasses = (h: Pick<Harmony, 'key' | 'scale'>) => steps(h.scale).map((s) => (h.key + s) % 12);

/**
 * A project with its song moved to `next` (null = the track's own), exactly as the
 * chord editor does it: the note lanes as `harmonyChange` moves them, and the
 * `harmony` record set, or dropped when it is the track's own. For the shared
 * runtime (the MCP); the app goes through the workspace so the change is undoable.
 */
export function withHarmony(project: Project, track: TrackArrangement, next: Harmony | null): Project {
  const orig = originalHarmony(track.id);
  if (!orig) throw new Error(`Track ${track.id} records no harmony.`);
  if (project.trackId !== track.id) throw new Error('The project is for another track.');
  const target = next ? readHarmony(next) : orig;
  const change = harmonyChange(track, project.patterns, project.harmony ?? orig, target);
  const patterns: Patterns = { ...project.patterns };
  for (const lane of Object.keys(change) as LaneId[]) {
    const p = change[lane];
    if (p) patterns[lane] = p;
    else delete patterns[lane];
  }
  const ordered: Patterns = {};
  for (const lane of Object.keys(patterns).sort((a, b) => laneSpec(a as LaneId).engine - laneSpec(b as LaneId).engine) as LaneId[]) ordered[lane] = patterns[lane];
  const out: Project = { ...structuredClone(project), patterns: ordered };
  delete out.harmony;
  if (!sameHarmony(target, orig)) out.harmony = structuredClone(target);
  return out;
}

/**
 * A lane back as the track wrote it, in the song's harmony: null (the factory lane
 * itself) while the harmony is the track's own, otherwise the factory moved to it.
 * What "Reset lane" commits, so a reset never drops the song back to the old chords.
 */
export function factoryInHarmony(track: TrackArrangement, lane: LaneId, current: Patterns, harmony: Harmony | null): Pattern | null {
  const orig = originalHarmony(track.id);
  if (!orig || !harmony || sameChords(harmony, orig) || !HARMONY_LANES.includes(lane)) return null;
  const without: Patterns = { ...current };
  delete without[lane];
  return harmonyChange(track, without, orig, harmony)[lane] ?? null;
}
