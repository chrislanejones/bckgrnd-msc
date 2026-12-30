/**
 * What the two renderers feed for a stem export (Night 27, ADR-041, `contracts/stems.json`):
 * the engine's lanes, block by block, out as one 24-bit PCM stream per stem.
 *
 * The renderers own the music's timing, the fades and the gain; they call `take` with the
 * frames they keep and `emit` with each frame's gain, exactly where they do it for the mix.
 * So a stem's file is the mix's file, frame for frame, with only that stem in it.
 */

import contract from '../../contracts/stems.json';

export type StemLane = { id: string; name: string };
export const STEM_LANES = contract.lanes as StemLane[];
export const STEM_FORMAT = contract.format;
export const STEM_MAX_SECONDS = contract.maxSeconds;
/** 24-bit stereo. */
export const STEM_BYTES_PER_FRAME = (STEM_FORMAT.bitDepth / 8) * STEM_FORMAT.channels;

const LANES = STEM_LANES.length;
const WIDTH = LANES * 2;
/** Frames per chunk handed out, per stem. */
export const STEM_CHUNK_FRAMES = 32768;
const FULL_SCALE = 0x7fffff;

/** The engine calls a stem export needs. Engines before Night 27 lack them. */
export interface StemEngine {
  set_stem_export?(on: boolean): boolean;
  stems_into?(out: Float32Array): number;
}

/** Each finished chunk of one stem's PCM, in order. The lane is its place in STEM_LANES. */
export type StemChunk = (lane: number, pcm: Uint8Array<ArrayBuffer>) => void;

export class StemWriter {
  /** Each lane's loudest sample, before clipping: 1 is full scale. */
  readonly peaks = new Float64Array(LANES);
  frames = 0;
  private readonly block = new Float32Array(128 * WIDTH);
  /** Interleaved lanes not yet written; `capacity` frames. */
  private pending: Float32Array;
  private held = 0;
  private readonly out: Uint8Array<ArrayBuffer>[];
  private filled = 0;

  /** `capacity`: the most frames the renderer holds back at once. */
  constructor(private readonly chunk: StemChunk, private readonly capacity: number) {
    this.pending = new Float32Array(capacity * WIDTH);
    this.out = STEM_LANES.map(() => new Uint8Array(STEM_CHUNK_FRAMES * STEM_BYTES_PER_FRAME));
  }

  /** Switch the engine's lanes on: after its setup, before Play. */
  static start(engine: StemEngine) {
    if (!engine.set_stem_export || !engine.stems_into) throw new Error('This engine can’t split a render into stems; that needs version 1.1.');
    if (!engine.set_stem_export(true)) throw new Error('The engine refused to export stems.');
  }

  /** Keep `count` frames of the block just rendered, from frame `from`. */
  take(engine: StemEngine, from: number, count: number) {
    if (count <= 0) return;
    if (engine.stems_into!(this.block) < from + count) throw new Error('The engine returned fewer stem frames than it rendered.');
    if (this.held + count > this.capacity) throw new Error('Stem buffer overrun. Export discarded.');
    this.pending.set(this.block.subarray(from * WIDTH, (from + count) * WIDTH), this.held * WIDTH);
    this.held += count;
  }

  /** Write the oldest `count` frames held, each times `gain(i)`. */
  emit(count: number, gain: (i: number) => number) {
    for (let i = 0; i < count; i++) {
      const g = gain(i);
      const at = this.filled * STEM_BYTES_PER_FRAME;
      for (let lane = 0; lane < LANES; lane++) {
        const out = this.out[lane]!;
        for (let ch = 0; ch < 2; ch++) {
          const value = this.pending[i * WIDTH + lane * 2 + ch]! * g;
          if (!Number.isFinite(value)) throw new Error('Engine produced a non-finite sample. Export discarded.');
          const a = Math.abs(value);
          if (a > this.peaks[lane]!) this.peaks[lane] = a;
          const pcm = Math.round(Math.max(-1, Math.min(1, value)) * FULL_SCALE);
          const o = at + ch * 3;
          out[o] = pcm; out[o + 1] = pcm >> 8; out[o + 2] = pcm >> 16;
        }
      }
      this.filled++;
      if (this.filled === STEM_CHUNK_FRAMES) this.flush();
    }
    this.pending.copyWithin(0, count * WIDTH, this.held * WIDTH);
    this.held -= count;
    this.frames += count;
  }

  /** Hand out what is left. Once, after the last frame. */
  finish() {
    if (this.held) throw new Error('Stem frames were left unwritten. Export discarded.');
    this.flush();
  }

  private flush() {
    if (!this.filled) return;
    for (let lane = 0; lane < LANES; lane++) this.chunk(lane, this.out[lane]!.slice(0, this.filled * STEM_BYTES_PER_FRAME));
    this.filled = 0;
  }
}
