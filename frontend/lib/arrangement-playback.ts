/**
 * Night 13: an arrangement compiled for the engine (docs/ARRANGEMENT_PLAYBACK.md).
 *
 * The one compiler between an arrangement document and the Rust cue player
 * (`engine-core/src/arrange.rs`). Live playback sends its output to the worklet; an
 * offline render (Night 14) and the MCP server will hand the same output to an engine
 * of their own. Nothing here touches the DOM, the worklet or the clock: the engine does
 * the timing, so there is one scheduler, in Rust.
 */
import { validate, SCENE_SLOTS, type Arrangement, type ArrangementEvent, type SceneSlot } from './arrangement';
import { sceneVector, SCENE_VECTOR_LENGTH } from './scenes';
import { FILL_STYLES, fillIndex, type FillLength, type FillStyle } from './fills';
import { sweepTarget } from './sweeps';
import type { Fill, TrackArrangement } from './types';
import { PARAMETERS, type StemSettings } from './contract';
import { compileLanes, factoryPattern, isFactoryRef, type LaneId, type ScenePatterns } from './patterns';

/** Numbers per cue (`CUE_WIDTH` in arrange.rs). */
export const CUE_WIDTH = 8;
/** Cue kinds (`arrange::cue`). */
export const CUE = { scene: 1, fill: 2, rise: 3, repeat: 4, sweep: 5 } as const;
/** The request ids and gesture tokens the player uses start here (`arrange::ID_BASE`). */
export const ARRANGEMENT_ID_BASE = 0xa000_0000;
/** Engine events (`scheduler::event`): started (`a` = length in steps), ended (`a` = why, `b` = last step). */
export const ARRANGEMENT_EVENT = { started: 70, ended: 71, sweepStarted: 72, sweepEnded: 73 } as const;
/** `a` of `ended`: 0 played to its end, else the engine's reason. */
export const ARRANGEMENT_END: Record<number, string> = {
  0: 'played to the end',
  2: 'stopped',
  3: 'the transport moved (Play, a seek, a scratch or a brake)',
  4: 'a track was loaded',
  5: 'Panic',
  6: 'a mix started',
};
/** What `arrangement_load` refuses with (`arrange::refusal`). */
export const ARRANGEMENT_LOAD_REFUSAL: Record<number, string> = {
  1: 'the engine refused the compiled arrangement',
  2: "the engine's track has no such fill",
  3: 'an arrangement is already playing',
  4: "its scenes' pattern lanes land too often to copy (more than 64 MiB)",
  5: 'a track or project was loaded while it was starting',
};

/** A scene mix as the engine is sent it: every scene parameter, every stem. */
export type PlaybackMix = { params: Record<string, number>; stems: Record<string, StemSettings> };
/** A scene slot: its mix, and the pattern lanes it sets, as a launch sets them. */
export type PlaybackScene = PlaybackMix & { patterns?: ScenePatterns };

/** What the deck is set to before step 0: the arrangement's start. */
export type PlaybackStart = {
  bpm: number;
  swing: number;
  loopBars: number;
  repeatDivision: 4 | 8 | 16;
  mix: PlaybackMix;
};

export type CompiledArrangement = {
  /** `CUE_WIDTH` numbers per cue, sorted by step. */
  cues: Float32Array;
  /** The four slots' scene vectors, full, sparse, build, drop. */
  scenes: Float32Array;
  /**
   * The lanes each slot sets, for `arrangement_load_lanes`: per slot, a count `n` then
   * `n` numbers of pattern payload (`compileLanes`), 0 for none. Empty when no slot an
   * event lands sets any, so the engine plays it exactly as before Night 17.
   */
  lanes: Float32Array;
  lengthSteps: number;
  start: PlaybackStart;
  /** Seconds from step 0 to the end, at the start tempo and swing (swing evens out per pair). */
  seconds: number;
  /** In plain English, what the compiler decided that the document didn't say. */
  notes: string[];
};

/** What the compiler reads from the app besides the document. */
export type PlaybackContext = {
  /** The track the engine has loaded, by id. */
  trackId: string;
  /** The mix as it is now: a missing start value plays as this. */
  live: PlaybackMix & { swing: number };
  /** The four scene slots, in `SCENE_SLOTS` order (the open session's), with their lanes. */
  scenes: readonly PlaybackScene[];
  /**
   * The track as arranged (before fills are added), for a slot that puts a lane back to
   * the track's own (`{ factory: true }`). Without it, no slot's lanes play.
   */
  track?: TrackArrangement;
  /** The bar fills the engine was sent, then the beat fills (`withFillStyles`). */
  fillStyles: readonly Fill[] | undefined;
  beatFills: readonly Fill[] | undefined;
  /** How many fills the engine's track has (`track.fills.length`, after `withFillStyles`). */
  fillCount: number;
};

export type CompileResult = { ok: true; compiled: CompiledArrangement } | { ok: false; reason: string };

