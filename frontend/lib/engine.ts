import { verifyEngine } from './build-identity';
/**
 * Main-thread host for the Rust/WASM engine.
 *
 * The engine itself lives on the audio thread inside an `AudioWorkletProcessor`.
 * This module owns the `AudioContext`, loads the worklet module, fetches the wasm
 * binary, and translates the app's intent into the small message protocol the
 * processor understands.
 *
 * Two engines live inside the processor — deck A is live, deck B holds the cued
 * track — so a beat-matched auto-mix is a crossfade on the audio thread rather than
 * two `AudioContext`s fighting each other.
 */

import { usingStaticLibrary } from './api';
import type { TrackArrangement } from './types';
import { SCENE_PARAMS, STEMS, type ParamId } from './contract';
import { dynamicsVector, type Dynamics } from './dynamics';
import { level } from './loudness';
import { sidechainVector, type Sidechain } from './sidechain';

export type Deck = 'a' | 'b';

export type Telemetry = {
  /** Post-fader level per stem, 0..1, in stem order. */
  levels: Float32Array;
  /** Step index currently sounding, or -1 when stopped. */
  step: number;
  playing: boolean;
  /** Which deck is live. */
  deck: Deck;
  /** True while an auto-mix is crossfading. */
  mixing: boolean;
  /** Master output peak per channel since the last frame, linear (1 is full scale). */
  peak: [number, number];
  /** Some output sample since the last frame went past full scale. */
  clipped: boolean;
  /** The live deck's arrangement step (docs/ARRANGEMENT_PLAYBACK.md), -1 when none is playing. */
  arrangementStep: number;
  /**
   * The mix bus compressor's deepest gain reduction since the last frame, in dB (0 or
   * negative), or null while it is bypassed or before this worklet reported one. A meter
   * shows null as no reading, never as 0 dB.
   */
  dynamicsReduction: number | null;
  /** The kick sidechain's deepest gain reduction on a target, by the same rule. */
  sidechainReduction: number | null;
  /** The same over time (Night 44): the deepest in each equal part of the `seconds` this frame covers, or null. */
  sidechainDips: { db: Float32Array; seconds: number } | null;
  /** The loudest kick it heard, in dBFS after the fader (-160 for silence), or null. */
  sidechainKey: number | null;
  /**
   * Loudness of the output (Night 25): LUFS over 400 ms, over 3 s and since playback
   * started or Reset, and the highest true peak in dBTP over the same stretch. Null is no
   * reading: silence, or a window not filled yet.
   */
  loudness: { momentary: number | null; shortTerm: number | null; integrated: number | null; truePeak: number | null };
};

/** A stage's reading: NaN (it did not run) or a frame without the slot is no reading. */
const reading = (v: number | undefined): number | null => (v !== undefined && Number.isFinite(v) ? v : null);

/** The telemetry frame's index for the last transport command the worklet handled. */
const TELEMETRY_SERIAL = 15;

/** When a queued scene applies (docs/NIGHT3_PROTOCOL.md, Timing). */
export const SCENE_TIMING = { now: 0, beat: 1, bar: 2 } as const;
export type SceneTiming = (typeof SCENE_TIMING)[keyof typeof SCENE_TIMING];

/** Length of the engine's scene vector: 8 stems x 4 fields, then 12 effects. */
export const SCENE_VECTOR_LENGTH = 44;

/** Engine event kinds, the first number of each event. */
export const ENGINE_EVENT = {
  sceneQueued: 1,
  sceneApplied: 2,
  sceneCancelled: 3,
  sceneReplaced: 4,
  sceneRejected: 5,
  fillQueued: 11,
  fillStarted: 12,
  fillEnded: 13,
  fillCancelled: 14,
  fillRejected: 15,
  gestureExpired: 21,
  patternsQueued: 31,
  patternsApplied: 32,
  patternsCancelled: 33,
  patternsReplaced: 34,
  patternsRejected: 35,
  buildQueued: 41,
  buildApplied: 42,
  buildCancelled: 43,
  buildReplaced: 44,
  buildRejected: 45,
  buildStarted: 46,
  buildProgress: 47,
  fillLinked: 51,
  fillUnlinked: 52,
  accentFired: 53,
  /** Beat Repeat engaged on its grid line (docs/NIGHT10_PROTOCOL.md, Events). */
  repeatStarted: 61,
  /** That stutter ended, on any path; `b` is `REPEAT_ENDED`. */
  repeatEnded: 62,
} as const;

/** `b` of `repeatEnded`: why the stutter stopped. 0 and 1 mean what they do for `gestureExpired`. */
export const REPEAT_ENDED = {
  lease: 0,
  platter: 1,
  release: 2,
  releaseFx: 3,
  panic: 4,
  stop: 5,
  track: 6,
  endOfScore: 7,
} as const;

/**
 * A scene's accent (docs/NIGHT8_PROTOCOL.md): `crash` plays the transition crash once on
 * the onset the scene (a launch, a Fill into's scene, a Rise's landing) commits, during
 * playback. Never automatic. Where it is stored is the project format's business.
 */
export const SCENE_ACCENT = { none: 0, crash: 1 } as const;
export type SceneAccent = (typeof SCENE_ACCENT)[keyof typeof SCENE_ACCENT];

/** `b` of `accentFired`: silent under a solo, played, or merged with the Drop's crash. */
export const ACCENT_FIRED = { silent: 0, played: 1, merged: 2 } as const;

/** How many bars a timed build may rise over (docs/NIGHT7_PROTOCOL.md). */
export const BUILD_BARS = [2, 4, 8] as const;
export type BuildBars = (typeof BUILD_BARS)[number];

/**
 * What a fill ends on (docs/NIGHT8_PROTOCOL.md): 0 the next bar (Night 3), or a phrase
 * of 2, 4, 8 or 16 bars on the absolute grid, where the loop's wrap also counts.
 */
export const FILL_PHRASE_BARS = [0, 2, 4, 8, 16] as const;
export type FillPhrase = (typeof FILL_PHRASE_BARS)[number];
/**
 * A fill's length on the wire (Night 10, docs/NIGHT8_PROTOCOL.md): 0 the whole bar, 1
 * only its last beat (steps 12-15), the bar's first three beats playing the groove.
 */
export type FillLength = 0 | 1;

/**
 * `b` of the `fillRejected` and `sceneRejected` a refused Fill into posts: which part
 * was refused (0: the whole request, such as not playing).
 */
export const FILL_INTO_REJECTED_PART = { scene: 1, fill: 2, lanes: 3 } as const;

