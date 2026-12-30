/**
 * The arrangement rendered offline to a WAV (Night 14, docs/NIGHT14_SPEC.md).
 *
 * No second scheduler: the arrangement is compiled by the compiler live Play uses
 * (`compileArrangement`, frontend/lib/arrangement-playback.ts), loaded into a fresh
 * engine with the project applied as the mix export applies it (`applyProject`), its
 * start set as live Play sets it, and played by the engine's own cue player
 * (`engine-core/src/arrange.rs`) inside `process()`. This file only feeds `process()`
 * blocks and writes what comes out.
 *
 * | Rule | What the render does |
 * |---|---|
 * | Start | A fresh engine: the project's track (with the library's fill styles and beat fills, as live), mix and lanes; then the arrangement's start (tempo, swing, loop, Beat Repeat division, mix) as live Play sets it; the noise stream reset; `arrangement_play` from song step 0 |
 * | Music | Every frame until the end onset (the downbeat after the last bar), cut on the engine's own sample of it (`arrangement_end_offset`) |
 * | End | The engine's end of score: no new notes, notes released, effect tails kept |
 * | Tail | With "Include effect tail", exactly 2 s more; without, none |
 * | Fade | The last 20 ms of the file, a raised cosine, so it never ends on a click |
 * | Length | `musicFrames + tailFrames`, exactly; `musicFrames` within a sample per step of `steps × 15 / BPM × rate` |
 * | Format | WAV, 16-bit PCM, stereo, 44.1 or 48 kHz (the formats the mix export writes) |
 * | Memory | Constant: the file comes out in 64 Ki-frame chunks; nothing grows with its length but the chunks the caller keeps |
 * | Limit | 30 minutes of music |
 *
 * Scenes play as the project's slots have them, their pattern lanes included, exactly
 * as live arrangement playback plays them (docs/ARRANGEMENT_PLAYBACK.md).
 *
 * Pure: no DOM, no files. The browser runs it in the export worker; the MCP can run it
 * on the shared runtime.
 */

import { STEPS_PER_BAR, type Arrangement } from './arrangement';
import { compileArrangement, type CompiledArrangement, type PlaybackContext, type PlaybackStart } from './arrangement-playback';
import type { Project } from './contract';
import { withFillStyles } from './fills';
import { applyProject, type RenderEngine } from './project-renderer';
import { RENDERER_VERSION, type Snapshot } from './snapshot';
import { readMeter, withLoudness, type LoudnessResult, type NormalizeSettings } from './loudness';
import { StemWriter } from './stem-writer';
import type { Fill, TrackArrangement } from './types';

/** The effect tail kept after the music with "Include effect tail", in seconds. */
export const ARRANGEMENT_TAIL_SECONDS = 2;
/** The fade over the file's last samples, in seconds. */
export const ARRANGEMENT_FADE_SECONDS = 0.02;
/** The longest arrangement the export renders, in seconds of music. */
export const ARRANGEMENT_MAX_SECONDS = 30 * 60;
export const ARRANGEMENT_RATES = [44100, 48000] as const;
export type ArrangementRate = (typeof ARRANGEMENT_RATES)[number];
export const WAV_HEADER_BYTES = 44;
/** 16-bit stereo. */
export const BYTES_PER_FRAME = 4;
/** Frames per chunk handed to the caller. */
export const CHUNK_FRAMES = 65536;
export const ARRANGEMENT_RENDERER_VERSION = 'arrangement-renderer-1';

export type ArrangementRenderSettings = {
  sampleRate: ArrangementRate;
  tail: boolean;
  /** Bring the file to a loudness with one constant gain (Night 25). Absent or null: as mixed. */
  normalize?: NormalizeSettings | null;
};
export const DEFAULT_ARRANGEMENT_RENDER: ArrangementRenderSettings = { sampleRate: 48000, tail: true };

/** The engine calls the render makes beyond the mix export's. */
export interface ArrangementEngine extends RenderEngine {
  set_loop(bars: number): void;
  set_repeat_division(division: number): void;
  arrangement_load(cues: Float32Array, scenes: Float32Array, lengthSteps: number): number;
  arrangement_load_lanes(cues: Float32Array, scenes: Float32Array, lanes: Float32Array, lengthSteps: number): number;
  arrangement_play(): boolean;
  arrangement_playing(): boolean;
  arrangement_end_offset(): number;
  reset_noise(): void;
  take_events_into?(out: Float64Array): number;
}

