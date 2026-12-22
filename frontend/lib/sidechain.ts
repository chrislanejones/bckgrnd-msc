/**
 * The kick sidechain's project data (Night 24, version 1.1; ADR-038).
 *
 * `contracts/sidechain.json` is the one definition, shared with PHP
 * (`App\Support\Project\Sidechain`), the engine's tests and the MCP; the rules are
 * `projectSetting()`'s, as the compressor's are. The setting is project-global: no scene,
 * take or arrangement event carries it. It is not the built-in pump of the tracks, and
 * not the MCP's ducking under a narration.
 */

import contract from '../../contracts/sidechain.json';
import { projectSetting, type SettingPreset } from './project-setting';

export type SidechainTarget = 'bass' | 'music';
export type Sidechain = {
  enabled: boolean;
  target: SidechainTarget;
  amountDb: number;
  attackMs: number;
  releaseMs: number;
  mix: number;
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  keyHpfHz: number;
};
export type SidechainValueKey = Exclude<keyof Sidechain, 'enabled' | 'target'>;
export type SidechainPreset = SettingPreset<Sidechain>;

const setting = projectSetting<Sidechain, SidechainValueKey>('sidechain', contract);

/** The engine's `set_sidechain` order. */
export const SIDECHAIN_VECTOR = setting.keys;
export const SIDECHAIN_DEFAULT = setting.defaults;
export const SIDECHAIN_SPECS = setting.specs;
export const SIDECHAIN_PRESETS = setting.presets;
export const SIDECHAIN_TARGETS = contract.targets as Array<{ id: SidechainTarget; label: string; stems: string[] }>;

export const sidechainSpec = setting.spec;
/** Read a project's `sidechain` strictly. Mirrors `Sidechain::read()` in PHP. */
export const readSidechain = setting.read;
export const isDefaultSidechain = setting.isDefault;
export const sidechainVector = setting.vector;
export const matchSidechainPreset = setting.matchPreset;
export const withSidechainPreset = setting.withPreset;
export const withSidechainValue = setting.withValue;

/** The project's setting, or the default for a project that has none. */
export function sidechainOf(project: { sidechain?: Sidechain }): Sidechain {
  return { ...(project.sidechain ?? SIDECHAIN_DEFAULT) };
}
