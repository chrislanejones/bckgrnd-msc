import { BrowserProjectStore, type ProjectStore } from './project-store';
import { isDesktop, isMobileShell, MobileProjectStore, NativeProjectStore, nativeAction } from './native-projects';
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
}

export interface Platform {
  readonly kind: PlatformKind;
  readonly capabilities: PlatformCapabilities;
  readonly store: ProjectStore;
  /** Ask where to save a project as a file. Without native dialogs there is nothing to ask. */
  chooseProjectFile(snapshot: Snapshot): Promise<{ cancelled: boolean; path?: string }>;
  /** Write a saved project to the file it was saved as, if it has one. Null when it can't have one. */
  updateLinkedFile(snapshot: Snapshot): Promise<{ path?: string } | null>;
  /** Hand a finished file (a WAV) to the user. */
  saveFile(data: Blob | ArrayBuffer, name: string, type: string): Promise<{ cancelled: boolean }>;
}

export function download(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

const NO_DIALOGS: PlatformCapabilities = { nativeFileDialogs: false, revealInFileManager: false };

/** The browser and the phone: no file of the user's own to keep current, files leave as downloads. */
function downloadingPlatform(kind: 'web' | 'mobile', store: ProjectStore): Platform {
  return {
    kind, capabilities: NO_DIALOGS, store,
    async chooseProjectFile() { return { cancelled: false }; },
    async updateLinkedFile() { return null; },
    async saveFile(data, name, type) { download(data, name, type); return { cancelled: false }; },
  };
}

/** NativePHP Desktop: native dialogs through /api/native/projects (NativeProjectController). */
function desktopPlatform(): Platform {
  return {
    kind: 'desktop', capabilities: { nativeFileDialogs: true, revealInFileManager: true }, store: new NativeProjectStore(),
    async chooseProjectFile(snapshot) {
      const out = await nativeAction('save-file', { snapshot });
      return { cancelled: !!out.cancelled, path: out.path };
    },
    async updateLinkedFile(snapshot) { const { path } = await nativeAction('update-file', { snapshot }); return { path }; },
    async saveFile(data) {
      const out = await nativeAction('export', data instanceof Blob ? await data.arrayBuffer() : data);
      return { cancelled: !!out.cancelled };
    },
  };
}

export function detectPlatform(): Platform {
  if (isDesktop()) return desktopPlatform();
  if (isMobileShell()) return downloadingPlatform('mobile', new MobileProjectStore());
  return downloadingPlatform('web', new BrowserProjectStore());
}
