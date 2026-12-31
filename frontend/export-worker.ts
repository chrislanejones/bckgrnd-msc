import { Engine, initSync } from '@wasm';
import { renderProject } from './lib/project-renderer';
import { renderArrangement } from './lib/arrangement-renderer';
import { renderStems } from './lib/stem-renderer';
import { STEM_LANES } from './lib/stem-writer';
import { crc32 } from './lib/zip';
import { ScratchWriter } from './lib/scratch';
self.onmessage = async ({ data }) => {
  try {
    initSync({ module: data.wasm });
    if (data.stems) {
      // Night 27: every stem's audio, and what the ZIP around it needs. Straight to disk
      // where the page made room there; otherwise to the page, a chunk at a time.
      const crcs = STEM_LANES.map(() => 0);
      const disk = data.folder ? await ScratchWriter.open(data.folder, STEM_LANES.map((l) => l.id)) : null;
      const result = await renderStems(Engine, data.stems, {
        progress: (progress) => self.postMessage({ progress }),
        restart: () => { crcs.fill(0); if (disk) disk.restart(); else self.postMessage({ restart: true }); },
        chunk: (lane, pcm) => {
          crcs[lane] = crc32(pcm, crcs[lane]);
          if (disk) disk.write(lane, pcm); else self.postMessage({ lane, pcm }, { transfer: [pcm.buffer] });
        },
      });
      await disk?.close();
      self.postMessage({ stemsResult: result, crcs, onDisk: !!disk });
      return;
    }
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
