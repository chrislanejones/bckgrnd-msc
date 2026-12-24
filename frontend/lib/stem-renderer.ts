/**
 * Synchronized stem export (Night 27, version 1.1; ADR-041, `contracts/stems.json`).
 *
 * The mix export or the arrangement export, run once, with the engine keeping its stems
 * apart (`engine-core/src/stems.rs`). Same start, same length, same fades, same tail; the
 * stems added together are that export. No second scheduler and no soloing: one pass.
 *
 * | Rule | What it does |
 * |---|---|
 * | Files | One 24-bit stereo WAV per stem, every one the same number of frames |
 * | Silent | A stem with nothing in it gets no file and is named in `silent` |
 * | Loudness | The mix is measured; every stem gets the same one gain |
 * | Too hot | A stem past full scale (the mix's limiter holds the sum, not each part) turns the whole set down together: a second render, and `trimDb` says by how much |
 * | Limit | Ten minutes of music |
 *
 * Pure: no DOM, no files. The browser runs it in the export worker; the MCP on the shared
 * runtime.
 */

import {
  ARRANGEMENT_HELD_FRAMES, estimateArrangement, formatDuration, renderPass as arrangementPass, wavHeader, WAV_HEADER_BYTES,
  type ArrangementEngine, type ArrangementRenderInput, type ArrangementRenderSettings,
} from './arrangement-renderer';
import { peakText, withLoudness, type LoudnessResult } from './loudness';
import { renderPass as mixPass, type RenderSettings } from './project-renderer';
import type { Snapshot } from './snapshot';
import { STEM_BYTES_PER_FRAME, STEM_FORMAT, STEM_LANES, STEM_MAX_SECONDS, StemWriter, type StemChunk } from './stem-writer';
import type { TrackArrangement } from './types';

export const STEM_RENDERER_VERSION = 'stem-renderer-1';

export type StemRenderInput =
  | { source: 'mix'; snapshot: Snapshot; track: TrackArrangement; settings: RenderSettings }
  | { source: 'arrangement'; input: ArrangementRenderInput; settings: ArrangementRenderSettings };

export type StemRenderOptions = {
  signal?: AbortSignal;
  /** 0 to 100. It starts again after a `restart`. */
  progress?: (percent: number) => void;
  /** Each stem's PCM (after its header), in order. A stem listed in `silent` sent zeros. */
  chunk: StemChunk;
  /** Discard every chunk so far: the set is being rendered again, turned down. */
  restart: () => void;
};

export type StemFile = {
  /** Its place in the contract's lanes. */
  lane: number;
  id: string;
  name: string;
  /** Write it, then the lane's chunks. */
  header: Uint8Array;
  bytes: number;
  /** 1 is full scale. */
  peak: number;
};

export type StemRenderResult = {
  files: StemFile[];
  /** The stems with nothing in them, by id. */
  silent: string[];
  frames: number;
  sampleRate: number;
  seconds: number;
  /** How far the whole set was turned down so that no stem clips, in dB: 0 or negative. */
  trimDb: number;
  /** What the stems measure added together: the mix. */
  loudness: LoudnessResult | null;
  projectId: string;
  revision: number;
  renderer: string;
  format: string;
  notes: string[];
};

/** "4 Bass.wav": numbered in the mixer's order, whichever stems a set has. */
export const stemFileName = (lane: number) => `${lane + 1} ${STEM_LANES[lane]!.name}.wav`;

/** The largest a set of `frames` frames can be: every stem present. */
export const stemBytesUpTo = (frames: number) => STEM_LANES.length * (WAV_HEADER_BYTES + frames * STEM_BYTES_PER_FRAME);

/** Why a stem export of this much music is refused, or null. */
export function stemRefusal(musicSeconds: number): string | null {
  return musicSeconds > STEM_MAX_SECONDS
    ? `This is ${formatDuration(musicSeconds)} long; stems export up to ${formatDuration(STEM_MAX_SECONDS)}.`
    : null;
}

export async function renderStems(
  EngineClass: new (rate: number) => ArrangementEngine, input: StemRenderInput, opts: StemRenderOptions,
): Promise<StemRenderResult> {
  const { normalize, ...settings } = input.settings;
  const rate = settings.sampleRate;
  const refusal = stemRefusal(input.source === 'mix' ? input.settings.seconds : estimateArrangement(input.input.arrangement, input.settings).musicSeconds);
  if (refusal) throw new Error(refusal);

  const pass = async (level: number, progress?: (p: number) => void, stems?: StemWriter) => {
    const r = input.source === 'mix'
      ? { ...await mixPass(EngineClass, input.snapshot, input.track, settings as RenderSettings, level, false, opts.signal, progress, stems), notes: [] as string[] }
      : await arrangementPass(EngineClass, input.input, settings as ArrangementRenderSettings, level, { signal: opts.signal, progress, chunk: () => {} }, stems);
    return { measured: r.measured, frames: r.frames, projectId: r.projectId, revision: r.revision, renderer: r.renderer, notes: r.notes };
  };
  const capacity = input.source === 'mix' ? 128 : ARRANGEMENT_HELD_FRAMES(rate);
  let trimDb = 0;
  let peaks: Float64Array = new Float64Array(STEM_LANES.length);

  const { result, loudness } = await withLoudness(normalize, opts.progress, async (level, write, progress) => {
    if (!write) return pass(level, progress);
    for (;;) {
      const stems = new StemWriter(opts.chunk, capacity);
      const r = await pass(level * 10 ** (trimDb / 20), progress, stems);
      stems.finish();
      peaks = stems.peaks;
      const hottest = Math.max(...peaks);
      if (stems.frames !== r.frames) throw new Error('The stems and the mix came out different lengths. Export discarded.');
      if (hottest <= 1) return r;
      // Rounded down to 0.01 dB, so the second render is under full scale.
      trimDb += Math.floor(-2000 * Math.log10(hottest)) / 100;
      opts.restart();
    }
  });
  if (trimDb && loudness?.normalize) {
    loudness.normalize = { ...loudness.normalize, gainDb: Math.round((loudness.normalize.gainDb + trimDb) * 100) / 100, reached: false,
      // The ceiling may have held the mix short already: say that too, and the whole shortfall.
      note: loudness.integratedLufs === null ? loudness.normalize.note
        : `${loudness.normalize.gainDb < loudness.normalize.targetLufs - (loudness.normalize.before.integratedLufs ?? 0) - 0.02 ? `Held by the ${peakText(loudness.normalize.truePeakDbtp)} ceiling, then turned down` : 'Turned down'} ${(-trimDb).toFixed(1)} dB so that no stem clips: ${(loudness.normalize.targetLufs - loudness.integratedLufs).toFixed(1)} LU under the target.` };
  }
  const bytes = WAV_HEADER_BYTES + result.frames * STEM_BYTES_PER_FRAME;
  const lanes = STEM_LANES.map((l, lane) => ({ lane, ...l, peak: peaks[lane]! }));
  return {
    files: lanes.filter((l) => l.peak > 0).map((l) => ({ ...l, bytes, header: wavHeader(result.frames, rate, 24) })),
    silent: lanes.filter((l) => l.peak === 0).map((l) => l.id),
    frames: result.frames,
    sampleRate: rate,
    seconds: result.frames / rate,
    trimDb,
    loudness,
    projectId: result.projectId,
    revision: result.revision,
    renderer: `${STEM_RENDERER_VERSION}+${result.renderer}`,
    format: `wav/pcm${STEM_FORMAT.bitDepth}/stereo`,
    notes: result.notes,
  };
}
