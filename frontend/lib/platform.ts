import { BrowserProjectStore, type ProjectStore } from './project-store';
import { isDesktop, isMobileShell, mobileRoom, MobileProjectStore, NativeProjectStore, nativeAction } from './native-projects';
import { SCRATCH_GRACE_MS } from './scratch';
import type { Snapshot } from './snapshot';

/**
 * The shared platform adapter (ADR-035, Night 17). One interface, one implementation per
 * shell, chosen once from markers the server renders into the page, never from the user
 * agent. Shared code asks the adapter; it doesn't ask which shell it's in.
 *
 * - Storage: where projects live (IndexedDB, desktop project files, the phone's PHP storage).
 * - File access: Save As to a file of the user's choosing, and keeping that file current.
 * - Export: handing a finished file to the user (a native Save dialog, or a download,
 *   which the phone's mobile-shell.js turns into its Save to device / Share sheet).
 *
 * Recovery goes through `store.recover`. The audio lifecycle and sharing on the phone
 * stay in mobile-shell.js (ADR-032), which needs no branch in shared code.
 */
export type PlatformKind = 'web' | 'desktop' | 'mobile';

export interface PlatformCapabilities {
  /** Native Open, Save As and Export dialogs, and a project file the app keeps current. */
  readonly nativeFileDialogs: boolean;
  /** Reveal the project file and open the recovery folder in the OS file manager. */
  readonly revealInFileManager: boolean;
  /** The largest file `saveFile` can hand over. */
  readonly maxExportBytes: number;
}

export interface Platform {
  readonly kind: PlatformKind;
  readonly capabilities: PlatformCapabilities;
  readonly store: ProjectStore;
  /** Ask where to save a project as a file. Without native dialogs there is nothing to ask. */
  chooseProjectFile(snapshot: Snapshot): Promise<{ cancelled: boolean; path?: string }>;
  /** Write a saved project to the file it was saved as, if it has one. Null when it can't have one. */
  updateLinkedFile(snapshot: Snapshot): Promise<{ path?: string } | null>;
  /** Throws, in words for the user, when a file this large won't fit. Asked before rendering it. */
  checkRoom(bytes: number): Promise<void>;
  /**
   * Hand a finished file (a WAV, or a ZIP of stems) to the user. Aborting stops it until the
   * system's own Save dialog is up, and leaves nothing behind. `release` is called once
   * nothing reads `data` any more: at once after an upload, after a while for a download,
   * which never says when it is done. On an error it's the caller's to call.
   */
  saveFile(data: Blob | ArrayBuffer, name: string, type: string, signal: AbortSignal, release?: () => void): Promise<{ cancelled: boolean }>;
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** A ZIP without 64-bit headers (zip.ts) stops here; so does a WAV. */
const MAX_FILE_BYTES = 0xffffffff;
/** The phone's outbox (MobileFileController::MAX_OUT). */
const MAX_PHONE_FILE_BYTES = 768 * 1024 * 1024;

/** The browser and the phone: no file of the user's own to keep current, files leave as downloads. */
function downloadingPlatform(kind: 'web' | 'mobile', store: ProjectStore): Platform {
  return {
    kind, store,
    capabilities: { nativeFileDialogs: false, revealInFileManager: false, maxExportBytes: kind === 'mobile' ? MAX_PHONE_FILE_BYTES : MAX_FILE_BYTES },
    async chooseProjectFile() { return { cancelled: false }; },
    async updateLinkedFile() { return null; },
    async checkRoom(bytes) { if (kind === 'mobile') await mobileRoom(bytes); },
    async saveFile(data, name, type, _signal, release) {
      download(data, name, type);
      if (release) setTimeout(release, SCRATCH_GRACE_MS);
      return { cancelled: false };
    },
  };
}

const EXPORT_PART_BYTES = 8 * 1024 * 1024;

/** NativePHP Desktop: native dialogs through /api/native/projects (NativeProjectController). */
function desktopPlatform(): Platform {
  return {
    kind: 'desktop', capabilities: { nativeFileDialogs: true, revealInFileManager: true, maxExportBytes: MAX_FILE_BYTES }, store: new NativeProjectStore(),
    async chooseProjectFile(snapshot) {
      const out = await nativeAction('save-file', { snapshot });
      return { cancelled: !!out.cancelled, path: out.path };
    },
    async updateLinkedFile(snapshot) { const { path } = await nativeAction('update-file', { snapshot }); return { path }; },
    async checkRoom(bytes) { await nativeAction('export-room', { bytes }); },
    // In pieces: PHP takes one request whole, in memory, and stems run to hundreds of MB.
    async saveFile(data, name, _type, signal, release) {
      const blob = data instanceof Blob ? data : new Blob([data]);
      const id = crypto.randomUUID();
      try {
        for (let at = 0; at < blob.size; at += EXPORT_PART_BYTES) {
          signal.throwIfAborted();
          await nativeAction(`export-part?id=${id}&offset=${at}`, await blob.slice(at, at + EXPORT_PART_BYTES).arrayBuffer());
        }
        signal.throwIfAborted();
      } catch (e) {
        await nativeAction('export-discard', { id }).catch(() => {});
        throw e;
      }
      release?.(); // PHP has its own copy: the disk needs room for two, never three.
      const out = await nativeAction('export', { id, size: blob.size, name });
      return { cancelled: !!out.cancelled };
    },
  };
}

export function detectPlatform(): Platform {
  if (isDesktop()) return desktopPlatform();
  if (isMobileShell()) return downloadingPlatform('mobile', new MobileProjectStore());
  return downloadingPlatform('web', new BrowserProjectStore());
}
