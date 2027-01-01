import type { Snapshot } from './snapshot';
import type { TrackArrangement } from './types';
import type { RenderSettings, renderProject } from './project-renderer';
import type { ArrangementRenderInput, ArrangementRenderResult, ArrangementRenderSettings } from './arrangement-renderer';
import { stemFileName, type StemRenderInput, type StemRenderResult } from './stem-renderer';
import { STEM_LANES } from './stem-writer';
import { crc32, crc32Join, zipLayout } from './zip';
import { NO_ROOM, openScratch } from './scratch';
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
  catch { throw new Error(NO_ROOM); }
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
 * folder called `folder`. No file when every stem is silent.
 *
 * The worker writes the audio to disk (`scratch.ts`) and the ZIP refers to it there, so
 * memory stays level however long the set. Call `release` when nothing reads the ZIP any
 * more. Where a browser can't, each chunk becomes a Blob, which it keeps in memory.
 */
export async function exportStemsZip(input: StemRenderInput, folder: string, bytes: number, signal: AbortSignal, progress: (n: number) => void) {
  const wasm = await engineBytes(signal);
  const scratch = await openScratch(bytes);
  try {
    signal.throwIfAborted();
    let parts: Blob[][] = STEM_LANES.map(() => []);
    const { result, crcs, onDisk } = await inWorker<{ result: StemRenderResult; crcs: number[]; onDisk: boolean }>({ stems: input, folder: scratch?.folder }, wasm, signal, (data, done) => {
      if (data.pcm) parts[data.lane as number]!.push(new Blob([data.pcm as BlobPart]));
      else if (data.restart) parts = STEM_LANES.map(() => []);
      else if (data.stemsResult) done({ result: data.stemsResult as StemRenderResult, crcs: data.crcs as number[], onDisk: !!data.onDisk });
    }, progress);
    if (onDisk) parts = await Promise.all(STEM_LANES.map(async (l) => [await scratch!.file(l.id)]));
    const release = async () => { await scratch?.release(); };
    if (!onDisk || !result.files.length) await release();
    if (!result.files.length) return { blob: null, result, release };
    const zip = zipLayout(result.files.map((f) => ({ name: `${folder}/${stemFileName(f.lane)}`, size: f.bytes, crc: crc32Join(crc32(f.header), crcs[f.lane]!, f.bytes - f.header.length) })));
    const blob = new Blob([...result.files.flatMap((f, i) => [zip.headers[i] as BlobPart, f.header as BlobPart, ...parts[f.lane]!]), zip.end as BlobPart], { type: 'application/zip' });
    if (blob.size !== zip.bytes) throw new Error(`The ZIP is ${blob.size} bytes, not the ${zip.bytes} expected. Export discarded.`);
    await checkReadable(blob, signal);
    return { blob, result, release };
  } catch (e) { await scratch?.release(); throw e; }
}
