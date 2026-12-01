/**
 * The arrangement compiler (Night 13, docs/NIGHT13_SPEC.md): a working arrangement and
 * the project it plays against, turned into the flat cue program the engine's player
 * runs (`engine-core/src/arrangement.rs`). Pure: no React, no engine, no audio, so the
 * live host and the Night 14 offline renderer compile the same way.
 *
 * Deterministic: the same arrangement and context always give the same numbers. Every
 * refusal is plain English; nothing is guessed. An arrangement with conflicts, for
 * another track, or naming a scene or fill the project doesn't have, is refused whole.
 *
 * | Arrangement event | Cues |
 * |---|---|
 * | `scene` | `SCENE` at `at` |
 * | `fill` | `FILL` at `at` |
 * | `fill` with `into` | `FILL_INTO` at `at` (its scene lands on the next bar line) |
 * | `rise` | `RISE` at `at`; with Fill, `RISE_FILL` on its last bar (+12 for a beat fill) |
 * | `repeat` | `REPEAT_ON` at `at`, `REPEAT_OFF` at `at + length` |
 */

import { STEPS_PER_BAR, validate, type Arrangement, type ArrangementEvent, type SceneSlot } from './arrangement';
import { fixedDefault, SCENE_PARAMS, STEMS, type ParamId, type StemSettings } from './contract';
import { beatFillsLoad, FILL_STYLES, fillIndex, type FillStyle } from './fills';
import { sceneValues, type SceneMix } from './scenes';
import type { InitialState } from './recording';
import type { Fill, StemId } from './types';

/** The program's wire version (`arrangement::VERSION` in the engine). */
export const PROGRAM_VERSION = 1;
/** `engine-core/src/arrangement.rs`, `ID_BASE`: request ids are `ID_BASE + event * 4 + part`. */
export const ID_BASE = 0x40000000;
export const PART = { event: 0, fill: 1, scene: 2 } as const;
/** The most events an arrangement may have to play (`arrangement::MAX_EVENTS`). */
export const MAX_PLAY_EVENTS = 4096;

/** Cue kinds (`arrangement::cue`). */
export const CUE = { scene: 1, fill: 2, fillInto: 3, rise: 4, riseFill: 5, repeatOn: 6, repeatOff: 7 } as const;
export type CueKind = (typeof CUE)[keyof typeof CUE];
/** Order of cues on one step: a repeat lets go first, then holds, scenes, fills, Rises. */
const CUE_ORDER: Record<CueKind, number> = { 7: 0, 6: 1, 1: 2, 3: 3, 2: 3, 5: 3, 4: 4 };

/** What happens at the end: stop and restore (live), or keep the tails (a render). */
export type EndMode = 'stop' | 'tail';

/** One scene slot as the project holds it: its mix, and its lanes compiled (or none). */
export type SlotSource = { mix: SceneMix; lanes?: Float32Array | null };

export type PlaybackContext = {
  /** The track the engine has loaded. */
  track: string;
  /** The project's scene slots. */
  scenes: Partial<Record<SceneSlot, SlotSource>>;
  /** The loaded track's fills: its four bar styles, then its beat fills (`withFillStyles`). */
  fillStyles?: readonly Fill[];
  beatFills?: readonly Fill[];
  /** What an arrangement with no `initial` starts from: the live mix and swing. */
  live: { mix: SceneMix; swing: number };
  /** Each stem's default (the track's own level), for an id `initial` lacks. */
  stemDefaults: Record<StemId, StemSettings>;
  endMode?: EndMode;
};

/**
 * A compiled arrangement as the engine loads it (`Engine::arrangement_load`, then one
 * `arrangement_lanes` per cue with lanes): what the worklet and the offline renderer
 * both send. Here, not in engine.ts, so the compiler stays free of the browser host.
 */
export type ArrangementWire = {
  header: number[];
  cues: number[];
  vectors: number[];
  lanes: Array<{ cue: number; data: Float32Array }>;
};

/** One compiled cue, for the UI and the checks. */
export type CompiledCue = { at: number; kind: CueKind; eventId: string; requestId: number };

export type CompiledArrangement = {
  wire: ArrangementWire;
  lengthSteps: number;
  bpm: number;
  cues: CompiledCue[];
  /** Request id → the arrangement event it plays. */
  events: Map<number, string>;
  /** What the compile had to decide, in plain English (a missing `initial` id, say). */
  notes: string[];
};

export type Compiled = { ok: true; program: CompiledArrangement } | { ok: false; reason: string };

export const requestIdOf = (event: number, part: number) => ID_BASE + event * 4 + part;

