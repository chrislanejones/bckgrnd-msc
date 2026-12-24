/**
 * An optional, project-global engine setting held in one contract file: the mix bus
 * compressor (`contracts/dynamics.json`) and the kick sidechain
 * (`contracts/sidechain.json`). One set of rules for both: read strictly (refused whole,
 * never clamped), sent to the engine as one vector in contract order, left out of a
 * project while it is the default. Mirrors `App\Support\Project\ProjectSetting`.
 */

export type SettingSpec<K extends string = string> = {
  id: K;
  label: string;
  kind: 'continuous';
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  taper: 'linear' | 'log';
};
export type SettingPreset<T> = { id: string; name: string; values: Omit<T, 'enabled'> };

type Parameter = { id: string; kind: string; options?: string[] };
type SettingContract = { vector: string[]; parameters: Parameter[]; default: object; presets: object[] };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `NumberKey` names the continuous values; the rest are `enabled` and any choices. */
export function projectSetting<T extends { enabled: boolean }, NumberKey extends keyof T & string>(name: string, contract: SettingContract) {
  type Key = keyof T & string;
  const keys = contract.vector as Key[];
  const specs = contract.parameters.filter((p) => p.kind === 'continuous') as unknown as SettingSpec<NumberKey>[];
  const choices = contract.parameters.filter((p) => p.kind === 'choice') as Array<{ id: Key; options: string[] }>;
  const defaults: Readonly<T> = Object.freeze({ ...(contract.default as T) });
  const presets = contract.presets as SettingPreset<T>[];
  const byId = new Map(specs.map((s) => [s.id as string, s]));
  const optionsOf = new Map(choices.map((c) => [c.id as string, c.options]));

  /** One value's spec. Throws on a key the contract does not list. */
  function spec(id: NumberKey): SettingSpec<NumberKey> {
    const found = byId.get(id);
    if (!found) throw new Error(`unknown ${name} value: ${id}`);
    return found;
  }

  /**
   * Every key, no other, `enabled` a boolean, each choice one of its options and each
   * value a finite number in its range. Anything else refuses the whole field (and so the
   * project) with one message, the same as PHP's.
   */
  function read(raw: unknown): T {
    if (!isObj(raw)) throw new Error(`${name} must be an object.`);
    const unknown = Object.keys(raw).filter((k) => !(keys as string[]).includes(k));
    if (unknown.length) throw new Error(`${name} has an unknown key: ${unknown.sort()[0]}.`);
    for (const k of keys) if (!(k in raw)) throw new Error(`${name} is missing ${k}.`);
    if (typeof raw.enabled !== 'boolean') throw new Error(`${name} enabled must be true or false.`);
    for (const { id, options } of choices) {
      if (!options.includes(raw[id] as string)) throw new Error(`${name} ${id} must be ${options.join(' or ')}.`);
    }
    for (const s of specs) {
      const v = raw[s.id];
      if (typeof v !== 'number' || !Number.isFinite(v) || v < s.min || v > s.max) {
        throw new Error(`${name} ${s.id} must be a number from ${s.min} to ${s.max}.`);
      }
    }
    // Key order is the contract's, so TS and PHP serialize the same.
    return Object.fromEntries(keys.map((k) => [k, raw[k]])) as T;
  }

  /** Whether a setting is the default (off, default values): then a project omits it. */
  const isDefault = (d: T | undefined): boolean => !d || keys.every((k) => d[k] === defaults[k]);

  /** The engine's vector: `enabled` as 0 or 1, a choice as its index in its options. */
  const vector = (d: T): Float32Array =>
    Float32Array.from(keys.map((k) => {
      if (k === 'enabled') return d.enabled ? 1 : 0;
      const options = optionsOf.get(k);
      return options ? options.indexOf(d[k] as string) : (d[k] as number);
    }));

  /** The preset a setting matches exactly (whether on or off), or null for a custom one. */
  const matchPreset = (d: T): SettingPreset<T> | null =>
    presets.find((p) => (Object.keys(p.values) as Array<Exclude<Key, 'enabled'>>).every((k) => p.values[k] === d[k])) ?? null;

  /** A preset applied: on, with every value the preset's (the contract's `presetRule`). */
  function withPreset(id: string): T {
    const preset = presets.find((p) => p.id === id);
    if (!preset) throw new Error(`No ${name} preset ${id}.`);
    return { enabled: true, ...preset.values } as T;
  }

  /** One value changed, kept in range. Never used to read stored data (that refuses). */
  function withValue(d: T, id: NumberKey, value: number): T {
    const s = spec(id);
    if (!Number.isFinite(value)) return d;
    return { ...d, [id]: Math.min(s.max, Math.max(s.min, value)) };
  }

  return { keys, specs, defaults, presets, spec, read, isDefault, vector, matchPreset, withPreset, withValue };
}