export type ArrangementRenderInput = {
  snapshot: Snapshot;
  /** The project's source track, as the mix export takes it. */
  source: TrackArrangement;
  /** The library's fill styles and beat fills for the track (sent to the engine as live). */
  fillStyles?: readonly Fill[];
  beatFills?: readonly Fill[];
  arrangement: Arrangement;
};

/**
 * The compile context for a saved project, as live Play builds it from the instrument:
 * the project's mix as the live mix, its four scene slots, and the fills the engine's
 * track will have.
 */
export function renderContext(project: Project, source: TrackArrangement, fillStyles?: readonly Fill[], beatFills?: readonly Fill[]): PlaybackContext {
  return {
    trackId: project.trackId,
    live: { params: project.params, stems: project.stems, swing: project.params['transport.swing'] },
    scenes: project.scenes.slots,
    track: source,
    fillStyles,
    beatFills,
    fillCount: withFillStyles(source, fillStyles, beatFills).fills?.length ?? 0,
  };
}

/**
 * The project as the arrangement starts it: its mix, tempo and swing replaced by the
 * start's, as live Play sends them before step 0. The master level stays the
 * project's (live Play doesn't touch it either).
 */
export function startProject(project: Project, start: PlaybackStart): Project {
  return {
    ...project,
    params: { ...project.params, ...start.mix.params, 'transport.bpm': start.bpm, 'transport.swing': start.swing, 'master.level': project.params['master.level'] },
    stems: start.mix.stems as Project['stems'],
  };
}

export type ArrangementEstimate = {
  lengthBars: number;
  lengthSteps: number;
  bpm: number;
  /** The music, nominal: steps × 15 / BPM. The render is within a sample per step. */
  musicSeconds: number;
  tailSeconds: number;
  seconds: number;
  frames: number;
  /** The WAV file, header included. */
  bytes: number;
  /** Why it can't render, or null. */
  refusal: string | null;
};

/** What a render of `a` will be, before it runs: what the export panel shows. */
export function estimateArrangement(a: Arrangement, settings: ArrangementRenderSettings): ArrangementEstimate {
  const lengthSteps = a.lengthBars * STEPS_PER_BAR;
  const bpm = a.initial?.bpm ?? a.bpm;
  const musicSeconds = (lengthSteps * 15) / bpm;
  const tailSeconds = settings.tail ? ARRANGEMENT_TAIL_SECONDS : 0;
  const frames = Math.round(musicSeconds * settings.sampleRate) + Math.round(tailSeconds * settings.sampleRate);
  const refusal = !(bpm > 0) ? 'This arrangement has no tempo.'
    : musicSeconds > ARRANGEMENT_MAX_SECONDS ? `This arrangement is ${formatDuration(musicSeconds)} long; the export renders up to ${formatDuration(ARRANGEMENT_MAX_SECONDS)}.`
    : null;
  return { lengthBars: a.lengthBars, lengthSteps, bpm, musicSeconds, tailSeconds, seconds: musicSeconds + tailSeconds, frames, bytes: WAV_HEADER_BYTES + frames * BYTES_PER_FRAME, refusal };
}