const NAMES: Record<SceneSlot, string> = { full: 'Full', sparse: 'Sparse', build: 'Build', drop: 'Drop' };
const isStyle = (s: unknown): s is FillStyle => typeof s === 'string' && (FILL_STYLES as readonly string[]).includes(s);

/**
 * The initial mix from a take's `initial`: every scene parameter and stem it has, and
 * for any it lacks (or holds as something other than a finite number) the registry
 * default, named in `notes`.
 */
export function initialMix(initial: InitialState, stemDefaults: Record<StemId, StemSettings>, notes: string[]): SceneMix {
  const params = {} as Record<ParamId, number>;
  const missing: string[] = [];
  for (const id of SCENE_PARAMS) {
    const v = initial.mix?.params?.[id];
    if (typeof v === 'number' && Number.isFinite(v)) params[id] = v;
    else {
      params[id] = fixedDefault(id);
      missing.push(id);
    }
  }
  const stems = {} as Record<StemId, StemSettings>;
  for (const id of STEMS) {
    const s = initial.mix?.stems?.[id];
    const ok = s && Number.isFinite(s.volume) && Number.isFinite(s.send) && typeof s.muted === 'boolean' && typeof s.solo === 'boolean';
    if (ok) stems[id] = { volume: s.volume, send: s.send, muted: s.muted, solo: s.solo };
    else {
      stems[id] = { ...stemDefaults[id] };
      missing.push(`stem ${id}`);
    }
  }
  if (missing.length) {
    notes.push(`The starting state had no ${missing.join(', ')}: ${missing.length === 1 ? 'it starts' : 'they start'} from the default${missing.length === 1 ? '' : 's'}.`);
  }
  return { params, stems };
}

/**
 * Compile `a` to play against `ctx`. Refused, with the reason, when it has conflicts,
 * is for another track, is empty of time, or names a scene or fill that isn't there.
 */
