export { readSnapshot, snapshotOf, canonical, contentHash, RENDERER_VERSION } from './snapshot';
export type { Snapshot } from './snapshot';
export { renderProject, applyProject, DEFAULT_RENDER } from './project-renderer';
export type { RenderSettings, RenderEngine } from './project-renderer';
export { projectFromTrack, migrateProject } from './contract';
export type { Project } from './contract';
export { resolvedArrangement } from './patterns';
export type { TrackArrangement, TrackSummary } from './types';
// Night 14: the arrangement, compiled and rendered offline by the engine's own player.
// On the runtime for the MCP's arrangement tools; no MCP tool uses it yet.
export {
  renderArrangement, estimateArrangement, compileForRender, renderContext, startProject, wavHeader, formatDuration,
  ARRANGEMENT_TAIL_SECONDS, ARRANGEMENT_MAX_SECONDS, ARRANGEMENT_RATES, ARRANGEMENT_RENDERER_VERSION, DEFAULT_ARRANGEMENT_RENDER,
} from './arrangement-renderer';
export type { ArrangementRenderInput, ArrangementRenderResult, ArrangementRenderSettings, ArrangementEstimate, ArrangementEngine } from './arrangement-renderer';
export { compileArrangement } from './arrangement-playback';
export { validate as validateArrangement, ARRANGEMENT_FORMAT, ARRANGEMENT_VERSION } from './arrangement';
export type { Arrangement, ArrangementEvent } from './arrangement';
// Night 15B: the editor's own rules for the MCP's arrangement tools (ADR-035: one
// implementation). The arrangement editor in the app and the MCP's create/inspect/edit
// tools make, read, snap and refuse edits with exactly these.
export {
  ArrangementEditor, emptyArrangement, openArrangementText, exportArrangement, validateArrangementShape,
  sceneChanges, describeArrangementEvent, eventName, placeLabel, spanOf, landingOf, kindGrid, snapAt, onGrid,
  STEPS_PER_BAR, SCENE_SLOTS, MAX_BARS, SNAPS,
} from './arrangement';
export type {
  Conflict as ArrangementConflict, Result as ArrangementEditResult, InsertProps, InsertKind, UpdateProps, Snap, SceneSlot,
  SceneChange, Opened as OpenedArrangement, SceneEvent, FillEvent, RiseEvent, RepeatEvent, SweepEvent,
} from './arrangement';
export { withFillStyles } from './fills';
export { stepsToSeconds } from './arrangement-playback';
// Night 16: harmony and melodic variation, with the chord editor's own rules (one
// implementation for the app and the MCP).
export {
  withHarmony, harmonyChange, originalHarmony, readHarmony, describe as describeHarmony, chordName, roman, withLength,
  withPreset, chordAt, KEY_NAMES, SCALE_IDS, LENGTHS, PRESETS, HARMONY_LANES,
} from './harmony';
export type { Harmony, ScaleId, Preset as HarmonyPreset } from './harmony';
export { generateMelody, DEFAULT_MELODY, MELODY_GENERATOR, MELODY_LANES } from './melody';
export type { MelodySettings } from './melody';
// Night 23 (1.1): the mix bus compressor's contract, presets and engine vector, so the
// MCP validates and renders a project's `dynamics` with the app's own rules.
export {
  readDynamics, dynamicsVector, dynamicsOf, isDefaultDynamics, matchPreset, withPreset as withDynamicsPreset,
  DYNAMICS_DEFAULT, DYNAMICS_PRESETS, DYNAMICS_SPECS, DYNAMICS_VECTOR,
} from './dynamics';
export type { Dynamics, DynamicsPreset } from './dynamics';
// Night 24 (1.1): the kick sidechain, for the same reason.
export {
  readSidechain, sidechainVector, sidechainOf, isDefaultSidechain, matchSidechainPreset, withSidechainPreset,
  SIDECHAIN_DEFAULT, SIDECHAIN_PRESETS, SIDECHAIN_SPECS, SIDECHAIN_TARGETS, SIDECHAIN_VECTOR,
} from './sidechain';
export type { Sidechain, SidechainPreset } from './sidechain';
// Night 25 (1.1): the loudness contract and what a render reports, so the MCP normalizes a
// project or arrangement export with the app's own rule.
export { checkNormalize, normalizeGainDb, LOUDNESS_TARGETS, LOUDNESS_LIMITS } from './loudness';
export type { NormalizeSettings, LoudnessResult, LoudnessTarget, FileLoudness } from './loudness';
// Night 26 (1.1): what an arrangement's sweeps can move, with their ranges and words.
export { SWEEP_TARGETS, sweepTarget, sweepText } from './sweeps';
export type { SweepSpec } from './sweeps';
// Night 27 (1.1): stems of a project or arrangement render, in step with each other and
// adding up to it, for the MCP to write as files.
export { renderStems, stemFileName, stemBytesUpTo, stemRefusal, STEM_RENDERER_VERSION } from './stem-renderer';
export type { StemRenderInput, StemRenderOptions, StemRenderResult, StemFile } from './stem-renderer';
export { STEM_LANES, STEM_FORMAT, STEM_MAX_SECONDS } from './stem-writer';
export type { StemLane, StemChunk } from './stem-writer';
