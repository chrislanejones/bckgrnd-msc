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