const isStyle = (s: unknown): s is FillStyle => typeof s === 'string' && (FILL_STYLES as readonly string[]).includes(s);

/**
 * The start: the arrangement's `initial` where it has a value, the live mix where it
 * doesn't. **A missing mix id plays as the mix has it now** (the rule PARKING_LOT asked
 * Night 13 for): the performer hears what they were hearing, never a default they
 * didn't choose. Ids the app doesn't know are ignored. Both are counted in `notes`.
 */
export function playbackStart(a: Arrangement, live: PlaybackContext['live'], notes: string[]): PlaybackStart {
  const init = a.initial;
  const mix: PlaybackMix = { params: { ...live.params }, stems: {} };
  for (const [id, s] of Object.entries(live.stems)) mix.stems[id] = { ...s };
  if (!init) {
    notes.push('This arrangement has no start state: it starts from the mix as it is now.');
    return { bpm: a.bpm, swing: live.swing, loopBars: 0, repeatDivision: 8, mix };
  }
  let missing = 0;
  let unknown = 0;
  const params = (init.mix?.params ?? {}) as Record<string, unknown>;
  for (const id of Object.keys(mix.params)) {
    const v = params[id];
    if (typeof v === 'number' && Number.isFinite(v)) mix.params[id] = v;
    else missing += 1;
  }
  // The performance parameters (loop, echo throw) are the app's own, and no part of a mix.
  for (const id of Object.keys(params)) if (!(id in mix.params) && !PARAMETERS.some((p) => p.id === id)) unknown += 1;
  const stems = (init.mix?.stems ?? {}) as Record<string, Partial<StemSettings> | undefined>;
  for (const [id, settings] of Object.entries(mix.stems)) {
    const from = stems[id];
    if (!from) {
      missing += 1;
      continue;
    }
    for (const key of Object.keys(settings) as (keyof StemSettings)[]) {
      const v = from[key];
      if (typeof v === typeof settings[key]) (settings as Record<string, unknown>)[key] = v;
      else missing += 1;
    }
  }
  for (const id of Object.keys(stems)) if (!(id in mix.stems)) unknown += 1;
  if (missing) notes.push(`${missing} start setting${missing === 1 ? " wasn't" : "s weren't"} in the arrangement: ${missing === 1 ? 'it plays' : 'they play'} as the mix has ${missing === 1 ? 'it' : 'them'} now.`);
  if (unknown) notes.push(`${unknown} start setting${unknown === 1 ? '' : 's'} this app doesn't know ${unknown === 1 ? 'was' : 'were'} left out.`);
  const division = init.repeatDivision === 4 || init.repeatDivision === 16 ? init.repeatDivision : 8;
  return {
    bpm: init.bpm ?? a.bpm,
    swing: Number.isFinite(init.swing) ? init.swing : live.swing,
    loopBars: Number.isInteger(init.loopBars) && init.loopBars >= 0 ? init.loopBars : 0,
    repeatDivision: division,
    mix,
  };
}

/** Seconds a run of `steps` sixteenths takes at `bpm`: swing moves steps within a pair, never the pair. */
export const stepsToSeconds = (steps: number, bpm: number): number => (steps * 60) / bpm / 4;

/**
 * The lanes of the slots in `landed`, framed for `arrangement_load_lanes`: per slot, in
 * `SCENE_SLOTS` order, a count then that many numbers of `compileLanes` payload, 0 for a
 * slot that sets none or that nothing lands. Compiled as a launch compiles them
 * (`scenePayload` in workspace.ts): a factory marker is the track's own lane. Empty when
 * none sets any.
 */
export function slotLanes(slots: readonly PlaybackScene[], landed: ReadonlySet<SceneSlot>, track: TrackArrangement): Float32Array {
  const payloads = SCENE_SLOTS.map((s, i) => {
    const set = slots[i]?.patterns ?? {};
    const ids = Object.keys(set) as LaneId[];
    if (!landed.has(s) || ids.length === 0) return null;
    return compileLanes(ids.map((l) => {
      const v = set[l]!;
      return isFactoryRef(v) ? factoryPattern(track, l) : v;
    }));
  });
  if (payloads.every((p) => p === null)) return new Float32Array(0);
  const out = new Float32Array(payloads.reduce((n, p) => n + 1 + (p?.length ?? 0), 0));
  let k = 0;
  for (const p of payloads) {
    out[k++] = p?.length ?? 0;
    if (p) {
      out.set(p, k);
      k += p.length;
    }
  }
  return out;
}

/**
 * Compile `a` for the engine. Refused, in plain English, when it has conflicts, is for
 * another track, names a scene slot or a fill the session can't play.
 */