export function compileArrangement(a: Arrangement, ctx: PlaybackContext): Compiled {
  const conflicts = validate(a);
  if (conflicts.length) {
    return { ok: false, reason: `This arrangement has ${conflicts.length === 1 ? 'a conflict' : `${conflicts.length} conflicts`} to fix first: ${conflicts[0]!.message}` };
  }
  if (a.track !== ctx.track) return { ok: false, reason: `This arrangement is for ${a.track}: load that track to play it.` };
  if (a.events.length > MAX_PLAY_EVENTS) return { ok: false, reason: `This arrangement has ${a.events.length} events; up to ${MAX_PLAY_EVENTS} can play.` };
  const notes: string[] = [];
  const lengthSteps = a.lengthBars * STEPS_PER_BAR;

  // Vector 0, the initial state.
  const initial = a.initial;
  if (!initial) notes.push('This arrangement has no starting state: it starts from the mix as it is now.');
  const startMix = initial ? initialMix(initial, ctx.stemDefaults, notes) : ctx.live.mix;
  const bpm = initial?.bpm ?? a.bpm;
  const swing = initial?.swing ?? ctx.live.swing;
  const loopBars = initial?.loopBars ?? 0;
  const division = initial?.repeatDivision ?? 8;
  const echo = initial?.mix?.params?.['performance.echoThrow'] === 1 ? 1 : 0;
  if (!(bpm >= 40 && bpm <= 200)) return { ok: false, reason: `Its tempo, ${bpm} BPM, is outside 40 to 200.` };
  if (!(swing >= 0 && swing <= 1)) return { ok: false, reason: 'Its swing is outside 0 to 1.' };
  if (![0, 1, 2, 4, 8, 16].includes(loopBars)) return { ok: false, reason: `Its loop of ${loopBars} bars isn't one the app plays.` };

  const vectors: number[] = [...sceneValues(startMix)];
  const slotVector = new Map<SceneSlot, number>();
  const lanesOf = new Map<SceneSlot, Float32Array | null>();
  const vectorFor = (slot: SceneSlot): number | string => {
    const known = slotVector.get(slot);
    if (known !== undefined) return known;
    const source = ctx.scenes[slot];
    if (!source) return `This project has no ${NAMES[slot]} scene.`;
    const index = vectors.length / 44;
    vectors.push(...sceneValues(source.mix));
    slotVector.set(slot, index);
    lanesOf.set(slot, source.lanes && source.lanes.length ? source.lanes : null);
    return index;
  };

  const styles = ctx.fillStyles;
  const beats = ctx.beatFills;
  const fillFor = (style: string | null, length: 'bar' | 'beat'): number | string => {
    const s: FillStyle = isStyle(style) ? style : 'classic';
    if (style !== null && !isStyle(style)) notes.push(`A fill's style "${style}" isn't one this app has: it plays Classic.`);
    if (length === 'beat') {
      if (!beatFillsLoad(styles, beats)) return "This track's library has no beat fills, and the arrangement has a beat fill.";
      return styles!.length + fillIndex(beats, s);
    }
    return fillIndex(styles, s);
  };

  type Raw = { at: number; kind: CueKind; event: number; vector: number; fill: number; length: 0 | 1; arg: number; accent: 0 | 1; lanes: Float32Array | null; eventId: string; requestId: number };
  const raw: Raw[] = [];
  const events = new Map<number, string>();
  const add = (e: ArrangementEvent, index: number, part: number, cue: Omit<Raw, 'event' | 'eventId' | 'requestId'>) => {
    const requestId = requestIdOf(index, part);
    events.set(requestId, e.id);
    raw.push({ ...cue, event: index, eventId: e.id, requestId });
  };
  const blank = { vector: 0, fill: 0, length: 0 as const, arg: 0, accent: 0 as const, lanes: null };

  for (const [index, e] of a.events.entries()) {
    switch (e.kind) {
      case 'scene': {
        const v = vectorFor(e.slot);
        if (typeof v === 'string') return { ok: false, reason: v };
        add(e, index, PART.event, { ...blank, at: e.at, kind: CUE.scene, vector: v, accent: e.crash ? 1 : 0, lanes: lanesOf.get(e.slot) ?? null });
        break;
      }
      case 'fill': {
        const f = fillFor(e.style, e.length);
        if (typeof f === 'string') return { ok: false, reason: f };
        const length = e.length === 'beat' ? 1 : 0;
        if (e.into) {
          const v = vectorFor(e.into);
          if (typeof v === 'string') return { ok: false, reason: v };
          add(e, index, PART.scene, { ...blank, at: e.at, kind: CUE.fillInto, vector: v, fill: f, length, accent: e.crash ? 1 : 0, lanes: lanesOf.get(e.into) ?? null });
          events.set(requestIdOf(index, PART.fill), e.id);
        } else {
          add(e, index, PART.fill, { ...blank, at: e.at, kind: CUE.fill, fill: f, length });
        }
        break;
      }
      case 'rise': {
        const v = vectorFor(e.slot);
        if (typeof v === 'string') return { ok: false, reason: v };
        add(e, index, PART.event, { ...blank, at: e.at, kind: CUE.rise, vector: v, arg: e.bars, accent: e.crash ? 1 : 0, lanes: lanesOf.get(e.slot) ?? null });
        if (e.withFill) {
          // The fill the live Rise + Fill would play: the Fill menu's style is not part
          // of a Rise event, so Classic, the bar's length.
          const f = fillFor(null, 'bar');
          if (typeof f === 'string') return { ok: false, reason: f };
          add(e, index, PART.fill, { ...blank, at: e.at + (e.bars - 1) * STEPS_PER_BAR, kind: CUE.riseFill, fill: f });
        }
        break;
      }
      case 'repeat': {
        add(e, index, PART.event, { ...blank, at: e.at, kind: CUE.repeatOn, arg: e.division });
        add(e, index, PART.event, { ...blank, at: e.at + e.length, kind: CUE.repeatOff });
        break;
      }
    }
  }
  raw.sort((x, y) => x.at - y.at || CUE_ORDER[x.kind] - CUE_ORDER[y.kind] || x.event - y.event);

  const endMode = ctx.endMode === 'tail' ? 1 : 0;
  const header = [PROGRAM_VERSION, lengthSteps, bpm, swing, loopBars, division, echo, endMode];
  const cues: number[] = [];
  const lanes: Array<{ cue: number; data: Float32Array }> = [];
  raw.forEach((c, i) => {
    cues.push(c.at, c.kind, c.event, c.vector, c.fill, c.length, c.arg, c.accent);
    if (c.lanes) lanes.push({ cue: i, data: c.lanes });
  });
  return {
    ok: true,
    program: {
      wire: { header, cues, vectors, lanes },
      lengthSteps,
      bpm,
      cues: raw.map((c) => ({ at: c.at, kind: c.kind, eventId: c.eventId, requestId: c.requestId })),
      events,
      notes,
    },
  };
}

/** `position` (steps from bar 1) as "bar 3 beat 2", or "—" when none. */
export function positionLabel(position: number): string {
  if (!(position >= 0)) return '—';
  const bar = Math.floor(position / STEPS_PER_BAR) + 1;
  const beat = Math.floor((position % STEPS_PER_BAR) / 4) + 1;
  return `${bar}.${beat}`;
}
