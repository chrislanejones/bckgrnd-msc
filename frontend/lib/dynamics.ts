/**
 * The mix bus compressor's project data (Night 23, version 1.1; ADR-037).
 *
 * `contracts/dynamics.json` is the one definition, shared with PHP
 * (`App\Support\Project\Dynamics`), the engine's tests and the MCP. The rules the app, the
 * renderers and the MCP apply to it are `projectSetting()`'s: strict reading (refused
 * whole, never clamped), the engine vector, the presets and how one is applied. The setting is project-global: no scene, take or
 * arrangement event carries it.
 */

import contract from '../../contracts/dynamics.json';
import { projectSetting, type SettingPreset, type SettingSpec } from './project-setting';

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
export type DynamicsKey = keyof Dynamics;
export type DynamicsValueKey = Exclude<DynamicsKey, 'enabled'>;
export type DynamicsSpec = SettingSpec<DynamicsValueKey>;
export type DynamicsPreset = SettingPreset<Dynamics>;

const setting = projectSetting<Dynamics, DynamicsValueKey>('dynamics', contract);

/** The engine's `set_dynamics` order. */
export const DYNAMICS_VECTOR = setting.keys;
export const DYNAMICS_KEYS: readonly DynamicsKey[] = setting.keys;
export const DYNAMICS_DEFAULT = setting.defaults;
export const DYNAMICS_SPECS = setting.specs;
export const DYNAMICS_PRESETS = setting.presets;

export const dynamicsSpec = setting.spec;
/** Read a project's `dynamics` strictly. Mirrors `Dynamics::read()` in PHP. */
export const readDynamics = setting.read;
export const isDefaultDynamics = setting.isDefault;
export const dynamicsVector = setting.vector;
export const { matchPreset, withPreset, withValue } = setting;

/** The project's setting, or the default for a project that has none. */
export function dynamicsOf(project: { dynamics?: Dynamics }): Dynamics {
  return { ...(project.dynamics ?? DYNAMICS_DEFAULT) };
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
