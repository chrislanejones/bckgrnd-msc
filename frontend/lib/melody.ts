/**
 * Melodic variation (Night 16): one seeded candidate for the bass or the lead, with
 * pitch, worked out in the browser from the lane as it is now and the song's harmony.
 *
 * The PHP variation (`lib/variations.ts`) keeps every pitch, because until Night 16
 * no track recorded its harmony. This one may move pitches, so it needs the harmony,
 * and it runs here, in the shared runtime, so the static build, the desktop and phone
 * shells and the MCP all get the same notes from the same seed.
 *
 * For each bar of the scope, from the source (never from an earlier candidate):
 *
 * - **Density** 50% keeps the bar's note count. Below, the weakest notes go (off the
 *   beat first, then the quietest) down to one; above, notes are added on free
 *   eighths, beats first, up to eight. An empty bar stays empty: the arrangement's
 *   silences are deliberate.
 * - **Variation** is the chance each note's pitch moves: to the nearest other chord
 *   tone (chord-aware), or one or two scale steps (otherwise).
 * - **Octave** moves every note, folded back into the lane's range.
 * - **Scale lock** puts every pitch on the key's scale; off, a chromatic note in the
 *   source stays chromatic (new notes are always in the scale).
 * - The first note of each bar keeps its place, length and pitch class, and locked
 *   notes are never touched, as in Vary.
 *
 * The same source, settings and seed give the same notes, every time.
 */

import { mulberry32, newEventId, revise } from './editing';
import { chordAt, scalePitchClasses, triad, type Harmony } from './harmony';
import { STEPS, STEPS_PER_BAR, laneSpec, type LaneId, type Locks, type NoteEvent, type Pattern } from './patterns';

export const MELODY_GENERATOR = 'ui-melody-1';
export const MELODY_LANES: LaneId[] = ['bass', 'lead'];

export type MelodySettings = {
  /** 0..1; 0.5 keeps each bar's note count. */
  density: number;
  /** 0..1: the chance each note's pitch moves. */
  variation: number;
  /** -2..2 octaves. */
  octave: number;
  scaleLock: boolean;
  chordAware: boolean;
  seed: number;
  /** Song steps, inclusive; whole bars. */
  from: number;
  to: number;
};

export const DEFAULT_MELODY: Omit<MelodySettings, 'from' | 'to'> = {
  density: 0.55,
  variation: 0.25,
  octave: 0,
  scaleLock: true,
  chordAware: true,
  seed: 1,
};

const MAX_PER_BAR = 8;

/** Pitches with a pitch class in `pcs`, nearest `center` first. */
function nearest(pcs: number[], center: number, lo: number, hi: number): number[] {
  const out: number[] = [];
  for (let p = lo; p <= hi; p += 1) if (pcs.includes(((p % 12) + 12) % 12)) out.push(p);
  return out.sort((a, b) => Math.abs(a - center) - Math.abs(b - center) || a - b);
}

function fold(p: number, lo: number, hi: number): number {
  let q = p;
  while (q > hi) q -= 12;
  while (q < lo) q += 12;
  return q;
}

/** Snap down to the scale (a note between two steps takes the one below). */
function snap(p: number, scale: number[]): number {
  let q = p;
  while (!scale.includes(((q % 12) + 12) % 12)) q -= 1;
  return q;
}

/** How strong a step is in the bar: the downbeat, then beats, then eighths. */
const strength = (col: number) => (col === 0 ? 4 : col % 4 === 0 ? 3 : col % 2 === 0 ? 2 : 1);

/**
 * A melodic variation of `source` over `settings.from..to`, or null when there is
 * nothing it may change (the lane is locked, or not a melodic lane).
 * `harmony` is the song's; with none, chord-aware and scale lock fall back to the
 * pitch classes the lane already uses.
 */
