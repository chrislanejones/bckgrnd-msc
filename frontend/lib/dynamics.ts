/**
 * The mix bus compressor's project data (Night 23, version 1.1; ADR-037).
 *
 * `contracts/dynamics.json` is the one definition, shared with PHP
 * (`App\Support\Project\Dynamics`), the engine's tests and the MCP. This module reads it
 * and holds every rule the app, the renderers and the MCP apply to a project's
 * `dynamics`: strict reading (refused whole, never clamped), the engine vector, the
 * presets and how one is applied. The setting is project-global: no scene, take or
 * arrangement event carries it.
 */

import contract from '../../contracts/dynamics.json';

export type DynamicsKey = 'enabled' | 'thresholdDb' | 'ratio' | 'attackMs' | 'releaseMs' | 'kneeDb' | 'makeupDb' | 'mix';
export type Dynamics = {
  enabled: boolean;
  thresholdDb: number;
  ratio: number;
  attackMs: number;
  releaseMs: number;
  kneeDb: number;
  makeupDb: number;
  mix: number;
};
export type DynamicsValueKey = Exclude<DynamicsKey, 'enabled'>;

export type DynamicsSpec = {
  id: DynamicsValueKey;
  label: string;
  kind: 'continuous';
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  taper: 'linear' | 'log';
};

export type DynamicsPreset = { id: string; name: string; values: Omit<Dynamics, 'enabled'> };

/** The engine's `set_dynamics` order. */
export const DYNAMICS_VECTOR = contract.vector as DynamicsKey[];
export const DYNAMICS_DEFAULT: Readonly<Dynamics> = Object.freeze({ ...(contract.default as Dynamics) });
export const DYNAMICS_SPECS = contract.parameters.filter((p) => p.kind === 'continuous') as DynamicsSpec[];
export const DYNAMICS_PRESETS = contract.presets as DynamicsPreset[];
export const DYNAMICS_KEYS: readonly DynamicsKey[] = DYNAMICS_VECTOR;

const specs = new Map(DYNAMICS_SPECS.map((s) => [s.id, s]));

/** One value's spec. Throws on a key the contract does not list. */
export function dynamicsSpec(id: DynamicsValueKey): DynamicsSpec {
  const spec = specs.get(id);
  if (!spec) throw new Error(`unknown dynamics value: ${id}`);
  return spec;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Read a project's `dynamics` strictly: every key, no other, `enabled` a boolean and each
 * value a finite number in its range. Anything else refuses the whole field (and so the
 * project) with one message. Mirrors `Dynamics::read()` in PHP.
 */
export function readDynamics(raw: unknown): Dynamics {
  if (!isObj(raw)) throw new Error('dynamics must be an object.');
  const keys = Object.keys(raw);
  const unknown = keys.filter((k) => !(DYNAMICS_KEYS as readonly string[]).includes(k));
  if (unknown.length) throw new Error(`dynamics has an unknown key: ${unknown.sort()[0]}.`);
  for (const k of DYNAMICS_KEYS) if (!(k in raw)) throw new Error(`dynamics is missing ${k}.`);
  if (typeof raw.enabled !== 'boolean') throw new Error('dynamics enabled must be true or false.');
  const out = { enabled: raw.enabled } as Dynamics;
  for (const spec of DYNAMICS_SPECS) {
    const v = raw[spec.id];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < spec.min || v > spec.max) {
      throw new Error(`dynamics ${spec.id} must be a number from ${spec.min} to ${spec.max}.`);
    }
    out[spec.id] = v;
  }
  // Key order is the contract's, so TS and PHP serialize the same.
  return Object.fromEntries(DYNAMICS_KEYS.map((k) => [k, out[k]])) as Dynamics;
}

/** Whether a setting is the default (off, default values): then a project omits it. */
export function isDefaultDynamics(d: Dynamics | undefined): boolean {
  if (!d) return true;
  return DYNAMICS_KEYS.every((k) => d[k] === DYNAMICS_DEFAULT[k]);
}

/** The project's setting, or the default for a project that has none. */
export function dynamicsOf(project: { dynamics?: Dynamics }): Dynamics {
  return project.dynamics ? { ...project.dynamics } : { ...DYNAMICS_DEFAULT };
}

/** The engine's `set_dynamics` values. */
export function dynamicsVector(d: Dynamics): Float32Array {
  return Float32Array.from(DYNAMICS_VECTOR.map((k) => (k === 'enabled' ? (d.enabled ? 1 : 0) : d[k])));
}

/** The preset a setting matches exactly (whether on or off), or null for a custom one. */
export function matchPreset(d: Dynamics): DynamicsPreset | null {
  return DYNAMICS_PRESETS.find((p) => (Object.keys(p.values) as DynamicsValueKey[]).every((k) => p.values[k] === d[k])) ?? null;
}

/** A preset applied: on, with every value the preset's (`contracts/dynamics.json` `presetRule`). */
export function withPreset(id: string): Dynamics {
  const preset = DYNAMICS_PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`No dynamics preset ${id}.`);
  return { enabled: true, ...preset.values };
}

/** One value changed, kept in range. Never used to read stored data (that refuses). */
export function withValue(d: Dynamics, id: DynamicsValueKey, value: number): Dynamics {
  const spec = dynamicsSpec(id);
  if (!Number.isFinite(value)) return d;
  return { ...d, [id]: Math.min(spec.max, Math.max(spec.min, value)) };
}

/** How a value reads next to its control. */
export function formatDynamics(id: DynamicsValueKey, value: number): string {
  switch (id) {
    case 'thresholdDb':
    case 'kneeDb':
      return `${value.toFixed(1)} dB`;
    case 'makeupDb':
      return `+${value.toFixed(1)} dB`;
    case 'ratio':
      return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)}:1`;
    case 'attackMs':
      return value < 10 ? `${value.toFixed(1)} ms` : `${value.toFixed(0)} ms`;
    case 'releaseMs':
      return `${value.toFixed(0)} ms`;
    case 'mix':
      return `${Math.round(value * 100)}%`;
  }
}