/** `b` of a `buildRejected` with reason `invalid`: which part was refused. */
export const BUILD_REJECTED_PART = { bars: 1, target: 2, land: 3, lanes: 4, fill: 5 } as const;

/** Why a request was cancelled or rejected. */
export const ENGINE_REASON = {
  invalid: 1,
  stopped: 2,
  transport: 3,
  track: 4,
  panic: 5,
  mixing: 6,
  notPlaying: 7,
  alreadyPlaying: 8,
  staleGeneration: 9,
  cancelledByUser: 10,
  /** A Rise's fill, cancelled or unlinked because its Rise was replaced (Night 8). */
  linked: 11,
} as const;

/** Held-gesture kinds (docs/NIGHT3_PROTOCOL.md, Gestures; Beat Repeat: NIGHT10_PROTOCOL.md). */
export const GESTURE_KIND = { echoThrow: 1, filterHold: 2, beatRepeat: 3 } as const;
export type GestureKind = (typeof GESTURE_KIND)[keyof typeof GESTURE_KIND];

/** Beat Repeat's division as a note value: 1/4, 1/8 (the default) or 1/16. */
export type RepeatDivision = 4 | 8 | 16;
export const REPEAT_DIVISIONS: readonly RepeatDivision[] = [4, 8, 16];
export const DEFAULT_REPEAT_DIVISION: RepeatDivision = 8;

/**
 * One outcome from the audio thread. What `a` and `b` mean depends on `kind`;
 * `requestId` is the gesture's token for `gestureExpired`:
 *
 * | kind | a | b |
 * |---|---|---|
 * | sceneQueued, fillQueued | predicted bar (1-based) | predicted step |
 * | sceneApplied | step it applied on (-1 for Now / stopped) | 0 |
 * | sceneCancelled, fillCancelled | reason (`ENGINE_REASON`) | 0 |
 * | sceneRejected, fillRejected | reason (`ENGINE_REASON`) | 0, or for a Fill into the part refused (`FILL_INTO_REJECTED_PART`) |
 * | sceneReplaced | request id that replaced it | 0 |
 * | fillStarted | step | 0 |
 * | fillEnded | step the track's drums resume on (-1 when cut short) | 0, or the reason it was cut short |
 * | gestureExpired | gesture kind (`GESTURE_KIND`) | 0 the lease ran out, 1 a brake, backspin or scratch ended a Beat Repeat |
 * | patternsQueued | predicted bar (1-based) | predicted step |
 * | patternsApplied | step it landed on (-1 off the grid: stopped, stop, panic, a jump) | 0 |
 * | patternsCancelled, patternsRejected | reason (`ENGINE_REASON`) | 0 |
 * | patternsReplaced | request id that replaced it | 0 |
 * | buildQueued | predicted bar it starts on (1-based) | predicted step |
 * | buildStarted | step it started on | bars |
 * | buildProgress | bar now playing, 2..bars | bars |
 * | buildApplied | step it ended on | 1 if the landing scene landed, else 0 |
 * | buildCancelled | reason (`ENGINE_REASON`) | 0 |
 * | buildReplaced | request id that replaced it (0: the idle deck's follower) | 0 |
 * | buildRejected | reason (`ENGINE_REASON`) | for `invalid`, the part (`BUILD_REJECTED_PART`) |
 * | fillLinked | id of the request the fill leads into | predicted landing step |
 * | fillUnlinked | reason (`ENGINE_REASON`) its partner went (10, or 11 for a replaced Rise) | 0 |
 * | accentFired | step the crash accent fired on (-1 for a Now launch) | `ACCENT_FIRED` |
 * | repeatStarted | step it engaged on | division (4, 8 or 16) |
 * | repeatEnded | step of the last onset (-1 if none since a seek or Play) | `REPEAT_ENDED` |
 *
 * For `repeatStarted` and `repeatEnded`, `requestId` is the Beat Repeat token held
 * longest when the stutter engaged; both events of one stutter carry the same one.
 *
 * `s` is the deck engine's onset serial when the event was raised: it never goes down
 * and is never reset (not by Stop or a track load), so it places an event in a take
 * where a step, which wraps and jumps, cannot. Between onsets it is the last onset's.
 *
 * A phrase fill's `fillQueued` names the bar it plays (the phrase's last), and comes
 * again if a loop change moves it (docs/NIGHT8_PROTOCOL.md).
 */
export type EngineEvent = {
  deck: Deck;
  kind: number;
  requestId: number;
  a: number;
  b: number;
  /** The onset serial at the event (docs/NIGHT3_PROTOCOL.md, Events). */
  s: number;
};

type WorkletMessage =
  | { type: 'telemetry'; frame: Float32Array }
  | { type: 'mixEnd'; deck: Deck }
  | { type: 'error'; command: string; message: string }
  | { type: 'sceneEvents'; deck: Deck; events: number[]; s: number[] }
  | { type: 'sceneCancelResult'; deck: Deck; requestId: number; cancelled: boolean }
  | { type: 'fillCancelResult'; deck: Deck; requestId: number; cancelled: boolean }
  | { type: 'patternsCancelResult'; deck: Deck; requestId: number; cancelled: boolean }
  | { type: 'buildCancelResult'; deck: Deck; requestId: number; cancelled: boolean }
  | { type: 'buildBase'; deck: Deck; requestId: number; values: number[] }
  | { type: 'sweeps'; deck: Deck; values: number[] }
  | { type: 'gestureBeginResult'; deck: Deck; token: number; accepted: boolean }
  | { type: 'arrangementResult'; deck: Deck; refused: number };

type Listener = (telemetry: Telemetry) => void;
type ErrorListener = (message: string) => void;
type StallListener = (stalled: boolean) => void;

/**
 * No telemetry for this long while playing, with the context still `running`: the
 * render thread has stopped calling `process`. Frames come every ~33 ms, so this is
 * some 45 missed frames, past any ordinary hiccup (PARKING_LOT.md, Night 12).
 */
export const STALL_MS = 1500;
const STALL_CHECK_MS = 250;
type SceneEventListener = (events: readonly EngineEvent[]) => void;
/** Where a running build has moved the live deck's base: 44 scene-vector values. */
export type BuildBaseListener = (requestId: number, values: readonly number[]) => void;
/** Where an arrangement's sweeps have moved `deck`: `[scene-vector slot, value]` pairs, flat. */
export type SweepListener = (deck: Deck, pairs: readonly number[]) => void;
/**
 * A scene-vector slot a mixer or effect setter wrote, and the value written: the slots
 * the engine's `touch` marks (`engine-core/src/build.rs`), told as the setter is called,
 * before the parameter queue sends it.
 */
