/**
 * Room on disk for an export being made: the origin private file system, storage only this
 * app can see. A set of stems is up to 1.5 GB, and Blobs of it stay in the browser's memory;
 * a Blob of a file here is only a reference, read from disk when it is saved.
 *
 * | Rule | What it does |
 * |---|---|
 * | One folder per export | Under `exports/`, held by a Web Lock while its page is open |
 * | Taken away | By `release`, or by `sweepScratch` when a page closed or crashed first |
 * | Not available | `openScratch` returns null and the export stays in memory, as before |
 *
 * Every shell's browser engine has it. A private window may not, or may allow little.
 */

// Not in TypeScript's DOM library: a worker's file handle, and listing a folder.
interface SyncAccessHandle {
  write(bytes: Uint8Array<ArrayBuffer>, options: { at: number }): number;
  truncate(size: number): void | Promise<void>;
  flush(): void | Promise<void>;
  close(): void | Promise<void>;
}
type WorkerFileHandle = FileSystemFileHandle & { createSyncAccessHandle(): Promise<SyncAccessHandle> };
type ListedDirectory = FileSystemDirectoryHandle & { keys(): AsyncIterable<string> };

const ROOT = 'exports';
/** A download can still be reading its files after its page has gone. */
export const SCRATCH_GRACE_MS = 30 * 60_000;
export const NO_ROOM = 'There was no room to keep the finished file. Free some space or export less at once.';

const lockName = (folder: string) => `bckgrnd-msc:${ROOT}/${folder}`;
/** Whether this browser can hold an export on disk. Asked before checking the disk for room. */
export const hasScratch = () => typeof navigator.storage?.getDirectory === 'function' && !!navigator.locks;

export type Scratch = {
  folder: string;
  /** A finished file, once its writer has closed. */
  file(name: string): Promise<File>;
  /** Delete it all. Safe to call twice; what can't go now, `sweepScratch` takes later. */
  release(): Promise<void>;
};

async function remove(folder: string): Promise<boolean> {
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT);
    await root.removeEntry(folder, { recursive: true });
    return true;
  } catch (e) { return (e as Error).name === 'NotFoundError'; }
}

/** A folder with room for `bytes`, or null where the browser can't give one. */
export async function openScratch(bytes: number): Promise<Scratch | null> {
  if (!hasScratch()) return null;
  try {
    await sweepScratch();
    const { quota, usage } = await navigator.storage.estimate();
    if (quota !== undefined && quota - (usage ?? 0) < bytes) return null;
    const folder = `${Date.now()}-${crypto.randomUUID()}`;
    let unlock!: () => void;
    // Held before the folder exists, so no other page's sweep can find it unheld.
    await new Promise<void>((held, failed) => {
      navigator.locks.request(lockName(folder), () => { held(); return new Promise<void>((r) => { unlock = r; }); }).catch(failed);
    });
    let dir: FileSystemDirectoryHandle;
    try {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT, { create: true });
      dir = await root.getDirectoryHandle(folder, { create: true });
    } catch (e) { unlock(); throw e; }
    let released: Promise<void> | null = null;
    return {
      folder,
      file: async (name) => (await dir.getFileHandle(name)).getFile(),
      release: () => released ??= (async () => {
        // A worker stopped part-way lets go of its files a moment later.
        for (let i = 0; i < 20 && !(await remove(folder)); i++) await new Promise((r) => setTimeout(r, 100));
        unlock();
      })(),
    };
  } catch { return null; }
}

/** Delete what closed or crashed pages left. Never another open page's export. */
export async function sweepScratch(now = Date.now()): Promise<void> {
  if (!hasScratch()) return;
  try {
    const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT);
    const folders: string[] = [];
    for await (const name of (root as ListedDirectory).keys()) folders.push(name);
    for (const folder of folders) {
      if (now - Number.parseInt(folder, 10) < SCRATCH_GRACE_MS) continue;
      await navigator.locks.request(lockName(folder), { ifAvailable: true }, async (lock) => { if (lock) await remove(folder); });
    }
  } catch { /* nothing was ever exported here, or the browser won't say */ }
}

/** The export worker's side: files written straight to disk, a chunk at a time. */
export class ScratchWriter {
  private readonly at: number[];
  private constructor(private readonly handles: SyncAccessHandle[]) { this.at = handles.map(() => 0); }

  /** Null where the browser's workers can't write files this way. */
  static async open(folder: string, names: readonly string[]): Promise<ScratchWriter | null> {
    const handles: SyncAccessHandle[] = [];
    try {
      const root = await (await navigator.storage.getDirectory()).getDirectoryHandle(ROOT);
      const dir = await root.getDirectoryHandle(folder);
      for (const name of names) handles.push(await (await dir.getFileHandle(name, { create: true }) as WorkerFileHandle).createSyncAccessHandle());
      return new ScratchWriter(handles);
    } catch { for (const h of handles) void h.close(); return null; }
  }

  write(file: number, bytes: Uint8Array<ArrayBuffer>) {
    let wrote: number;
    try { wrote = this.handles[file]!.write(bytes, { at: this.at[file]! }); }
    catch (e) { throw (e as Error).name === 'QuotaExceededError' ? new Error(NO_ROOM) : e; }
    if (wrote !== bytes.length) throw new Error(NO_ROOM);
    this.at[file]! += wrote;
  }

  /** Write every file again from its start. */
  restart() { this.at.fill(0); }

  /** Before the page reads them. Older browsers answer with promises. */
  async close() {
    for (const [i, h] of this.handles.entries()) {
      try { await h.truncate(this.at[i]!); await h.flush(); } catch { throw new Error(NO_ROOM); } finally { await h.close(); }
    }
  }
}
