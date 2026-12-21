import { useEffect, useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import type { useProjects } from '../lib/projects';
import { fromNewerApp, type ProjectRecord } from '../lib/project-store';
import { PROJECT_VERSION } from '../lib/contract';
import { asCurrentVersion, canonical } from '../lib/snapshot';
import { StatusIndicator } from './controls';
import { ExportGroup } from './ExportSource';

export function ProjectMenu({ projects: p }: { projects: ReturnType<typeof useProjects> }) {
  const dialog = useRef<HTMLDialogElement>(null);
  // The desktop File menu opens projects with this dialog shut. The warning still has to be seen.
  useEffect(() => { if (p.sourceWarning && !dialog.current?.open) dialog.current?.showModal(); }, [p.sourceWarning]);
  return <>
    <button type="button" className="save-status" onClick={() => { void p.list(); dialog.current?.showModal(); }} aria-label={`Projects · ${p.status}`} title={p.status}>
      <FolderOpen className="save-status-icon size-4" aria-hidden />
      <StatusIndicator state={p.indicator.state} label={p.indicator.label} />
    </button>
    <dialog ref={dialog} className="project-dialog" aria-label="Projects">
      <div className="project-dialog-head"><h2>Projects</h2><button onClick={() => dialog.current?.close()} aria-label="Close projects">Close</button></div>
      <ProjectPanel projects={p} />
    </dialog>
  </>;
}

/** The transport's projects button where Projects is a page of its own (the phone app). */
export function ProjectStatusButton({ projects: p, onOpen, current }: { projects: ReturnType<typeof useProjects>; onOpen: () => void; current: boolean }) {
  return (
    <button type="button" className="save-status" onClick={onOpen} aria-current={current ? 'page' : undefined} aria-label={`Projects · ${p.status}`} title={p.status}>
      <FolderOpen className="save-status-icon size-4" aria-hidden />
      <StatusIndicator state={p.indicator.state} label={p.indicator.label} />
    </button>
  );
}

/** What the Projects dialog holds: name, save, files, export and the saved list. */
export function ProjectPanel({ projects: p }: { projects: ReturnType<typeof useProjects> }) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  // What is being typed, spaces included. The project keeps the trimmed name.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  return <>
      <label>Project name<input aria-label="Project name" value={nameDraft ?? p.name} onChange={(e) => { setNameDraft(e.target.value); p.rename(e.target.value); }} onBlur={() => setNameDraft(null)} /></label>
      <p role="status" data-testid="project-status" className="project-status">{p.notice || p.status}</p>
      {p.blocked && <p>{p.blocked}</p>}
      {p.sourceWarning && <p role="alert" data-testid="source-warning">{p.sourceWarning}</p>}
      {/* Three jobs, three rows: keep this project, move it as a file, render audio. */}
      <div className="project-actions">
        <div className="project-group" role="group" aria-label="Save">
          <span className="control-label" aria-hidden="true">Save</span>
          <div className="project-group-row">
            <button className="project-primary" disabled={!!p.blocked} onClick={() => void p.save()}>Save project</button>
            <button disabled={!!p.blocked} onClick={() => void p.save(true)}>Save As</button>
            <button disabled={!!p.blocked} onClick={() => void p.fresh()}>New project</button>
          </div>
        </div>
        <div className="project-group" role="group" aria-label="Project file">
          <span className="control-label" aria-hidden="true">Project file</span>
          <div className="project-group-row">
            <button disabled={!!p.blocked} onClick={() => p.native ? void p.nativeOpen() : file.current?.click()}>Import project file</button>
            <button disabled={!!p.blocked} onClick={() => void p.projectFile()}>Download project file</button>
            {p.native && <button onClick={() => void p.recoveryFolder()}>Open Recovery Folder</button>}
          </div>
        </div>
        <ExportGroup p={p} />
      </div>
      <input hidden type="file" ref={file} accept=".json" aria-label="Import project file" onChange={async (e) => {
        const f = e.target.files?.[0]; if (!f) return;
        try { await p.open(JSON.parse(await f.text())); setError(''); } catch (err) { setError((err as Error).message); }
        e.target.value = '';
      }} />
      {error && <p role="alert">{error}</p>}
      <p className="text-xs text-muted">Saved on this device. Download a project file to move it to the desktop or MCP. A/B captures stay in this session; Keep current or capture a scene to preserve a comparison.</p>
      <p className="text-xs text-muted">Build <code title={__BUILD_ID__}>{__BUILD_ID__.slice(0, 12)}</code> · project v{PROJECT_VERSION} · snapshot v1</p>
      {p.records.length === 0 && <p className="empty-note" data-testid="projects-empty">No saved projects yet. Save project keeps this one on this device.</p>}
      <ul>{[...p.records].sort((x, y) => lastTouched(y) - lastTouched(x)).map((r) => {
        const s = r.current ?? r.recovery!;
        const when = new Date(lastTouched(r));
        return <li key={s.id}>
          <span>{s.project.name} · r{s.revision} · <time dateTime={when.toISOString()}>{shortDate(when)}</time></span>
          {r.current && <button disabled={!!p.blocked} onClick={() => {
            // Editing the saved copy eventually replaces the unsaved one, unless a newer app
            // wrote it: the store keeps that one, so there's nothing to warn about here.
            // Unsaved work is normally above the saved revision. After a rollback and back,
            // the older app may have saved past it without it, so a lower one is warned too.
            const cur = r.current!; const rec = r.recovery;
            const unsaved = rec && !fromNewerApp(rec) && (rec.revision > cur.revision || canonical(asCurrentVersion(rec.project)) !== canonical(asCurrentVersion(cur.project)));
            const ask = !unsaved ? '' : rec.revision > cur.revision
              ? `${s.project.name} has unsaved work at r${rec.revision}. Open the older saved r${cur.revision} anyway? Editing it will replace that work. Choose Cancel, then Recover, to keep it.`
              : `${s.project.name} has unsaved work at r${rec.revision} that the saved r${cur.revision} doesn't include. It was left before the app was rolled back. Open the saved r${cur.revision} anyway? Editing it will replace that work. Choose Cancel, then Recover, to keep it.`;
            if (!ask || window.confirm(ask)) void p.open(cur);
          }}>Open</button>}
          {r.recovery && <button disabled={!!p.blocked} title={`Unsaved work from ${shortDate(new Date(r.recovery.savedAt))}`} onClick={() => void p.open(r.recovery)}>Recover r{r.recovery.revision}</button>}
          {r.previous && <button disabled={!!p.blocked} onClick={() => void p.open(r.previous)}>Previous r{r.previous.revision}</button>}
          <button onClick={() => { if (window.confirm(`Delete saved copies of ${s.project.name}?`)) void p.remove(s.id); }}>Delete</button>
        </li>;
      })}</ul>
  </>;
}

/** The newest time anything in a row was written (a save or a recovery copy), in ms. */
function lastTouched(r: ProjectRecord): number {
  return Math.max(...[r.current, r.recovery].map((s) => (s ? Date.parse(s.savedAt) || 0 : 0)));
}

/** MM-DD-YYYY h:mm AM, the house format for a date a person reads. */
function shortDate(d: Date): string {
  const p2 = (n: number) => String(n).padStart(2, '0');
  const h = d.getHours() % 12 || 12;
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${d.getFullYear()} ${h}:${p2(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`;
}
