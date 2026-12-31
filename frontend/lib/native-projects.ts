import type { ProjectRecord, ProjectStore } from './project-store';
import type { Snapshot } from './snapshot';

// The static (Netlify) build is never the desktop app, whatever the page carries:
// there is no /api/native behind it. Constant-folded out of the static bundle.
export const isDesktop = () => import.meta.env.VITE_STATIC !== '1' && !!document.querySelector('meta[name="bckgrnd-native-token"]');
export async function nativeAction<T = { cancelled?: boolean; path?: string; document?: unknown }>(action: string, body: unknown = {}): Promise<T> {
  const token = import.meta.env.VITE_STATIC === '1' ? undefined : document.querySelector<HTMLMetaElement>('meta[name="bckgrnd-native-token"]')?.content;
  if (!token) throw new Error('Native file actions are available in the installed desktop app.');
  const binary = body instanceof ArrayBuffer;
  const response = await fetch(`/api/native/projects/${action}`, { method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': binary ? 'application/octet-stream' : 'application/json', 'X-Bckgrnd-Token': token },
    body: binary ? body : JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.message ?? `Native action failed (${response.status}).`);
  return result as T;
}
/** ProjectFiles::listing(): the projects, and the names of files that couldn't be read. */
type Listing = { records: ProjectRecord[]; unreadable: string[] };
export class NativeProjectStore implements ProjectStore {
  unreadable: string[] = [];
  async list() { const out = await nativeAction<Listing>('list'); this.unreadable = out.unreadable; return out.records; }
  async write(snapshot: Snapshot, expectedRevision: number) { await nativeAction('write', { snapshot, expectedRevision }); }
  async recover(snapshot: Snapshot) { return (await nativeAction<{ kept?: boolean }>('recover', { snapshot })).kept === true; }
  async remove(id: string) { await nativeAction('remove', { id }); }
}

/** The NativePHP Mobile shell marks its page (mobile/resources/views/platform-head.blade.php). */
export const isMobileShell = () => import.meta.env.VITE_STATIC !== '1' && document.querySelector<HTMLMetaElement>('meta[name="bckgrnd-shell"]')?.content === 'mobile';
async function mobileAction<T = unknown>(action: string, body: unknown = {}): Promise<T> {
  const response = await fetch(`/api/mobile/projects/${action}`, { method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.message ?? `Project storage failed (${response.status}).`);
  return result as T;
}
/** Throws when the phone hasn't room for an export this large (MobileFileController::room). */
export async function mobileRoom(bytes: number): Promise<void> {
  const response = await fetch('/api/mobile/files/room', { method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ bytes }) });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).message ?? `Couldn't check for room (${response.status}).`);
}
/** The phone app's store: the desktop's project files (ProjectFiles), in the app's own storage. */
export class MobileProjectStore implements ProjectStore {
  unreadable: string[] = [];
  async list() { const out = await mobileAction<Listing>('list'); this.unreadable = out.unreadable; return out.records; }
  async write(snapshot: Snapshot, expectedRevision: number) { await mobileAction('write', { snapshot, expectedRevision }); }
  async recover(snapshot: Snapshot) { return (await mobileAction<{ kept?: boolean }>('recover', { snapshot })).kept === true; }
  async remove(id: string) { await mobileAction('remove', { id }); }
}
declare global {
  interface Window {
    BckgrndDesktop?: { onClose(fn: () => void): () => void; confirmClose(): void; onMenu(fn: (action: string) => void): () => void };
  }
}