export type SceneWriteListener = (slot: number, value: number) => void;

/** A stem field's scene-vector slot: 0 volume, 1 send, 2 muted, 3 solo. */
const stemSlot = (index: number, field: number) => 4 * index + field;
/** An effect's scene-vector slot, in `SCENE_PARAMS` order after the stems. */
const fxSlot = (id: ParamId) => 4 * STEMS.length + SCENE_PARAMS.indexOf(id);

// Stamped with the build, because the file names never change and a browser that
// had cached the old engine kept playing it after a rebuild.
const WASM_URL = `/wasm/bckgrnd_msc_engine_bg.wasm?v=${__BUILD_ID__}`;
const WORKLET_URL = `/build/engine-worklet.js?v=${__BUILD_ID__}`;

export class EngineHost {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private listeners = new Set<Listener>();
  private errorListeners = new Set<ErrorListener>();
  private sceneListeners = new Set<SceneEventListener>();
  private buildBaseListeners = new Set<BuildBaseListener>();
  private sweepListeners = new Set<SweepListener>();
  private sceneWriteListeners = new Set<SceneWriteListener>();
  /** `cancelScene` callers waiting on the worklet's answer, by request id. */
  private cancelWaiters = new Map<number, Array<(cancelled: boolean) => void>>();
  /** `cancelFill` callers, kept apart: scene and fill ids may coincide. */
  private fillCancelWaiters = new Map<number, Array<(cancelled: boolean) => void>>();
  private patternsCancelWaiters = new Map<number, Array<(cancelled: boolean) => void>>();
  private buildCancelWaiters = new Map<number, Array<(cancelled: boolean) => void>>();
  /** `gestureBegin` callers waiting to hear whether the engine took it, by token. */
  private gestureWaiters = new Map<number, Array<(accepted: boolean) => void>>();
  /** `playArrangement` callers, in the order their messages went (the port keeps it). */
  private arrangementWaiters: Array<(refused: number) => void> = [];

  /**
   * The most recent fault from the audio thread, if any.
   *
   * A throw inside `process()` is swallowed by the browser and the worklet's console
   * is unreachable from the page, so without this the only symptom of an engine fault
   * is silence. Kept as state as well as an event so a late subscriber — or a
   * component that mounted after the fault — can still show it.
   */
  private lastError: string | null = null;

  /** Latest telemetry, kept so a new subscriber is not left blank. */
  private telemetry: Telemetry = {
    levels: new Float32Array(8),
    step: -1,
    playing: false,
    deck: 'a',
    mixing: false,
    peak: [0, 0],
    clipped: false,
    arrangementStep: -1,
    dynamicsReduction: null,
    sidechainReduction: null,
    sidechainDips: null,
    sidechainKey: null,
    loudness: { momentary: null, shortTerm: null, integrated: null, truePeak: null },
  };

  private bootPromise: Promise<void> | null = null;

  /** The newest transport command's number (`transportCommand`); 0 before any. */
  private transportSerial = 0;

  private mixEndHandler: (() => void) | null = null;

  /** When the last telemetry frame arrived (stale ones too: the thread is alive). */
  private lastFrameAt = 0;
  private stalled = false;
  private stallTimer: ReturnType<typeof setInterval> | null = null;
  private stallListeners = new Set<StallListener>();

  /**
   * Boot the audio graph. Safe to call repeatedly; the work is done once.
   *
   * Must be called from a user gesture — an `AudioContext` created outside one
   * starts suspended, and a suspended context cannot run the processor.
   */
  async boot(): Promise<void> {
    this.bootPromise ??= this.create().catch(async (error) => { await this.close(); throw error; });
    return this.bootPromise;
  }

