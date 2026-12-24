/** Shared browser/native/MCP renderer. No DOM, filesystem or narration processing. */
import { compileLanes, LANE_IDS } from './patterns';
import { sceneVector } from './scenes';
import { dynamicsOf, dynamicsVector } from './dynamics';
import { sidechainOf, sidechainVector } from './sidechain';
import { RENDERER_VERSION, type Snapshot } from './snapshot';
import { readMeter, withLoudness, type Meter, type NormalizeSettings } from './loudness';
import { StemWriter, type StemEngine } from './stem-writer';
import type { TrackArrangement } from './types';

export type RenderSettings = { startSeconds: number; seconds: number; fadeInSeconds: number; fadeOutSeconds: number; tailSeconds: number; sampleRate: number;
  /** Bring the file to a loudness with one constant gain (Night 25). Absent or null: as mixed. */
  normalize?: NormalizeSettings | null };
export const DEFAULT_RENDER: RenderSettings = { startSeconds: 0, seconds: 30, fadeInSeconds: 0, fadeOutSeconds: 0.02, tailSeconds: 0, sampleRate: 48000 };
export interface RenderEngine extends StemEngine {
  load_track_wasm(json: string): boolean; set_bpm(value: number): void; set_swing(value: number): void;
  set_master(value: number): void; queue_scene(id: number, timing: number, values: Float32Array): number;
  queue_patterns(id: number, timing: number, link: number, values: Float32Array): number;
  play(): void; end_score(): void; process(left: Float32Array, right: Float32Array): void; free(): void;
  /** Start the noise stream where a fresh worker does (engines before Night 14 lack it). */
  reset_noise?(): void;
  /** The mix bus compressor (Night 23). Engines before 1.1 lack it. */
  set_dynamics?(values: Float32Array): boolean;
  /** The kick sidechain (Night 24). Engines before it lack it. */
  set_sidechain?(values: Float32Array): boolean;
  /** A loudness meter at the engine's rate (Night 25). Engines before it lack it. */
  loudness_meter?(): Meter;
}

export function applyProject(engine: RenderEngine, snapshot: Snapshot, source: TrackArrangement) {
  const p = snapshot.project;
  if (!engine.load_track_wasm(JSON.stringify(source))) throw new Error('Engine rejected the source arrangement.');
  engine.set_bpm(p.params['transport.bpm']);
  engine.set_swing(p.params['transport.swing']);
  engine.set_master(p.params['master.level']);
  // An engine with the compressor always gets the project's setting, the bypassed
  // default when the project has none, so a reused engine never keeps an earlier
  // project's compressor; bypassed is skipped and renders exactly as before 1.1. An
  // engine without it can render a project that has none, and refuses one that does.
  if (engine.set_dynamics) {
    if (!engine.set_dynamics(dynamicsVector(dynamicsOf(p)))) throw new Error('Engine rejected the project\'s compressor settings.');
  } else if (p.dynamics) {
    throw new Error('This engine has no mix bus compressor; the project needs one (version 1.1).');
  }
  // The kick sidechain, by the same rule.
  if (engine.set_sidechain) {
    if (!engine.set_sidechain(sidechainVector(sidechainOf(p)))) throw new Error('Engine rejected the project\'s sidechain settings.');
  } else if (p.sidechain) {
    throw new Error('This engine has no kick sidechain; the project needs one (version 1.1).');
  }
  if (engine.queue_scene(1, 0, sceneVector(p)) !== 0) throw new Error('Engine rejected project mix settings.');
  const lanes = LANE_IDS.flatMap((l) => p.patterns[l] ? [p.patterns[l]!] : []);
  if (lanes.length && engine.queue_patterns(2, 0, 0, compileLanes(lanes)) !== 0) throw new Error('Engine rejected project patterns.');
}

export async function renderProject(
  EngineClass: new (rate: number) => RenderEngine, snapshot: Snapshot, source: TrackArrangement, settings: RenderSettings,
  signal?: AbortSignal, progress?: (percent: number) => void,
) {
  const { normalize, ...range } = settings;
  const { result, loudness } = await withLoudness(normalize, progress,
    (gain, write, report) => renderPass(EngineClass, snapshot, source, range, gain, write, signal, report));
  return { ...result, loudness };
}

/** One render of the range, times `level`. Without `write` it is only measured. With `stems`
 * (stem-renderer.ts), the engine's lanes go there, frame for frame as the mix. */