/** 130.4 → "2:10", 3725 → "1:02:05". */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const p2 = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${p2(m)}:${p2(r)}` : `${m}:${p2(r)}`;
}

/** 26_214_400 → "26.2 MB" (decimal megabytes, as file managers show them). */
export function formatBytes(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

/** The 44-byte header of a stereo PCM WAV of `frames` frames, 16-bit unless said. */
export function wavHeader(frames: number, sampleRate: number, bits: 16 | 24 = 16): Uint8Array {
  const out = new Uint8Array(WAV_HEADER_BYTES);
  const view = new DataView(out.buffer);
  const text = (offset: number, value: string) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  const frame = bits / 4;
  const data = frames * frame;
  text(0, 'RIFF'); view.setUint32(4, 36 + data, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * frame, true);
  view.setUint16(32, frame, true); view.setUint16(34, bits, true); text(36, 'data'); view.setUint32(40, data, true);
  return out;
}

export type ArrangementRenderOptions = {
  signal?: AbortSignal;
  /** 0 to 100. */
  progress?: (percent: number) => void;
  /**
   * Each finished chunk of PCM (after the header), in order. The render keeps none of
   * them: with this, its memory is constant. Without it, they are returned.
   */
  chunk?: (pcm: Uint8Array) => void;
  /** Every engine event, `[kind, id, a, b, serial]`, as the render drains them. */
  events?: (rows: Float64Array, count: number) => void;
};

export type ArrangementRenderResult = {
  /** The WAV header for `frames`: write it, then the chunks. */
  header: Uint8Array;
  /** The chunks, when no `chunk` callback took them. */
  chunks: Uint8Array[];
  frames: number;
  musicFrames: number;
  tailFrames: number;
  sampleRate: number;
  seconds: number;
  bytes: number;
  lengthBars: number;
  bpm: number;
  projectId: string;
  revision: number;
  /** The arrangement's `createdAt`: its label (arrangements have no id). */
  arrangementCreatedAt: string;
  renderer: string;
  format: 'wav/pcm16/stereo';
  peak: number;
  rms: number;
  notes: string[];
  /** What the written file measures; null on an engine with no meter. */
  loudness: LoudnessResult | null;
};

const EVENT_ROWS = 512;
const EVENT_WIDTH = 5;

/** Compile `input.arrangement` for an offline render, or say why it can't be. */
export function compileForRender(input: ArrangementRenderInput): { ok: true; compiled: CompiledArrangement } | { ok: false; reason: string } {
  const ctx = renderContext(input.snapshot.project, input.source, input.fillStyles, input.beatFills);
  return compileArrangement(input.arrangement, ctx);
}

/**
 * Render the arrangement to WAV PCM. Refused (thrown, plain English) when it doesn't
 * compile, is too long, or the engine refuses it; cancelled by `signal` between blocks.
 */
export async function renderArrangement(
  EngineClass: new (rate: number) => ArrangementEngine,
  input: ArrangementRenderInput,
  settings: ArrangementRenderSettings,
  opts: ArrangementRenderOptions = {},
): Promise<ArrangementRenderResult> {
  const { result, loudness } = await withLoudness(settings.normalize, opts.progress, (gain, write, progress) =>
    renderPass(EngineClass, input, settings, gain, write ? { ...opts, progress } : { signal: opts.signal, progress, chunk: () => {} }));
  return { ...result, loudness };
}

/** Frames the render holds back at most: a chunk, the fade, and the block being added. */
export const ARRANGEMENT_HELD_FRAMES = (rate: number) => CHUNK_FRAMES + Math.round(ARRANGEMENT_FADE_SECONDS * rate) + 128;

/** One render of the arrangement, times `level`. With `stems` (stem-renderer.ts), the
 * engine's lanes go there, frame for frame as the mix. */
export async function renderPass(
  EngineClass: new (rate: number) => ArrangementEngine,
  input: ArrangementRenderInput,
  settings: ArrangementRenderSettings,
  level: number,
  opts: ArrangementRenderOptions,
  stems?: StemWriter,
) {
  const { signal, progress } = opts;
  const rate = settings.sampleRate;
  if (!ARRANGEMENT_RATES.includes(rate)) throw new Error('Arrangements export at 44.1 or 48 kHz.');
  const estimate = estimateArrangement(input.arrangement, settings);
  if (estimate.refusal) throw new Error(estimate.refusal);
  const result = compileForRender(input);
  if (!result.ok) throw new Error(result.reason);
  const compiled = result.compiled;
  signal?.throwIfAborted();

  const tailFrames = settings.tail ? Math.round(ARRANGEMENT_TAIL_SECONDS * rate) : 0;
  const fadeFrames = Math.round(ARRANGEMENT_FADE_SECONDS * rate);
  // A whole step's worth of slack per step over the nominal length, then refuse: an
  // arrangement that never ends would otherwise render forever.
  const limitFrames = estimate.frames + compiled.lengthSteps + rate;

  const engine = new EngineClass(rate);
  const chunks: Uint8Array[] = [];
  // Interleaved float frames not yet written: one chunk, plus the fade's length held
  // back so the end can be faded before it is written.
  const pending = new Float32Array(ARRANGEMENT_HELD_FRAMES(rate) * 2);
  let held = 0;
  let written = 0;
  let peak = 0;
  let sum = 0;
  const meter = engine.loudness_meter?.();
  const heardL = new Float32Array(128), heardR = new Float32Array(128);
  let measured = null;
  const emit = (frames: number, totalFrames: number | null) => {
    const pcm = new Uint8Array(frames * BYTES_PER_FRAME);
    const view = new DataView(pcm.buffer);
    const gainAt = (i: number) => {
      const n = written + i;
      let gain = level;
      if (totalFrames !== null && fadeFrames > 0 && totalFrames - 1 - n < fadeFrames) {
        gain *= 0.5 - 0.5 * Math.cos((Math.PI * Math.max(0, totalFrames - 1 - n)) / fadeFrames);
      }
      return gain;
    };
    stems?.emit(frames, gainAt);
    for (let i = 0; i < frames; i++) {
      const gain = gainAt(i);
      for (let ch = 0; ch < 2; ch++) {
        const value = pending[i * 2 + ch]! * gain;
        if (!Number.isFinite(value)) throw new Error('Engine produced a non-finite sample. Export discarded.');
        const a = Math.abs(value);
        if (a > peak) peak = a;
        sum += value * value;
        const pcm16 = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
        view.setInt16(i * 4 + ch * 2, pcm16, true);
        (ch ? heardR : heardL)[i & 127] = pcm16 / 32768;
      }
      // The samples as written, so the reading is the file's.
      if (meter && ((i & 127) === 127 || i === frames - 1)) meter.process(heardL.subarray(0, (i & 127) + 1), heardR.subarray(0, (i & 127) + 1));
    }
    pending.copyWithin(0, frames * 2, held * 2);
    held -= frames;
    written += frames;
    if (opts.chunk) opts.chunk(pcm);
    else chunks.push(pcm);
  };

  let musicFrames = -1;
  let total = 0;
  try {
    const project = startProject(structuredClone(input.snapshot.project), compiled.start);
    applyProject(engine, { ...input.snapshot, project }, withFillStyles(input.source, input.fillStyles, input.beatFills));
    engine.set_loop(compiled.start.loopBars);
    engine.set_repeat_division(compiled.start.repeatDivision);
    const refused = compiled.lanes.length
      ? engine.arrangement_load_lanes(compiled.cues, compiled.scenes, compiled.lanes, compiled.lengthSteps)
      : engine.arrangement_load(compiled.cues, compiled.scenes, compiled.lengthSteps);
    if (refused !== 0) throw new Error(`The engine refused the arrangement (refusal ${refused}).`);
    // Every render starts the noise where a fresh worker does: byte-for-byte repeatable.
    engine.reset_noise();
    if (stems) StemWriter.start(engine);
    if (!engine.arrangement_play()) throw new Error('The engine refused to play the arrangement.');

    const left = new Float32Array(128), right = new Float32Array(128);
    const rows = opts.events && engine.take_events_into ? new Float64Array(EVENT_ROWS * EVENT_WIDTH) : null;
    let rendered = 0;
    let yieldAt = 0;
    for (;;) {
      const want = musicFrames < 0 ? 128 : Math.min(128, musicFrames + tailFrames - rendered);
      if (want <= 0) break;
      const l = want === 128 ? left : left.subarray(0, want), r = want === 128 ? right : right.subarray(0, want);
      engine.process(l, r);
      if (rows) {
        let n: number;
        while ((n = engine.take_events_into!(rows)) > 0) opts.events!(rows, n);
      }
      let keep = want;
      if (musicFrames < 0 && !engine.arrangement_playing()) {
        const at = engine.arrangement_end_offset();
        if (at < 0 || at >= want) throw new Error('The arrangement stopped before its end.');
        musicFrames = rendered + at;
        total = musicFrames + tailFrames;
        keep = Math.min(want, total - rendered);
      }
      for (let i = 0; i < keep; i++) {
        pending[(held + i) * 2] = l[i]!;
        pending[(held + i) * 2 + 1] = r[i]!;
      }
      stems?.take(engine, 0, keep);
      held += keep;
      rendered += want;
      if (held >= CHUNK_FRAMES + fadeFrames) emit(CHUNK_FRAMES, musicFrames < 0 ? null : total);
      if (musicFrames < 0 && rendered > limitFrames) throw new Error('The arrangement never reached its end.');
      if (rendered >= yieldAt) {
        yieldAt = rendered + 16384;
        const expected = musicFrames < 0 ? estimate.frames : total;
        progress?.(Math.min(99, Math.floor((100 * rendered) / Math.max(1, expected))));
        await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
    }
    while (held > 0) emit(Math.min(held, CHUNK_FRAMES), total);
    if (meter) measured = readMeter(meter);
  } finally {
    meter?.free();
    engine.free();
  }
  signal?.throwIfAborted();
  progress?.(100);
  return {
    measured,
    header: wavHeader(total, rate),
    chunks,
    frames: total,
    musicFrames,
    tailFrames,
    sampleRate: rate,
    seconds: total / rate,
    bytes: WAV_HEADER_BYTES + total * BYTES_PER_FRAME,
    lengthBars: input.arrangement.lengthBars,
    bpm: compiled.start.bpm,
    projectId: input.snapshot.id,
    revision: input.snapshot.revision,
    arrangementCreatedAt: input.arrangement.createdAt,
    renderer: `${ARRANGEMENT_RENDERER_VERSION}+${RENDERER_VERSION}`,
    format: 'wav/pcm16/stereo' as const,
    peak,
    rms: Math.sqrt(sum / Math.max(1, total * 2)),
    notes: compiled.notes,
  };
}