export function compileArrangement(a: Arrangement, ctx: PlaybackContext): CompileResult {
  if (a.track !== ctx.trackId) return { ok: false, reason: `This arrangement is for ${a.track}: load that track to play it.` };
  const conflicts = validate(a);
  if (conflicts.length) return { ok: false, reason: `Fix ${conflicts.length === 1 ? 'the conflict' : `the ${conflicts.length} conflicts`} first: ${conflicts[0]!.message}` };
  if (ctx.scenes.length !== SCENE_SLOTS.length) return { ok: false, reason: 'The session has no scene slots.' };
  const notes: string[] = [];
  const start = playbackStart(a, ctx.live, notes);

  // A fill with no style, and a Rise's fill (which records none), play the style the
  // take started with, when that was a style; else Classic. Random and Rotate draw at
  // play time, which would make the arrangement play differently each time.
  const startStyle = a.initial?.fill?.style;
  const fallback: FillStyle = isStyle(startStyle) ? startStyle : 'classic';
  const riseLength: FillLength = a.initial?.fill?.length === 'beat' ? 'beat' : 'bar';
  const hasBeats = Boolean(ctx.fillStyles?.length && ctx.beatFills?.length);
  if (!isStyle(startStyle) && a.events.some((e) => (e.kind === 'fill' && e.style === null) || (e.kind === 'rise' && e.withFill))) {
    notes.push(`Fills with no style, and a Rise's fill, play ${fallback === 'classic' ? 'Classic' : fallback}.`);
  }
  const indexFor = (style: FillStyle, length: FillLength): number | string => {
    if (ctx.fillCount === 0) return "this track has no fills";
    if (length === 'beat') {
      if (!hasBeats) return "this track's library has no beat fills";
      return ctx.fillStyles!.length + fillIndex(ctx.beatFills, style);
    }
    return fillIndex(ctx.fillStyles, style);
  };

  const slot = (s: SceneSlot) => SCENE_SLOTS.indexOf(s);
  const cues = new Float32Array(a.events.length * CUE_WIDTH);
  for (const [i, e] of a.events.entries()) {
    const at = i * CUE_WIDTH;
    const put = (...v: number[]) => cues.set(v, at);
    const where = `bar ${Math.floor(e.at / 16) + 1}`;
    switch (e.kind) {
      case 'scene':
        put(CUE.scene, e.at, slot(e.slot), e.crash ? 1 : 0);
        break;
      case 'fill': {
        const index = indexFor(isStyle(e.style) ? e.style : fallback, e.length);
        if (typeof index === 'string') return { ok: false, reason: `The fill at ${where} can't play: ${index}.` };
        put(CUE.fill, e.at, index, e.length === 'beat' ? 1 : 0, e.into ? slot(e.into) : -1, e.crash ? 1 : 0);
        break;
      }
      case 'rise': {
        let fill = -1;
        let length: FillLength = 'bar';
        if (e.withFill) {
          length = riseLength === 'beat' && hasBeats ? 'beat' : 'bar';
          const index = indexFor(fallback, length);
          if (typeof index === 'string') return { ok: false, reason: `The Rise at ${where} can't finish with a fill: ${index}.` };
          fill = index;
        }
        put(CUE.rise, e.at, slot(e.slot), e.bars, fill, e.crash ? 1 : 0, length === 'beat' ? 1 : 0);
        break;
      }
      case 'repeat':
        put(CUE.repeat, e.at, e.division, e.length);
        break;
      case 'sweep': {
        const target = sweepTarget(e.target);
        if (!target) return { ok: false, reason: `The sweep at ${where} moves ${e.target}, which this app doesn't know.` };
        put(CUE.sweep, e.at, target.slot, e.length, e.to, e.from === undefined ? 0 : 1, e.from ?? 0);
        break;
      }
    }
  }
  const scenes = new Float32Array(SCENE_SLOTS.length * SCENE_VECTOR_LENGTH);
  ctx.scenes.forEach((s, i) => scenes.set(sceneVector(s as Parameters<typeof sceneVector>[0]), i * SCENE_VECTOR_LENGTH));
  const landed = new Set<SceneSlot>();
  for (const e of a.events as ArrangementEvent[]) {
    if (e.kind === 'scene' || e.kind === 'rise') landed.add(e.slot);
    else if (e.kind === 'fill' && e.into) landed.add(e.into);
  }
  const withLanes = [...landed].filter((s) => Object.keys(ctx.scenes[slot(s)]?.patterns ?? {}).length > 0);
  const lanes = ctx.track ? slotLanes(ctx.scenes, landed, ctx.track) : new Float32Array(0);
  if (landed.size) {
    notes.push(
      withLanes.length && !ctx.track
        ? "Scenes play as this session's slots have them now, without their pattern changes."
        : "Scenes play as this session's slots have them now.",
    );
  }
  const lengthSteps = a.lengthBars * 16;
  return {
    ok: true,
    compiled: { cues, scenes, lanes, lengthSteps, start, seconds: stepsToSeconds(lengthSteps, start.bpm), notes },
  };
}
