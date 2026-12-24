/**
 * What an arrangement's sweeps can move (Night 26, ADR-040, contracts/arrangement.json):
 * every continuous control a scene holds, as each stem's fader and echo send, and the
 * master effects. Cuts, solos and the echo time are switches, so they are scenes' work.
 *
 * Ranges come from contracts/parameters.json and words from the controls' own mappings,
 * so a sweep reads as its knob does. Pure: shared by the editor, the compiler and the MCP.
 */
import { param, SCENE_PARAMS, STEMS, stemRange } from './contract';
import { BALANCE, DECAY, display, FEEDBACK, FILTER, ISOLATOR, RESONANCE, RETURN, ROOM, SEND, WIDTH, type Mapping } from './mappings';

export type SweepSpec = {
  /** `fx.filter`, `bass.volume`, `lead.send`. */
  id: string;
  /** "Filter", "Bass level", "Lead echo". */
  label: string;
  min: number;
  max: number;
  step: number;
  /** Its place in the engine's scene vector (docs/NIGHT3_PROTOCOL.md). */
  slot: number;
  mapping: Mapping;
  /** Where a new sweep goes: somewhere you would hear it get to. */
  to: number;
};

const FX: Record<string, { mapping: Mapping; to: number; label?: string }> = {
  'fx.filter': { mapping: FILTER, to: 0.3 },
  'fx.filterQ': { mapping: RESONANCE, to: 3 },
  'fx.low': { mapping: ISOLATOR, to: 0 },
  'fx.mid': { mapping: ISOLATOR, to: 0 },
  'fx.high': { mapping: ISOLATOR, to: 0 },
  'fx.echoFeedback': { mapping: FEEDBACK, to: 0.6, label: 'Echo feedback' },
  'fx.echoReturn': { mapping: RETURN, to: 0.6, label: 'Echo return' },
  'fx.reverbMix': { mapping: ROOM, to: 0.35, label: 'Room' },
  'fx.reverbDecay': { mapping: DECAY, to: 1.5, label: 'Room decay' },
  'fx.width': { mapping: WIDTH, to: 0, label: 'Width' },
  'fx.stereo': { mapping: BALANCE, to: 0, label: 'Balance' },
};
const FX_AT = STEMS.length * 4;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Every control a sweep can move: the effects first, then each stem's level and echo. */
export const SWEEP_TARGETS: readonly SweepSpec[] = [
  ...SCENE_PARAMS.flatMap((id, j): SweepSpec[] => {
    const f = FX[id];
    const spec = param(id);
    if (!f || spec.kind !== 'continuous') return [];
    return [{ id, label: f.label ?? spec.label, min: spec.min!, max: spec.max!, step: spec.step ?? 0.01, slot: FX_AT + j, mapping: f.mapping, to: f.to }];
  }),
  ...STEMS.map((s, i): SweepSpec => ({ id: `${s}.volume`, label: `${cap(s)} level`, ...stemRange('volume'), slot: i * 4, mapping: SEND, to: 0 })),
  ...STEMS.map((s, i): SweepSpec => ({ id: `${s}.send`, label: `${cap(s)} echo`, ...stemRange('send'), slot: i * 4 + 1, mapping: SEND, to: 0.6 })),
];

const byId = new Map(SWEEP_TARGETS.map((t) => [t.id, t]));

export const sweepTarget = (id: unknown): SweepSpec | undefined => (typeof id === 'string' ? byId.get(id) : undefined);

/** Why `value` can't be a value of `target`, or null when it can. */
export function sweepValueError(target: SweepSpec, value: unknown): string | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= target.min && value <= target.max
    ? null
    : `${target.label} goes from ${target.min} to ${target.max}.`;
}

/** A value as its knob shows it: "864 Hz", "35 %". */
export const sweepText = (target: string, value: number): string => {
  const t = byId.get(target);
  return t ? display(t.mapping, value) : String(value);
};
