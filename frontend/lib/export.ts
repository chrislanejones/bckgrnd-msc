import type { Snapshot } from './snapshot';
import type { TrackArrangement } from './types';
import type { RenderSettings, renderProject } from './project-renderer';
import type { ArrangementRenderInput, ArrangementRenderResult, ArrangementRenderSettings } from './arrangement-renderer';
import { stemFileName, type StemRenderInput, type StemRenderResult } from './stem-renderer';
import { STEM_LANES } from './stem-writer';
import { crc32, crc32Join, zipLayout } from './zip';
import { verifyEngine } from './build-identity';

async function engineBytes(signal: AbortSignal) {
  const response = await fetch(`/wasm/bckgrnd_msc_engine_bg.wasm?v=${__BUILD_ID__}`, { signal });
  if (!response.ok) throw new Error('WASM asset missing. Reinstall the matching app build.');
  const wasm = await response.arrayBuffer(); signal.throwIfAborted();
  await verifyEngine(wasm); signal.throwIfAborted();
  return wasm;
}

/** Run one render in a fresh worker (a fresh WASM noise stream, independent of live playback). */
function inWorker<T>(message: Record<string, unknown>, wasm: ArrayBuffer, signal: AbortSignal, onData: (data: Record<string, unknown>, done: (v: T) => void) => void, progress: (n: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const worker = new Worker(new URL('../export-worker.ts', import.meta.url), { type: 'module' });
    const finish = () => { worker.terminate(); signal.removeEventListener('abort', abort); };
    const abort = () => { finish(); reject(new DOMException('Export cancelled', 'AbortError')); };
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = (e) => { finish(); reject(new Error(e.message)); };
    worker.onmessage = ({ data }) => {
      if (data.error) { finish(); reject(new Error(data.error)); }
      else if (typeof data.progress === 'number') progress(data.progress);
      else onData(data, (v) => { finish(); resolve(v); });
    };
    worker.postMessage({ wasm, ...message }, [wasm]);
  });
}

export async function exportProject(snapshot: Snapshot, source: TrackArrangement, settings: RenderSettings, signal: AbortSignal, progress: (n: number) => void) {
  const wasm = await engineBytes(signal);
  return inWorker<Awaited<ReturnType<typeof renderProject>>>({ snapshot, source, settings }, wasm, signal,
    (data, done) => { if (data.result) done(data.result as Awaited<ReturnType<typeof renderProject>>); }, progress);
}

/**
 * A Blob is only a promise of its bytes. When the browser runs out of room for them it still
 * has a size, and fails when read, so read the end before saying the export worked.
 */
async function checkReadable(blob: Blob, signal: AbortSignal) {
  try { await blob.slice(-1).arrayBuffer(); }
  catch { throw new Error('There was no room to keep the finished file. Free some space or export less at once.'); }
  signal.throwIfAborted();
}

/**
 * Night 14: render the working arrangement to a WAV `Blob`. The worker streams the PCM
 * out a chunk at a time and keeps none of it; the chunks become the Blob's parts.
 */
export async function exportArrangementWav(input: ArrangementRenderInput, settings: ArrangementRenderSettings, signal: AbortSignal, progress: (n: number) => void) {
  const wasm = await engineBytes(signal);
  const parts: Uint8Array[] = [];
  const result = await inWorker<Omit<ArrangementRenderResult, 'chunks'>>({ arrangement: input, settings }, wasm, signal, (data, done) => {
    if (data.chunk) parts.push(data.chunk as Uint8Array);
    else if (data.arrangementResult) done(data.arrangementResult as Omit<ArrangementRenderResult, 'chunks'>);
  }, progress);
  const blob = new Blob([result.header as BlobPart, ...(parts as BlobPart[])], { type: 'audio/wav' });
  if (blob.size !== result.bytes) throw new Error(`The rendered file is ${blob.size} bytes, not the ${result.bytes} expected. Export discarded.`);
  await checkReadable(blob, signal);
  return { blob, result };
}

/**
 * Night 27: render the stems of the mix or the arrangement and pack them in one ZIP, in a
 * folder called `folder`. No file when every stem is silent. Each chunk becomes a Blob as
 * it arrives, so the audio leaves this page's heap. It is still in memory: Chromium kept
 * nearly all of a 1.5 GB set in its browser process (NIGHT28_SPEC.md).
 */
export async function exportStemsZip(input: StemRenderInput, folder: string, signal: AbortSignal, progress: (n: number) => void) {
  const wasm = await engineBytes(signal);
  let parts: Blob[][] = STEM_LANES.map(() => []);
  const { result, crcs } = await inWorker<{ result: StemRenderResult; crcs: number[] }>({ stems: input }, wasm, signal, (data, done) => {
    if (data.pcm) parts[data.lane as number]!.push(new Blob([data.pcm as BlobPart]));
    else if (data.restart) parts = STEM_LANES.map(() => []);
    else if (data.stemsResult) done({ result: data.stemsResult as StemRenderResult, crcs: data.crcs as number[] });
  }, progress);
  if (!result.files.length) return { blob: null, result };
  const zip = zipLayout(result.files.map((f) => ({ name: `${folder}/${stemFileName(f.lane)}`, size: f.bytes, crc: crc32Join(crc32(f.header), crcs[f.lane]!, f.bytes - f.header.length) })));
  const blob = new Blob([...result.files.flatMap((f, i) => [zip.headers[i] as BlobPart, f.header as BlobPart, ...parts[f.lane]!]), zip.end as BlobPart], { type: 'application/zip' });
  if (blob.size !== zip.bytes) throw new Error(`The ZIP is ${blob.size} bytes, not the ${zip.bytes} expected. Export discarded.`);
  await checkReadable(blob, signal);
  return { blob, result };
}