  private async create(): Promise<void> {
    // `AudioWorklet` is secure-context-only, and it is undefined — not merely
    // non-functional — over plain http on anything other than localhost. The page still
    // renders in that state, because the track library is just JSON, so the symptom is
    // "the UI works but there is no sound" with a TypeError from deep in here. Fail
    // with the actual cause and the way out instead.
    if (typeof AudioWorklet === 'undefined') {
      throw new Error(
        location.protocol === 'http:' && !/^(localhost|127\.|\[::1\])/.test(location.hostname)
          ? `AudioWorklet needs a secure context, and http://${location.hostname} is not one. ` +
              `Open http://localhost:${location.port} instead, or serve the app over HTTPS.`
          : 'This browser does not support AudioWorklet, which the audio engine requires.',
      );
    }

    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    ctx.onstatechange = () => {
      if (ctx.state !== 'running' && this.telemetry.playing) {
        this.lastError = 'Audio is interrupted. Check the output device, then Resume Audio.';
        for (const listener of this.errorListeners) listener(this.lastError);
      }
    };

    // `fetch` exists here even though it does not in the worklet, so the binary is
    // pulled down on this thread and handed over as bytes.
    const response = await fetch(WASM_URL);
    if (!response.ok) {
      throw new Error(`could not load the audio engine: ${response.status} ${WASM_URL}`);
    }
    const wasm = await response.arrayBuffer();
    const manifest = await verifyEngine(wasm);
    const worklet = await fetch(WORKLET_URL);
    if (!worklet.ok) throw new Error('Worklet asset missing. Reload the complete app build.');
    const digest = await crypto.subtle.digest('SHA-256', await worklet.arrayBuffer());
    if ([...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('') !== manifest.worklet) throw new Error('Worklet does not match this build. Reload the complete app.');
    await ctx.audioWorklet.addModule(WORKLET_URL);

    const node = new AudioWorkletNode(ctx, 'bckgrnd-msc-engine', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    node.port.onmessage = (event: MessageEvent<WorkletMessage>) => this.onMessage(event.data);
    node.connect(ctx.destination);
    this.node = node;
    this.lastFrameAt = performance.now();
    this.stallTimer = setInterval(() => this.checkStall(), STALL_CHECK_MS);

    // The processor needs the context's real rate, which it also knows as a global;
    // passing it explicitly keeps the two from disagreeing after a device change.
    // `send`, not `post`: `post` flushes the coalesced parameters first, which would
    // put every value moved before the first Play (and a pattern edit made then)
    // ahead of `init` and the track loads, where the worklet drops or refuses them.
    this.send({ type: 'init', wasm, sampleRate: ctx.sampleRate }, [wasm]);

    // Then everything the app said before there was anything to say it to, in order,
    // and only after that the latest value of every parameter moved since: a replayed
    // `track` load resets the faders, sends and tempo, so parameters sent first would
    // be overwritten by it. `send`, not `post`, so nothing is flushed in between.
    const queued = this.pending;
    this.pending = [];
    for (const item of queued) this.send(item.message, item.transfer);
    this.flushParams();
  }

  /**
   * Whether the worklet exists. Until the first Play there is none, so requests that
   * wait on an answer from the audio thread (a scene's `applied`) would sit in the
   * pre-boot queue; the UI applies those through the plain setters instead.
   */
  get booted(): boolean {
    return this.node !== null;
  }

  private onMessage(message: WorkletMessage): void {
    if (message.type === 'error') {
      this.lastError = `${message.command}: ${message.message}`;
      for (const listener of this.errorListeners) listener(this.lastError);
      return;
    }
    if (message.type === 'telemetry') {
      this.lastFrameAt = performance.now();
      if (this.stalled) this.setStalled(false);
      const f = message.frame;
      // Measured before the worklet handled the newest transport command: stale.
      // The next frame, after it, follows within a block or two. (`[15]` is absent
      // from a worklet older than this host: accepted, as before.)
      if (f.length > TELEMETRY_SERIAL && f[TELEMETRY_SERIAL]! < this.transportSerial) return;
      this.telemetry = {
        levels: f.slice(0, 8),
        step: f[8],
        playing: f[9] === 1,
        deck: f[10] === 0 ? 'a' : 'b',
        mixing: f[11] === 1,
        peak: [f[12] ?? 0, f[13] ?? 0],
        clipped: f[14] === 1,
        arrangementStep: f[16] ?? -1,
        dynamicsReduction: reading(f[17]),
        sidechainReduction: reading(f[18]),
        sidechainDips: f.length > 28 && f.subarray(24, 28).every(Number.isFinite) ? { db: f.slice(24, 28), seconds: f[28]! } : null,
        sidechainKey: reading(f[19]),
        loudness: { momentary: level(f[20]), shortTerm: level(f[21]), integrated: level(f[22]), truePeak: level(f[23]) },
      };
      for (const listener of this.listeners) listener(this.telemetry);
      return;
    }
    if (message.type === 'arrangementResult') {
      this.arrangementWaiters.shift()?.(message.refused);
      return;
    }
    if (message.type === 'mixEnd') {
      this.mixEndHandler?.();
      return;
    }
    if (message.type === 'sceneEvents') {
      const raw = message.events;
      const events: EngineEvent[] = [];
      for (let k = 0; k + 3 < raw.length; k += 4) {
        events.push({
          deck: message.deck,
          kind: raw[k],
          requestId: raw[k + 1],
          a: raw[k + 2],
          b: raw[k + 3],
          s: message.s[k / 4],
        });
      }
      if (events.length > 0) for (const listener of this.sceneListeners) listener(events);
      return;
    }
    if (message.type === 'sceneCancelResult') {
      settle(this.cancelWaiters, message.requestId, message.cancelled);
      return;
    }
    if (message.type === 'fillCancelResult') {
      settle(this.fillCancelWaiters, message.requestId, message.cancelled);
      return;
    }
    if (message.type === 'patternsCancelResult') {
      settle(this.patternsCancelWaiters, message.requestId, message.cancelled);
      return;
    }
    if (message.type === 'buildCancelResult') {
      settle(this.buildCancelWaiters, message.requestId, message.cancelled);
      return;
    }
    if (message.type === 'buildBase') {
      for (const listener of this.buildBaseListeners) listener(message.requestId, message.values);
      return;
    }
    if (message.type === 'sweeps') {
      for (const listener of this.sweepListeners) listener(message.deck, message.values);
      return;
    }
    if (message.type === 'gestureBeginResult') {
      settle(this.gestureWaiters, message.token, message.accepted);
    }
  }

  /**
   * Messages sent before the worklet existed, replayed once it does.
   *
   * `boot()` needs a user gesture, but the app loads the opening track as soon as the
   * library arrives — well before anyone has clicked. Those posts used to go to
   * `this.node?`, which is null until boot, so they were dropped on the floor without
   * a word: deck A came up with no track loaded, play produced silence, and the app
   * only made a sound once you picked a *second* track, by which point booting had
   * happened and the load actually landed.
   */
  private pending: Array<{ message: unknown; transfer: Transferable[] }> = [];

  /**
   * Parameter changes waiting for the next frame, keyed by parameter. Of several
   * changes to one parameter within a frame only the last is sent: a fast drag or a
   * held arrow key produces far more values than the audio thread can use, and every
   * message is work in the worklet's message handler.
   */
  private queued = new Map<string, Record<string, unknown>>();
  private flushScheduled = false;

  /** The last message actually sent for each parameter, for diagnostics and tests. */
  private sent: Record<string, unknown> = {};

  private postParam(key: string, message: Record<string, unknown>): void {
    this.queued.set(key, message);
    if (this.flushScheduled || !this.node) return;
    this.flushScheduled = true;
    const flush = () => {
      this.flushScheduled = false;
      this.flushParams();
    };
    // A frame, while the page is visible; a timer when it is hidden, where frames stop.
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      requestAnimationFrame(flush);
    } else {
      setTimeout(flush, 16);
    }
  }

  private flushParams(): void {
    if (this.queued.size === 0) return;
    const messages = [...this.queued.entries()];
    this.queued.clear();
    for (const [key, message] of messages) {
      this.sent[key] = message;
      this.send(message, []);
    }
  }

  /** The last message sent for each parameter, after coalescing. */
  get lastSent(): Readonly<Record<string, unknown>> {
    return this.sent;
  }

  private post(message: unknown, transfer: Transferable[] = []): void {
    // Anything not coalesced goes after every parameter change made before it, so
    // order is kept: a fader moved and then a mix started arrive in that order.
    this.flushParams();
    this.send(message, transfer);
  }

  private send(message: unknown, transfer: Transferable[]): void {
    const node = this.node;
    if (!node) {
      // Bounded, so a page that never gets its gesture cannot grow this without end.
      // Far more than the handful of messages a cold start actually queues.
      if (this.pending.length < 256) this.pending.push({ message, transfer });
      return;
    }
    node.port.postMessage(message, transfer);
  }

  /**
   * Everything needed to work out why there is no sound.
   *
   * The browser test suite taps the worklet with an `AnalyserNode` and connects the node
   * to a muted sink, because a headless environment has no output device. That proves the
   * engine emits correct samples; it proves nothing about whether those samples reach a
   * speaker. This report separates "the engine is not running" from "the engine is
   * running and the signal is going somewhere else".
   */
  private async buildDiagnostic(): Promise<Record<string, unknown>> {
  const report: Record<string, unknown> = {
    secureContext: typeof isSecureContext !== 'undefined' ? isSecureContext : null,
    hasAudioWorkletApi: typeof AudioWorklet !== 'undefined',
    staticBuild: usingStaticLibrary(),
    booted: this.node !== null,
  };

  // A throwaway context reports what the browser will actually hand out.
  try {
    const probe = new AudioContext();
    report.contextState = probe.state;
    report.sampleRate = probe.sampleRate;
    report.baseLatency = probe.baseLatency;
    report.outputLatency = probe.outputLatency;
    report.audioWorkletAvailable = Boolean(probe.audioWorklet);
    // An AudioContext created without a user gesture lands suspended, which is the
    // single most common cause of "it works in tests but I hear nothing".
    report.resumeWithoutGesture = await (async () => {
      try {
        if (probe.state === 'suspended') await probe.resume();
        return probe.state;
      } catch (e) {
        return `refused: ${(e as Error).message}`;
      }
    })();
    await probe.close();
  } catch (e) {
    report.contextError = (e as Error).message;
  }

  try {
    await this.boot();
    report.bootedAfterProbe = true;
    report.ctxState = this.ctx?.state ?? null;
    report.ctxRate = this.ctx?.sampleRate ?? null;
  } catch (e) {
    report.bootError = (e as Error).message;
  }

  const t = this.current;
  report.playing = t.playing;
  report.step = t.step;
  report.meters = Array.from(t.levels).map((v) => +v.toFixed(4));
  report.lastError = this.lastError;

  return report;
}

/** Subscribe to meter/playhead updates. Returns an unsubscribe function. */
  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.telemetry);
    return () => this.listeners.delete(listener);
  }

  /**
   * Whether the audio thread has stopped answering while playing: no telemetry for
   * `STALL_MS` with the context still `running`. `onstatechange` covers a context that
   * leaves `running`; this covers the render thread stalling inside it, which otherwise
   * freezes the meters and playhead with no word. Cleared by the next frame. A hidden
   * tab is not watched (its timers are throttled).
   */
  private checkStall(): void {
    const now = performance.now();
    if (typeof document !== 'undefined' && document.hidden) {
      this.lastFrameAt = now;
      return;
    }
    if (this.stalled || !this.telemetry.playing || this.ctx?.state !== 'running') {
      if (this.ctx?.state !== 'running') this.lastFrameAt = now;
      return;
    }
    if (now - this.lastFrameAt > STALL_MS) this.setStalled(true);
  }

  private setStalled(stalled: boolean): void {
    this.stalled = stalled;
    for (const listener of this.stallListeners) listener(stalled);
  }

  /** Subscribe to stall changes (`checkStall`). Called now with the current state. */
  onStall(listener: StallListener): () => void {
    this.stallListeners.add(listener);
    listener(this.stalled);
    return () => this.stallListeners.delete(listener);
  }

  get isStalled(): boolean {
    return this.stalled;
  }

  /** Subscribe to audio-thread faults. Returns an unsubscribe function. */
  onError(listener: ErrorListener): () => void {
    this.errorListeners.add(listener);
    if (this.lastError) listener(this.lastError);
    return () => this.errorListeners.delete(listener);
  }

  get error(): string | null {
    return this.lastError;
  }

  clearError(): void {
    this.lastError = null;
  }

  get current(): Telemetry {
    return this.telemetry;
  }

  async resume(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') throw new Error('The audio device closed. Save the project and reload to reconnect it.');
    if (ctx.state !== 'running') {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try { await Promise.race([ctx.resume(), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Audio could not resume. Check the output device and try Resume Audio.')), 4000); })]); }
      finally { clearTimeout(timer); }
    }
    if (ctx.state !== 'running') throw new Error('Audio remains suspended. Check the output device and try Resume Audio.');
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  async close(): Promise<void> {
    for (const map of [this.cancelWaiters, this.fillCancelWaiters, this.patternsCancelWaiters, this.buildCancelWaiters, this.gestureWaiters]) {
      for (const waiting of map.values()) for (const resolve of waiting) resolve(false);
      map.clear();
    }
    if (this.stallTimer) clearInterval(this.stallTimer);
    this.stallTimer = null;
    if (this.stalled) this.setStalled(false);
    this.node?.disconnect();
    this.node = null;
    if (this.ctx) this.ctx.onstatechange = null;
    if (this.ctx?.state !== 'closed') await this.ctx?.close();
    this.ctx = null;
    this.bootPromise = null;
    // A new worklet counts its transport commands from 0 again.
    this.transportSerial = 0;
  }

  // -- Transport ------------------------------------------------------------

  async play(deck: Deck = 'a'): Promise<void> {
    await this.boot();
    await this.resume();
    this.post({ type: 'transport', deck, action: 'play', serial: this.transportCommand() });
  }

  stop(deck: Deck = 'a'): void {
    this.post({ type: 'transport', deck, action: 'stop', serial: this.transportCommand() });
  }

  /**
   * Play a compiled arrangement on `deck` from its step 0 (docs/ARRANGEMENT_PLAYBACK.md).
   * Send the start (tempo, swing, loop, repeat division, mix) first. Resolves 0 when it
   * plays, otherwise the engine's refusal (`ARRANGEMENT_LOAD_REFUSAL`). Its events,
   * `arrangement started` (70) and `ended` (71), and those of the requests it makes (ids
   * from `ARRANGEMENT_ID_BASE`), arrive through `onSceneEvents`.
   */
  async playArrangement(deck: Deck, compiled: { cues: Float32Array; scenes: Float32Array; lanes?: Float32Array; lengthSteps: number }, generation?: number): Promise<number> {
    await this.boot();
    await this.resume();
    return new Promise((resolve) => {
      this.arrangementWaiters.push(resolve);
      this.post({
        type: 'arrangement',
        deck,
        cues: compiled.cues,
        scenes: compiled.scenes,
        ...(compiled.lanes?.length ? { lanes: compiled.lanes } : {}),
        length: compiled.lengthSteps,
        ...(generation === undefined ? {} : { generation }),
        serial: this.transportCommand(),
      });
    });
  }

  /**
   * Number a command that changes whether the transport plays (Play, Stop, Panic, Cue,
   * a mix). The worklet echoes the last number it handled in every telemetry frame,
   * and a frame older than the newest such command is dropped: it was measured before
   * the command, so its `playing` is stale. Without this, a frame posted just before
   * Panic and read just after it said "playing" again, and stayed so if the audio
   * thread then stalled (Night 12, PARKING_LOT.md).
   */
  private transportCommand(): number {
    this.transportSerial += 1;
    return this.transportSerial;
  }

  // -- Track ----------------------------------------------------------------

  /**
   * Load an arranged track into a deck. The idle deck should stay silent.
   *
   * `generation` is the UI's counter for that deck's loaded track. Scene requests
   * carry the generation they were made for, and the worklet refuses one whose deck
   * has since loaded something else. Left out, the deck keeps its previous number.
   */
  loadTrack(deck: Deck, arrangement: TrackArrangement, generation?: number): void {
    this.post({
      type: 'track',
      deck,
      json: JSON.stringify(arrangement),
      ...(generation === undefined ? {} : { generation }),
    });
  }

  /**
   * Begin a beat-matched crossfade from the live deck to `deck`.
   *
   * `onEnd` fires once the handover completes, at which point `deck` is live.
   */
  mix(
    deck: Deck,
    arrangement: TrackArrangement,
    bpm: number,
    swing: number,
    onEnd: () => void,
    generation?: number,
  ): void {
    this.mixEndHandler = onEnd;
    this.post({
      type: 'mix',
      serial: this.transportCommand(),
      deck,
      bpm,
      swing,
      json: JSON.stringify(arrangement),
      ...(generation === undefined ? {} : { generation }),
    });
  }

  // -- Scenes ---------------------------------------------------------------

  /**
   * Ask the live deck to apply a scene (docs/NIGHT3_PROTOCOL.md).
   *
   * `values` is the 44-value scene vector, copied here, so changing the source after
   * the call changes nothing. `generation` is the live deck's track generation as
   * the UI knows it. The outcome arrives through `onSceneEvents`: `queued` (with the
   * bar), then `applied`, or `rejected`, `cancelled` or `replaced`. Only `applied`
   * means the scene is now the mix.
   */
  queueScene(
    requestId: number,
    timing: SceneTiming,
    values: ArrayLike<number>,
    generation: number,
    patterns?: { requestId: number; data: Float32Array },
    accent: SceneAccent = SCENE_ACCENT.none,
  ): void {
    this.post({
      type: 'scene',
      requestId,
      generation,
      timing,
      values: Array.from(values),
      ...(patterns ? { patterns: patterns.data, patternsId: patterns.requestId } : {}),
      ...(accent ? { accent } : {}),
    });
  }

  // -- Patterns (docs/NIGHT4_PROTOCOL.md) ----------------------------------

  /**
   * Stage a pattern revision on the live deck. `data` is the compiled payload
   * (`compileLanes`), holding every lane the revision sets. Coalesced like a
   * parameter: of several revisions posted before the next frame (or before the
   * engine has booted) only the latest is sent, which is what "latest wins" means
   * anyway. Outcomes arrive through `onSceneEvents` as kinds 31-35.
   */
  queuePatterns(requestId: number, timing: SceneTiming, data: Float32Array, generation: number): void {
    this.postParam('patterns', { type: 'patterns', requestId, generation, timing, data });
  }

  /** Withdraw a pending revision. Resolves true when it was still pending. */
  cancelPatterns(requestId: number): Promise<boolean> {
    return this.ask(this.patternsCancelWaiters, requestId, { type: 'cancelPatterns', requestId });
  }

  /**
   * Withdraw a queued scene. Resolves true when it was still pending (a `cancelled`
   * event follows), false when it was not: already applied, replaced, or unknown.
   */
  cancelScene(requestId: number): Promise<boolean> {
    return this.ask(this.cancelWaiters, requestId, { type: 'cancelScene', requestId });
  }

  // -- Timed builds (docs/NIGHT7_PROTOCOL.md) ------------------------------

  /**
   * Ask the live deck to rise from its current mix to `target` over `bars` bars,
   * starting on the next bar line, and optionally commit `land` (a whole scene) on the
   * bar line where it ends. Both are 44-value scene vectors, copied here. Outcomes
   * arrive through `onSceneEvents`: `buildQueued`, `buildStarted`, `buildProgress` once
   * per bar from bar 2, then `buildApplied`; or `buildRejected`, `buildCancelled` or
   * `buildReplaced`. Only `buildApplied` means the target (and the landing) is the mix.
   *
   * `patterns` are the lanes the build sets, compiled, as for `queueScene`: they commit
   * on the build's end onset, after the landing and before that step's notes, and are
   * withdrawn (kinds 31-35) if the build is cancelled, rejected or replaced.
   *
   * `extra.fill` (Rise + Fill, docs/NIGHT8_PROTOCOL.md) finishes it with fill `index`,
   * under its own request id, on the build's last bar; the landing still commits on the
   * next downbeat. One transaction: a refusal of either part refuses both (`fillRejected`
   * and `buildRejected`, part `BUILD_REJECTED_PART.fill` for the fill), a cancel of
   * either (`cancelBuild` or `cancelFill`) ends both, and a replaced build takes its
   * waiting fill along (`fillCancelled`, `ENGINE_REASON.linked`). The fill reports
   * `fillQueued`, `fillLinked` (`a` = this build), then `fillStarted` and `fillEnded`.
   * `fill.length` 1 plays only the last bar's last beat (Night 10).
   */
  queueBuild(
    requestId: number,
    bars: BuildBars,
    target: ArrayLike<number>,
    generation: number,
    land?: ArrayLike<number>,
    patterns?: { requestId: number; data: Float32Array },
    extra: { fill?: { requestId: number; index: number; length?: FillLength }; accent?: SceneAccent } = {},
  ): void {
    const { fill, accent = SCENE_ACCENT.none } = extra;
    this.post({
      type: 'build',
      requestId,
      generation,
      bars,
      target: Array.from(target),
      ...(land ? { land: Array.from(land) } : {}),
      ...(patterns ? { patterns: patterns.data, patternsId: patterns.requestId } : {}),
      ...(fill ? { fillId: fill.requestId, fillIndex: fill.index, ...(fill.length ? { fillLength: fill.length } : {}) } : {}),
      ...(accent ? { accent } : {}),
    });
  }

  /**
   * Cancel a queued or running build. Resolves true when it was (a `buildCancelled`
   * follows, and a running build glides back to the mix it started from), false when it
   * was not: already applied, replaced, or unknown.
   */
  cancelBuild(requestId: number): Promise<boolean> {
    return this.ask(this.buildCancelWaiters, requestId, { type: 'cancelBuild', requestId });
  }

  // -- Fills ----------------------------------------------------------------

  /**
   * Ask the live deck to play fill `index` of its track (0 in Night 3) for one bar:
   * from the next bar line (`phrase` 0, the default), or as the bar that ends on the
   * next phrase line of 2, 4, 8 or 16 bars, or on the loop's wrap (docs/NIGHT8_PROTOCOL.md).
   * A press too late for this phrase goes to the next one: `fillQueued` says which bar.
   * Outcomes arrive through `onSceneEvents`: `fillQueued` (again if a loop change moves
   * it), `fillStarted`, `fillEnded`, or `fillRejected` (not playing, already queued or
   * playing, mixing, stale generation, no such fill) or `fillCancelled`.
   *
   * `length` 1 (Night 10) plays only that bar's last beat: due on the first such beat
   * ahead, so a press before this bar's last beat has started still catches it.
   */
  queueFill(requestId: number, index: number, generation: number, phrase: FillPhrase = 0, length: FillLength = 0): void {
    this.post({ type: 'fill', requestId, generation, index, ...(phrase ? { phrase } : {}), ...(length ? { length } : {}) });
  }

  /**
   * Fill into (docs/NIGHT8_PROTOCOL.md): play fill `index` as `queueFill` would with
   * `phrase`, and commit the scene `values` (44 values, copied here) on the onset the
   * fill ends, before that step's notes, as one request. `patterns` are the lanes the
   * scene sets, compiled, as for `queueScene`.
   *
   * Both parts are accepted or neither is. Outcomes arrive through `onSceneEvents`, for
   * the fill as `fillQueued`, `fillLinked` (with the landing step), `fillStarted`,
   * `fillEnded`, and for the scene (`sceneId`) as a launch's: `sceneQueued` with the
   * landing bar, then `sceneApplied`. A refusal posts `fillRejected` and `sceneRejected`
   * with the same reason and the part (`FILL_INTO_REJECTED_PART`). Another scene or a
   * Rise replaces the scene, and the fill carries on unlinked (`fillUnlinked`).
   */
  queueFillInto(
    fillId: number,
    sceneId: number,
    index: number,
    values: ArrayLike<number>,
    generation: number,
    options: {
      phrase?: FillPhrase;
      /** 1: only the last beat (Night 10); the scene still lands on the next downbeat. */
      length?: FillLength;
      patterns?: { requestId: number; data: Float32Array };
      accent?: SceneAccent;
    } = {},
  ): void {
    const { phrase = 0, length = 0, patterns, accent = SCENE_ACCENT.none } = options;
    this.post({
      type: 'fillInto',
      fillId,
      sceneId,
      generation,
      index,
      ...(phrase ? { phrase } : {}),
      ...(length ? { length } : {}),
      values: Array.from(values),
      ...(patterns ? { patterns: patterns.data, patternsId: patterns.requestId } : {}),
      ...(accent ? { accent } : {}),
    });
  }

  /**
   * Withdraw a queued fill. Resolves true when it was still waiting for its bar (a
   * `fillCancelled` event follows), false otherwise; a fill already playing runs its bar.
   * A Fill into's fill cancels the whole request: resolves true while the scene is
   * still to land, and a fill already playing runs its bar unlinked.
   */
  cancelFill(requestId: number): Promise<boolean> {
    return this.ask(this.fillCancelWaiters, requestId, { type: 'cancelFill', requestId });
  }

  // -- Gestures -------------------------------------------------------------

  /**
   * Begin a held override on the live deck under a token unique to this press.
   * Resolves false when the engine refused it (four already held, the token in use,
   * or an unknown kind). The engine drops it after 3 s of audio unless renewed, and
   * reports that as `gestureExpired`; renew while held, and end on release, blur and
   * visibility change (a suspended context renders nothing, so the lease cannot run
   * out on its own there).
   */
  gestureBegin(token: number, kind: GestureKind): Promise<boolean> {
    return this.ask(this.gestureWaiters, token, { type: 'gestureBegin', token, kind });
  }

  /** End one held override; the next held one of its kind, or the base, is heard. */
  gestureEnd(token: number): void {
    this.post({ type: 'gestureEnd', token });
  }

  /** Restart a held override's 3 s lease. */
  gestureRenew(token: number): void {
    this.post({ type: 'gestureRenew', token });
  }

  /** Release FX: end every held override and the latched echo throw; the mix is untouched. */
  releaseGestures(): void {
    this.post({ type: 'releaseGestures' });
  }

  /**
   * Panic: cancel whatever is queued, end a playing fill, release every gesture and
   * the latched echo throw, stop both decks and clear the tails. An auto-mix in
   * progress is abandoned (no `mixEnd` follows).
   */
  panic(): void {
    this.post({ type: 'panic', serial: this.transportCommand() });
  }

  /** Post `message` and resolve with the worklet's yes/no answer for `key`. */
  private ask(
    waiters: Map<number, Array<(answer: boolean) => void>>,
    key: number,
    message: Record<string, unknown>,
  ): Promise<boolean> {
    return new Promise((resolve) => {
      const waiting = waiters.get(key) ?? [];
      waiting.push(resolve);
      waiters.set(key, waiting);
      this.post(message);
    });
  }

  /**
   * Subscribe to scene, build, fill and gesture outcomes from the audio thread.
   * Each call delivers the events of one render block, oldest first. Returns an
   * unsubscribe function.
   */
  onSceneEvents(listener: SceneEventListener): () => void {
    this.sceneListeners.add(listener);
    return () => this.sceneListeners.delete(listener);
  }

  /**
   * Subscribe to the base a running build has reached (~30 Hz), and its final base
   * when it is applied or cancelled. The final one always arrives before the event
   * that ends the build. Returns an unsubscribe function.
   */
  onBuildBase(listener: BuildBaseListener): () => void {
    this.buildBaseListeners.add(listener);
    return () => this.buildBaseListeners.delete(listener);
  }

  /** Controls an arrangement's sweeps are moving, ~30 Hz. Returns an unsubscribe function. */
  onSweeps(listener: SweepListener): () => void {
    this.sweepListeners.add(listener);
    return () => this.sweepListeners.delete(listener);
  }

  /**
   * Every scene-vector write a setter makes, as it is made. A running Rise stops
   * driving a slot once it is written, so its follower keeps the written value even
   * when a base the worklet sent before the write arrives after it. Returns an
   * unsubscribe function.
   */
  onSceneWrite(listener: SceneWriteListener): () => void {
    this.sceneWriteListeners.add(listener);
    return () => this.sceneWriteListeners.delete(listener);
  }

  private wrote(slot: number, value: number): void {
    for (const listener of this.sceneWriteListeners) listener(slot, value);
  }

  /**
   * Collect the diagnostic report.
   *
   * Exposed as `window.__BCKGRND_DIAG__` by `main.tsx` so it can be run from DevTools
   * without a rebuild.
   */
  async diagnose(): Promise<Record<string, unknown>> {
    return this.buildDiagnostic();
  }

  // -- Mixer ----------------------------------------------------------------

  setVolume(index: number, value: number): void {
    this.wrote(stemSlot(index, 0), value);
    this.postParam(`volume:${index}`, { type: 'volume', index, value });
  }

  /** A stem's echo send, 0..1. */
  setSend(index: number, value: number): void {
    this.wrote(stemSlot(index, 1), value);
    this.postParam(`send:${index}`, { type: 'send', index, value });
  }

  setMuted(index: number, value: boolean): void {
    this.wrote(stemSlot(index, 2), value ? 1 : 0);
    this.post({ type: 'mute', index, value });
  }

  setSolo(index: number, value: boolean): void {
    this.wrote(stemSlot(index, 3), value ? 1 : 0);
    this.post({ type: 'solo', index, value });
  }

  setMaster(value: number): void {
    this.postParam('master', { type: 'master', value });
  }

  setBpm(value: number): void {
    this.postParam('bpm', { type: 'bpm', value });
  }

  setSwing(value: number): void {
    this.postParam('swing', { type: 'swing', value });
  }

  /**
   * Beat Repeat's division, on both decks (docs/NIGHT10_PROTOCOL.md). A live setting:
   * never part of the mix, a scene or a project. While a repeat is held, the new
   * division captures again on its next grid line.
   */
  setRepeatDivision(division: RepeatDivision): void {
    this.postParam('repeatDivision', { type: 'repeatDivision', value: division });
  }

  setBands(low: number, mid: number, high: number): void {
    this.wrote(fxSlot('fx.low'), low);
    this.wrote(fxSlot('fx.mid'), mid);
    this.wrote(fxSlot('fx.high'), high);
    this.postParam('bands', { type: 'bands', low, mid, high });
  }

  setFilter(value: number): void {
    this.wrote(fxSlot('fx.filter'), value);
    this.postParam('filter', { type: 'filter', value });
  }

  /** The filter's resonance as it closes, a Q from 0.5 to 6. */
  setFilterQ(value: number): void {
    this.wrote(fxSlot('fx.filterQ'), value);
    this.postParam('filterQ', { type: 'filterQ', value });
  }

  /** The echo's feedback, 0..0.9. */
  setEchoFeedback(value: number): void {
    this.wrote(fxSlot('fx.echoFeedback'), value);
    this.postParam('echoFeedback', { type: 'echoFeedback', value });
  }

  /** How loud the echo returns, 0..1. */
  setEchoReturn(value: number): void {
    this.wrote(fxSlot('fx.echoReturn'), value);
    this.postParam('echoReturn', { type: 'echoReturn', value });
  }

  /** How much room is mixed in, 0..0.5. */
  setReverbMix(value: number): void {
    this.wrote(fxSlot('fx.reverbMix'), value);
    this.postParam('reverbMix', { type: 'reverbMix', value });
  }

  /** The room's decay, 0.2..2.5 s. */
  setReverbDecay(value: number): void {
    this.wrote(fxSlot('fx.reverbDecay'), value);
    this.postParam('reverbDecay', { type: 'reverbDecay', value });
  }

  /**
   * The mix bus compressor (Night 23): the project's whole setting, as one message. Not
   * a scene parameter, so nothing here marks a scene modified.
   */
  setDynamics(d: Dynamics): void {
    this.postParam('dynamics', { type: 'dynamics', values: Array.from(dynamicsVector(d)) });
  }

  /** The kick sidechain (Night 24): the project's whole setting, sent as the compressor's is. */
  setSidechain(d: Sidechain): void {
    this.postParam('sidechain', { type: 'sidechain', values: Array.from(sidechainVector(d)) });
  }

  /** Start the integrated loudness and true peak again. */
  resetLoudness(): void {
    this.post({ type: 'loudnessReset' });
  }

  /** Stereo width: 0 mono, 1 as mixed, 1.5 wider. */
  setWidth(value: number): void {
    this.wrote(fxSlot('fx.width'), value);
    this.postParam('width', { type: 'width', value });
  }

  setEcho(on: boolean): void {
    this.post({ type: 'echo', on });
  }

  setStereo(mode: 0 | 1 | 2): void {
    this.post({ type: 'stereo', mode });
  }

  /** Output balance: 0 hard left (right speaker silent), 0.5 both at full, 1 hard right. */
  setStereoBalance(balance: number): void {
    this.wrote(fxSlot('fx.stereo'), balance);
    this.postParam('stereoBalance', { type: 'stereoBalance', value: balance });
  }

  /** Echo time in beats: 0.25 a sixteenth, 0.75 a dotted eighth (default), 1 a quarter; 0 is off. */
  setEchoTime(beats: number): void {
    this.wrote(fxSlot('fx.echoTime'), beats);
    this.post({ type: 'echoTime', beats });
  }

  setLoop(bars: number): void {
    this.post({ type: 'loop', bars });
  }

  /** Jump the live deck to `bar` (0-based) and loop that bar: Hear Bar in the editor. */
  audition(bar: number): void {
    this.post({ type: 'audition', bar });
  }

  // -- Deck gestures --------------------------------------------------------

  cue(): void {
    this.post({ type: 'cue', serial: this.transportCommand() });
  }

  brake(): void {
    this.post({ type: 'brake' });
  }

  backspin(): void {
    this.post({ type: 'backspin' });
  }

  /**
   * Grab the platter: freeze the last ~4 s of output and pause the transport.
   * The music fades out over 15 ms; until `scratch()` moves it, the deck is silent.
   */
  scratchStart(): void {
    this.post({ type: 'scratchStart' });
  }

  /**
   * Platter speed while scratching: 1 forward at normal speed, -1 backward, 0 held.
   * Clamped to +/-4 in the engine, which glides toward it over ~20 ms.
   */
  scratch(rate: number): void {
    this.post({ type: 'scratch', rate });
  }

  /** Let go and resume playback from `step` (0..255, the song-step space of the playhead). */
  scratchEnd(step: number): void {
    this.post({ type: 'scratchEnd', step });
  }

  nudge(dir: -1 | 0 | 1): void {
    this.post({ type: 'nudge', dir });
  }
}

/** Resolve everyone waiting on `key` with `answer`. */
function settle(
  waiters: Map<number, Array<(answer: boolean) => void>>,
  key: number,
  answer: boolean,
): void {
  const waiting = waiters.get(key);
  waiters.delete(key);
  for (const resolve of waiting ?? []) resolve(answer);
}

export const engine = new EngineHost();