export function generateMelody(source: Pattern, harmony: Harmony | null, settings: MelodySettings, locks: Locks): Pattern | null {
  const lane = source.lane;
  if (!MELODY_LANES.includes(lane) || locks.lanes.includes(lane)) return null;
  const [lo, hi] = laneSpec(lane).range ?? [0, 127];
  const locked = new Set(locks.events[lane] ?? []);
  const fallbackScale = [...new Set((source.events as NoteEvent[]).flatMap((e) => e.notes.map((n) => ((n % 12) + 12) % 12)))];
  const scale = harmony ? scalePitchClasses(harmony) : fallbackScale;
  const firstBar = Math.floor(settings.from / STEPS_PER_BAR);
  const lastBar = Math.floor(settings.to / STEPS_PER_BAR);
  const outside = source.events.filter((e) => e.step < firstBar * STEPS_PER_BAR || e.step > lastBar * STEPS_PER_BAR + STEPS_PER_BAR - 1);
  const result: NoteEvent[] = [];
  const taken = new Set(source.events.map((e) => e.id));
  const shift = Math.round(Math.max(-2, Math.min(2, settings.octave))) * 12;

  for (let bar = firstBar; bar <= lastBar; bar += 1) {
    const rand = mulberry32((settings.seed * 0x9e3779b1) ^ (bar * 0x85ebca6b) ^ (lane === 'bass' ? 0x1b : 0x2c));
    const start = bar * STEPS_PER_BAR;
    const end = start + STEPS_PER_BAR;
    const chordPcs = harmony ? triad(harmony, chordAt(harmony, bar)) : fallbackScale;
    let notes = (source.events as NoteEvent[])
      .filter((e) => e.step >= start && e.step < end)
      .map((e) => ({ ...e, notes: [...e.notes] }));
    if (notes.length === 0) continue;
    const anchorId = notes[0]!.id;
    const free = (e: NoteEvent) => e.id !== anchorId && !locked.has(e.id);

    // Density: thin out or fill in.
    const n = notes.length;
    const d = Math.max(0, Math.min(1, settings.density));
    const target =
      d <= 0.5 ? Math.round(1 + (n - 1) * (d / 0.5)) : Math.round(n + (Math.max(n, MAX_PER_BAR) - n) * ((d - 0.5) / 0.5));
    if (target < notes.length) {
      const removable = notes
        .filter(free)
        .map((e) => ({ e, w: strength(e.step - start) * 2 + e.vel + rand() * 0.5 }))
        .sort((a, b) => a.w - b.w);
      const drop = new Set(removable.slice(0, notes.length - target).map((x) => x.e.id));
      notes = notes.filter((e) => !drop.has(e.id));
    } else if (target > notes.length) {
      const sounding = (step: number) => [...notes, ...result].some((e) => e.step <= step && step < e.step + e.len);
      const slots = Array.from({ length: STEPS_PER_BAR / 2 }, (_, i) => start + i * 2)
        .filter((s) => !sounding(s))
        .map((s) => ({ s, w: strength(s - start) + rand() * 2.5 }))
        .sort((a, b) => b.w - a.w);
      const vel = notes.reduce((sum, e) => sum + e.vel, 0) / notes.length;
      for (const { s } of slots) {
        if (notes.length >= target) break;
        if (sounding(s)) continue;
        const prev = [...notes].filter((e) => e.step < s).sort((a, b) => b.step - a.step)[0] ?? notes[0]!;
        const nextOnset = Math.min(end, ...notes.filter((e) => e.step > s).map((e) => e.step));
        const len = Math.max(1, Math.min(2, nextOnset - s, STEPS - s));
        const pool = nearest(settings.chordAware ? chordPcs : scale, prev.notes[0]!, lo, hi).slice(0, 3);
        const pitch = pool[Math.floor(rand() * pool.length)] ?? prev.notes[0]!;
        const id = newEventId(source, taken);
        taken.add(id);
        notes.push({ id, step: s, len, vel: Math.round(Math.min(1, vel * 0.9) * 1000) / 1000, accent: false, notes: [pitch] });
        notes.sort((a, b) => a.step - b.step);
      }
    }

    // Variation: move pitches.
    const v = Math.max(0, Math.min(1, settings.variation));
    notes = notes.map((e) => {
      const roll = rand();
      const dir = rand() < 0.5 ? -1 : 1;
      const size = rand() < 0.7 ? 1 : 2;
      if (!free(e) || roll >= v) return e;
      const moved = e.notes.map((p) => {
        if (settings.chordAware) {
          const pool = nearest(chordPcs, p, lo, hi).filter((q) => q !== p);
          const side = pool.filter((q) => Math.sign(q - p) === dir);
          return (side[0] ?? pool[0]) ?? p;
        }
        const pool = nearest(scale, p, Math.max(lo, p - 7), Math.min(hi, p + 7)).filter((q) => Math.sign(q - p) === dir);
        return pool[size - 1] ?? pool[0] ?? p;
      });
      return { ...e, notes: [...new Set(moved)] };
    });

    // Octave and scale lock, on everything the generator may touch.
    notes = notes.map((e) => {
      if (locked.has(e.id)) return e;
      const out = e.notes.map((p) => {
        let q = shift ? fold(p + shift, lo, hi) : p;
        if (settings.scaleLock && scale.length) q = fold(snap(q, scale), lo, hi);
        return Math.max(0, Math.min(127, q));
      });
      return { ...e, notes: [...new Set(out)] };
    });
    result.push(...notes);
  }

  return revise(source, [...outside, ...result], {
    kind: 'melody',
    generator: MELODY_GENERATOR,
    seed: settings.seed,
    density: settings.density,
    variation: settings.variation,
    octave: settings.octave,
    scaleLock: settings.scaleLock,
    chordAware: settings.chordAware,
    scope: { from: settings.from, to: settings.to },
    sourceRevision: source.revision,
  });
}
