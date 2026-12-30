/**
 * Loudness: reading the engine's meter, and normalizing an export (Night 25, version 1.1;
 * ADR-039, `contracts/loudness.json`).
 *
 * Normalizing is one constant gain, worked out from a first render of the same music and
 * applied in a second. It is a choice for one export, never project data. It isn't the
 * MCP's `final_lufs` mastering of a narration mix, which is ffmpeg's `loudnorm` and may
 * move the gain over time.
 */

import contract from '../../contracts/loudness.json';

export type LoudnessTarget = { id: string; label: string; targetLufs: number; truePeakDbtp: number };
export type NormalizeSettings = { targetLufs: number; truePeakDbtp: number };

/** The engine's meter (`LoudnessMeter`, from `Engine.loudness_meter()`). */
export interface Meter {
  process(left: Float32Array, right: Float32Array): void;
  read_into(out: Float32Array): void;
  /** The end of a file: count the true peak of its last samples. */
  finish(): void;
  reset(): void;
  free(): void;
}

/** What one file measures. */
export type FileLoudness = {
  /** Null when nothing passed the gate: a silent file, or one under 0.4 s. */
  integratedLufs: number | null;
  /** Null for digital silence. */
  truePeakDbtp: number | null;
};

export type LoudnessResult = FileLoudness & {
  /** The normalizing that was asked for, or null for an export as mixed. */
  normalize: null | (NormalizeSettings & {
    /** The one gain the file got, in dB. */
    gainDb: number;
    /** The render before the gain. */
    before: FileLoudness;
    /** The written file is within the contract's tolerance of the target. */
    reached: boolean;
    /** Why not, in plain English, or null. */
    note: string | null;
  });
};

/** Under this, in LUFS, the standard counts a signal as silence. */
export const LOUDNESS_GATE = contract.absoluteGateLufs;
export const LOUDNESS_TARGETS = contract.targets as LoudnessTarget[];
export const LOUDNESS_READING = contract.reading as readonly string[];
export const LOUDNESS_READING_LENGTH = LOUDNESS_READING.length;
const limits = (id: string) => contract.parameters.find((p) => p.id === id)!;
export const LOUDNESS_LIMITS = { targetLufs: limits('targetLufs'), truePeakDbtp: limits('truePeakDbtp') };

/** A window's reading: null for none, and for silence. */
export const level = (v: number | undefined): number | null =>
  v !== undefined && Number.isFinite(v) && v > contract.silence ? v : null;

/** The reading of a finished file. */
export function readMeter(meter: Meter): FileLoudness {
  meter.finish();
  const out = new Float32Array(LOUDNESS_READING_LENGTH);
  meter.read_into(out);
  return { integratedLufs: level(out[2]), truePeakDbtp: level(out[3]) };
}

/** Throws on a target or ceiling outside the contract: nothing is clamped. */
export function checkNormalize(n: NormalizeSettings): NormalizeSettings {
  for (const key of ['targetLufs', 'truePeakDbtp'] as const) {
    const { min, max } = LOUDNESS_LIMITS[key];
    if (typeof n[key] !== 'number' || !(n[key] >= min && n[key] <= max)) throw new Error(`Invalid loudness setting: ${key} must be between ${min} and ${max}.`);
  }
  return { targetLufs: n.targetLufs, truePeakDbtp: n.truePeakDbtp };
}

/** The gain for a render that measured `before`, in dB, by the contract's rule. */
export function normalizeGainDb(before: FileLoudness, n: NormalizeSettings): number {
  if (before.integratedLufs === null || before.truePeakDbtp === null) return 0;
  const gain = Math.min(n.targetLufs - before.integratedLufs, n.truePeakDbtp - before.truePeakDbtp);
  return Math.floor(gain * 100) / 100;
}

/** Why a file missed its target, or null if it didn't. */
export function missNote(before: FileLoudness, after: FileLoudness, n: NormalizeSettings): string | null {
  if (after.integratedLufs === null || before.integratedLufs === null || before.truePeakDbtp === null) return 'Too quiet or too short to measure, so the level was left as mixed.';
  if (Math.abs(after.integratedLufs - n.targetLufs) <= contract.toleranceLu) return null;
  if (n.truePeakDbtp - before.truePeakDbtp < n.targetLufs - before.integratedLufs) {
    return `Held at ${lufsText(after.integratedLufs)} by the ${peakText(n.truePeakDbtp)} ceiling; ${lufsText(n.targetLufs)} would need limiting.`;
  }
  // The gate is at a fixed level, so a gain can move quiet passages across it.
  return `Measures ${lufsText(after.integratedLufs)}, not ${lufsText(n.targetLufs)}: with the level changed, a different part of the quiet passages counts.`;
}

export const lufsText = (v: number) => `${signed(v)} LUFS`;
export const peakText = (v: number) => `${signed(v)} dBTP`;
const signed = (v: number) => (Math.abs(v) < 0.05 ? '0.0' : `${v < 0 ? '−' : '+'}${Math.abs(v).toFixed(1)}`);

/**
 * Run `pass` once as mixed, or twice to normalize: measure, then write with the gain. The
 * engine is deterministic, so the second pass is the first one times the gain, and memory
 * stays what one pass needs. The result reports what the written file measures.
 */
export async function withLoudness<T extends { measured: FileLoudness | null }>(
  normalize: NormalizeSettings | null | undefined,
  progress: ((percent: number) => void) | undefined,
  pass: (gain: number, write: boolean, progress?: (percent: number) => void) => Promise<T>,
): Promise<{ result: Omit<T, 'measured'>; loudness: LoudnessResult | null }> {
  if (!normalize) {
    const { measured, ...result } = await pass(1, true, progress);
    return { result, loudness: measured && { ...measured, normalize: null } };
  }
  const n = checkNormalize(normalize);
  const before = (await pass(1, false, (p) => progress?.(Math.floor(p / 2)))).measured;
  if (!before) throw new Error('This engine has no loudness meter; normalizing needs one (version 1.1).');
  const gainDb = normalizeGainDb(before, n);
  const { measured, ...result } = await pass(10 ** (gainDb / 20), true, (p) => progress?.(50 + Math.floor(p / 2)));
  const after = measured!;
  const note = missNote(before, after, n);
  return { result, loudness: { ...after, normalize: { ...n, gainDb, before, reached: note === null, note } } };
}