export async function renderPass(
  EngineClass: new (rate: number) => RenderEngine, snapshot: Snapshot, source: TrackArrangement, settings: Omit<RenderSettings, 'normalize'>,
  level: number, write: boolean, signal?: AbortSignal, progress?: (percent: number) => void, stems?: StemWriter,
) {
  const s = { ...settings };
  for (const [key, value] of Object.entries(s)) if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid export setting: ${key}.`);
  if (![44100, 48000].includes(s.sampleRate) || s.seconds <= 0 || s.seconds > 600 || s.startSeconds > 600 || s.tailSeconds > 30 || s.fadeInSeconds + s.fadeOutSeconds > s.seconds) throw new Error('Unsupported export range, sample rate, fade or tail. Maximum range is ten minutes.');
  signal?.throwIfAborted();
  const musicFrames = Math.round(s.seconds * s.sampleRate);
  const frames = musicFrames + Math.round(s.tailSeconds * s.sampleRate);
  const skip = Math.round(s.startSeconds * s.sampleRate);
  const wav = new Uint8Array(44 + (write ? frames * 4 : 0));
  const view = new DataView(wav.buffer);
  const text = (offset: number, value: string) => [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, wav.length - 8, true); text(8, 'WAVE'); text(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, s.sampleRate, true); view.setUint32(28, s.sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 4, true);
  const engine = new EngineClass(s.sampleRate);
  const meter = engine.loudness_meter?.();
  const heardL = new Float32Array(128), heardR = new Float32Array(128);
  let measured = null;
  let peak = 0; let sum = 0;
  try {
    applyProject(engine, structuredClone(snapshot), source);
    // The noise stream is the WASM module's, not the engine's: without this a second
    // export in the same page (or MCP process) differed from the first. A fresh worker
    // starts here anyway, so a first export is byte for byte what it was.
    engine.reset_noise?.();
    if (stems) StemWriter.start(engine);
    engine.play();
    const left = new Float32Array(128), right = new Float32Array(128);
    const gains = new Float64Array(128);
    let yieldAt = 0;
    for (let at = 0; at < skip + frames;) {
      if (at === skip + musicFrames) engine.end_score();
      const boundary = at < skip + musicFrames ? skip + musicFrames : skip + frames;
      const count = Math.min(128, boundary - at);
      engine.process(left.subarray(0, count), right.subarray(0, count));
      let heard = 0;
      for (let i = 0; i < count; i++) {
        const n = at + i - skip;
        if (n < 0 || n >= frames) continue;
        const fadeIn = s.fadeInSeconds * s.sampleRate, fadeOut = s.fadeOutSeconds * s.sampleRate;
        let gain = level;
        if (fadeIn > 0 && n < fadeIn) gain *= 0.5 - 0.5 * Math.cos(Math.PI * n / fadeIn);
        if (fadeOut > 0 && frames - 1 - n < fadeOut) gain *= 0.5 - 0.5 * Math.cos(Math.PI * (frames - 1 - n) / fadeOut);
        for (let ch = 0; ch < 2; ch++) {
          const value = (ch ? right[i] : left[i]) * gain;
          if (!Number.isFinite(value)) throw new Error('Engine produced a non-finite sample. Export discarded.');
          peak = Math.max(peak, Math.abs(value)); sum += value * value;
          const pcm = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
          if (write) view.setInt16(44 + n * 4 + ch * 2, pcm, true);
          (ch ? heardR : heardL)[heard] = pcm / 32768;
        }
        gains[heard] = gain;
        heard++;
      }
      if (stems && heard) { stems.take(engine, count - heard, heard); stems.emit(heard, (i) => gains[i]!); }
      // The samples as written, so the reading is the file's.
      if (meter && heard) meter.process(heardL.subarray(0, heard), heardR.subarray(0, heard));
      at += count;
      if (at >= yieldAt) {
        yieldAt = at + 16384;
        progress?.(Math.floor(100 * at / (skip + frames)));
        await new Promise((resolve) => setTimeout(resolve, 0));
        signal?.throwIfAborted();
      }
    }
    if (meter) measured = readMeter(meter);
  } finally { meter?.free(); engine.free(); }
  signal?.throwIfAborted(); progress?.(100);
  return { measured, wav, projectId: snapshot.id, revision: snapshot.revision, renderer: RENDERER_VERSION,
    frames, sampleRate: s.sampleRate, seconds: frames / s.sampleRate, format: 'wav/pcm16/stereo', peak, rms: Math.sqrt(sum / (frames * 2)), warnings: [] as string[] };
}
