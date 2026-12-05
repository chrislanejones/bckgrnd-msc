import { Engine, initSync } from '@wasm';
import { renderProject } from './lib/project-renderer';
import { renderArrangement } from './lib/arrangement-renderer';
self.onmessage = async ({ data }) => {
  try {
    initSync({ module: data.wasm });
    if (data.arrangement) {
      // Night 14: the arrangement, streamed out a chunk at a time so the worker's
      // memory stays constant however long it is.
      const result = await renderArrangement(Engine, data.arrangement, data.settings, {
        progress: (progress) => self.postMessage({ progress }),
        chunk: (pcm) => self.postMessage({ chunk: pcm }, { transfer: [pcm.buffer] }),
      });
      self.postMessage({ arrangementResult: { ...result, chunks: [] } });
      return;
    }
    const result = await renderProject(Engine, data.snapshot, data.source, data.settings, undefined,
      (progress) => self.postMessage({ progress }));
    self.postMessage({ result }, { transfer: [result.wav.buffer] });
  } catch (e) { self.postMessage({ error: (e as Error).message }); }
};
