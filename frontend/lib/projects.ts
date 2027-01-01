import { useEffect, useRef, useState } from 'react';
import { fetchTrack } from './api';
import type { Instrument } from './instrument';
import { fromNewerApp, type ProjectRecord } from './project-store';
import { asCurrentVersion, canonical, readSnapshot, snapshotOf, type Snapshot } from './snapshot';
import { DEFAULT_RENDER } from './project-renderer';
import { exportArrangementWav, exportProject, exportStemsZip } from './export';
import { STEM_LANES } from './stem-writer';
import type { StemRenderInput } from './stem-renderer';
import { DEFAULT_ARRANGEMENT_RENDER, estimateArrangement, formatDuration, type ArrangementRenderInput, type ArrangementRenderSettings } from './arrangement-renderer';
import type { Arrangement } from './arrangement';
import { LOUDNESS_TARGETS, lufsText, peakText, type LoudnessResult } from './loudness';
import type { Project } from './contract';
import { fileNamePart } from './file-name';
import { stemBytesUpTo } from './stem-renderer';
import { isPending } from './scenes';
import { nativeAction } from './native-projects';
import { hasScratch, sweepScratch } from './scratch';
import { detectPlatform, download, type Platform } from './platform';

export { download };

const RECOVERY_DELAY_MS = 400;

/** How long an export of the current mix is: 64 beats. */
const mixSeconds = (bpm: number) => (64 * 60) / bpm;

/** What an export's notice says about its loudness: the file's reading, then any shortfall. */
function loudnessNote(l: LoudnessResult | null): string {
  if (!l) return '';
  const read = l.integratedLufs === null || l.truePeakDbtp === null ? '' : ` · ${lufsText(l.integratedLufs)}, ${peakText(l.truePeakDbtp)}`;
  return `${read}${l.normalize?.note ? ` · ${l.normalize.note}` : ''}`;
}

export function useProjects(inst: Instrument) {
  // The shell's adapter (platform.ts), chosen once. Shared code below asks it, not the shell.
  const [platform] = useState<Platform>(detectPlatform);
  const store = useRef(platform.store);
  // `pristine` is a track nobody has touched: nothing to save, recover or warn about.
  const state = useRef({ id: crypto.randomUUID() as string, trackId: '', source: -1, name: '', revision: 1, saved: 0, pristine: true, content: '', project: null as Project | null,
    // The highest revision of unsaved work this composition was opened over. The first edit goes above it.
    floor: 0 });
  const nextRevision = () => Math.max(state.current.revision, state.current.floor) + 1;
  const isDirty = () => !state.current.pristine && state.current.saved !== state.current.revision;
  const loading = useRef(false), saving = useRef(false);
  const [noticeText, setNoticeText] = useState('');
  // A notice describes one revision. "Saved" must not outlive the next edit.
  const noticeAt = useRef(0);
  // `at` is the revision the notice is about; it shows only while that is the current one.
  const setNotice = (text: string, at = state.current.revision) => { noticeAt.current = at; setNoticeText(text); };
  // Edits not yet known to be in a copy, exactly as made. A track change replaces what is on
  // screen, and may come before their recovery copy is due (or while `blocked` holds it back).
  const unkept = useRef<{ id: string; revision: number; name: string; project: Project; track: NonNullable<Instrument['track']>; source: number } | null>(null);
  const saveError = useRef<{ revision: number; reason: string } | null>(null);
  // The project opened against newer library data than it was saved with.
  const [sourceWarning, setSourceWarning] = useState<{ id: string; text: string } | null>(null);
  // Desktop: the app's copy saved, but the file the project was saved as didn't update.
  const fileBehind = useRef(false);
  const seenProject = useRef<unknown>(null);
  const [records, setRecords] = useState<ProjectRecord[]>([]);
  const [unreadable, setUnreadable] = useState<readonly string[]>([]);
  const [, refresh] = useState(0);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  // How loud exports come out: a target's id, or null for as mixed. A choice for this
  // window's exports, not project data (contracts/loudness.json).
  const [exportTarget, setExportTarget] = useState<string | null>(null);
  const target = LOUDNESS_TARGETS.find((t) => t.id === exportTarget);
  const normalize = target ? { targetLufs: target.targetLufs, truePeakDbtp: target.truePeakDbtp } : null;
  const exportJob = useRef<AbortController | null>(null);
  const closing = useRef(false);
  const exportFinished = useRef<Promise<void> | null>(null);
  const p = inst.project;
  const current = state.current;
  // Identity changes on a source handover; no autosave ever consults liveDeck.
  // Any source load is a new composition, even the track already loaded: it resets the
  // edits, so it must not replace the recovery copy of the work it just discarded. Counted
  // (`sourceEpoch`), because loading a track twice gives the same cached object.
  if (p && !loading.current && (p !== seenProject.current || current.source !== inst.sourceEpoch)) {
    const content = canonical(p);
    const sameSource = current.trackId === p.trackId && current.source === inst.sourceEpoch;
    // What a playing arrangement's sweeps move isn't an edit until it stops, so it is looked
    // at again on every render until then: `seenProject` stays behind.
    const sweeping = sameSource && current.content !== content && inst.swept.absorbs(current.project, p);
    if (!sweeping) seenProject.current = p;
    if (!sameSource) {
      Object.assign(current, { id: crypto.randomUUID(), trackId: p.trackId, source: inst.sourceEpoch, name: p.name, revision: 1, saved: 0, pristine: true, content, project: p, floor: 0 });
    } else if (current.content !== content && !sweeping) { current.content = content; current.project = p; current.revision = nextRevision(); current.pristine = false; }
  }
  const dirty = isDirty();
  const blocked = inst.mixing ? 'Available after mix' : isPending(inst.sceneRequest) ? 'Waiting for scene confirmation' : inst.compare?.listening ? 'Keep current or exit comparison first' : null;
  const latest = useRef(inst); latest.current = inst;

  async function snapshot(): Promise<Snapshot> {
    const i = latest.current;
    if (!i.project || !i.track) throw new Error('No project is open.');
    // A revision is one piece of music. While sweeps move the controls it is the one they
    // started from; where they end up becomes the next revision.
    const project = i.swept.absorbs(state.current.project, i.project) ? state.current.project! : i.project;
    return snapshotOf({ ...project, name: state.current.name }, i.track, state.current.id, state.current.revision);
  }
  /**
   * `after` is the notice of a write that just succeeded: keep it, and add only that the list
   * failed. Kept only if nothing changed while the list loaded, or "Saved" would describe an
   * edit it never saved (setNotice stamps the current revision).
   */
  async function list(after = '') {
    const at = { id: state.current.id, revision: state.current.revision };
    try { setRecords(await store.current.list()); setUnreadable(store.current.unreadable ?? []); }
    catch (e) {
      const same = state.current.id === at.id && state.current.revision === at.revision;
      setNotice(after && same ? `${after} · the project list couldn't be loaded (${reasonOf(e)}).` : listUnavailable(e));
    }
  }
  useEffect(() => { void sweepScratch(); }, []);
  useEffect(() => { void list().catch((e: Error) => setNotice(listUnavailable(e))); }, []);
  // The revision says what there is to keep. `p` itself also moves with a sweep, many times a
  // second, and would put the write off for as long as it plays.
  const hasProject = !!p;
  const flushRecovery = useRef<(() => void) | null>(null);
  /** The copy of these edits is written, or saved: nothing is owed for them any more. */
  const settled = (s: Snapshot) => { if (unkept.current?.id === s.id && unkept.current.revision <= s.revision) unkept.current = null; };
  async function keepUnkept() {
    const left = unkept.current; if (!left) return;
    unkept.current = null;
    const gone = () => state.current.id !== left.id;
    // Still open (the page was only hidden): owed until something keeps it, or it is replaced.
    const lost = (why: string) => { if (gone()) setNotice(`The last changes to ${left.name} have no recovery copy${why}.`); else unkept.current ??= left; };
    try {
      const s = await snapshotOf({ ...left.project, name: left.name }, left.track, left.id, left.revision);
      if (!(await store.current.recover(s))) lost(', because another window saved or kept different work for it');
    } catch (e) { lost(` (${reasonOf(e)})`); }
  }
  // While A or B is heard, the screen holds an audition, not the work: what came before stays owed.
  const auditioning = !!inst.compare?.listening;
  useEffect(() => {
    if (loading.current) return;
    if (unkept.current && unkept.current.source !== current.source) void keepUnkept();
    if (!dirty) unkept.current = null;
    else if (current.project && inst.track && !auditioning) {
      unkept.current = { id: current.id, revision: current.revision, name: current.name, project: current.project, track: inst.track, source: current.source };
    }
  }, [hasProject, current.id, current.revision, dirty, auditioning]);
  useEffect(() => {
    if (!hasProject || !dirty || loading.current || blocked) return;
    // A fader drag is a revision per tick; hash and write once it settles.
    flushRecovery.current = () => {
      flushRecovery.current = null;
      void snapshot().then(async (s) => {
        // Only while it is still this revision: a later save or edit has its own outcome.
        const kept = await store.current.recover(s);
        if (kept) settled(s);
        else if (isDirty() && state.current.id === s.id && state.current.revision === s.revision) setNotice(`${NOT_KEPT} Save As keeps them as a new project.`);
      }).catch((e: Error) => setNotice(`Couldn't write the recovery copy (${e.message}). Save, or Download project file, to keep this work.`));
    };
    const timer = window.setTimeout(() => flushRecovery.current?.(), RECOVERY_DELAY_MS);
    return () => { window.clearTimeout(timer); flushRecovery.current = null; };
  }, [hasProject, current.id, current.revision, dirty, blocked]);
  // Leaving must not wait out the delay. Hidden comes first and leaves time to finish
  // the write; pagehide is the last chance, and the browser may still cut it short.
  useEffect(() => {
    const flush = () => { if (flushRecovery.current) flushRecovery.current(); else void keepUnkept(); };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); };
  }, []);
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (!closing.current && (isDirty() || exportJob.current || latest.current.arrangement.dirty || latest.current.recording.takeUnsaved())) { e.preventDefault(); e.returnValue = ''; }
    };
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []);

  /** The store is the app's copy. A project saved as a file keeps that file current too. */
  async function updateLinkedFile(s: Snapshot): Promise<string> {
    try {
      const linked = await platform.updateLinkedFile(s);
      if (!linked) return '';
      fileBehind.current = false;
      return linked.path ? ` · ${linked.path}` : '';
    } catch (e) {
      fileBehind.current = true;
      return ` in the app. The project file was not updated: ${(e as Error).message}`;
    }
  }

  async function save(as = false): Promise<Snapshot | null> {
    if (blocked) { setNotice(blocked); saveError.current = { revision: state.current.revision, reason: blocked }; return null; }
    if (saving.current || loading.current) return null;
    // Nothing new: writing again would turn the only rollback copy into this one.
    if (!as && state.current.saved === state.current.revision) {
      const s = await snapshot();
      const fileNote = fileBehind.current ? await updateLinkedFile(s) : '';
      setNotice(`Saved ${s.project.name} · r${s.revision}${fileNote}`, state.current.id === s.id ? s.revision : -1);
      return s;
    }
    saving.current = true;
    try {
      const originId = state.current.id, originRevision = state.current.revision;
      const expected = as ? 0 : state.current.saved;
      const s = await snapshot();
      if (as) { s.id = crypto.randomUUID(); s.revision = 1; }
      let chosenFile = '';
      if (as) {
        const out = await platform.chooseProjectFile(s);
        if (out.cancelled) return null;
        chosenFile = out.path ? ` · ${out.path}` : '';
      }
      setNotice(`Saving ${s.project.name} · r${s.revision}…`);
      await store.current.write(s, expected);
      // A late completion can only mark the captured identity/revision saved.
      if (as && state.current.id === originId) Object.assign(state.current, { id: s.id, revision: s.revision + state.current.revision - originRevision, saved: s.revision, pristine: false, floor: 0 });
      else if (state.current.id === s.id) Object.assign(state.current, { saved: s.revision, pristine: false });
      saveError.current = null;
      // Saved with the library data it was checked against, so there's nothing left to warn about.
      setSourceWarning(null);
      const fileNote = as ? chosenFile : await updateLinkedFile(s);
      // An edit during the write is a newer revision: "Saved" describes s.revision only, and
      // none at all if another project was opened meanwhile.
      const savedAt = state.current.id === s.id ? s.revision : -1;
      const done = `Saved ${s.project.name} · r${s.revision}${fileNote}`;
      setNotice(done, savedAt); await list(savedAt === state.current.revision ? done : ''); refresh((v) => v + 1);
      return s;
    } catch (e) {
      saveError.current = { revision: state.current.revision, reason: (e as Error).message };
      setNotice(`Save failed: ${(e as Error).message} Your work is still open.`);
      refresh((v) => v + 1);
      return null;
    }
    finally { saving.current = false; }
  }

  async function open(raw: unknown, pristine = false) {
    if (blocked || loading.current || saving.current) return;
    try {
      // Validate all dependencies before changing anything in memory.
      let sourceChanged = false;
      const s = await readSnapshot(raw, latest.current.tracks, async (id) => (await fetchTrack(id)).track, () => { sourceChanged = true; });
      // Read storage before touching anything: a failure here must leave the open
      // project and its identity paired, or the next Save overwrites the wrong one.
      if (isDirty()) {
        const name = state.current.name;
        const copy = await snapshot();
        const kept = await store.current.recover(copy);
        if (!kept && !window.confirm(`${name}: ${NOT_KEPT}\n\nOpen ${s.project.name} anyway and lose them? Choose Cancel, then Save As, to keep them.`)) return;
        settled(copy); // Kept, or given up just now.
      }
      const record = (await store.current.list()).find((r) => (r.current ?? r.recovery)?.id === s.id);
      const stored = record?.current;
      // Editing what opens now replaces the project's unsaved work, so ask first. Not when a
      // newer app wrote it: the store keeps that one.
      const unsaved = record?.recovery && !fromNewerApp(record.recovery) ? record.recovery : undefined;
      if (unsaved && replacesUnsaved(s, unsaved, stored) && !window.confirm(askReplace(s, unsaved, stored))) return;
      loading.current = true;
      await latest.current.openProject(s.project);
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      // Same music as the saved copy is that saved copy, whichever revision was opened.
      // Anything else continues above it, so it can always be saved.
      // A changed source is new work too: Save records it against today's library.
      // A stored v3 revision read as v4 is still that revision: opening it is not an
      // edit, so nothing writes over the user's v3 copy until they save.
      // Other music than the project's unsaved work starts above that work too, or the store
      // would refuse its recovery copies.
      // The same music is that work, at its revision.
      const above = !unsaved ? 0 : canonical(asCurrentVersion(unsaved.project)) === canonical(s.project) ? unsaved.revision : unsaved.revision + 1;
      const revision = sourceChanged ? Math.max(s.revision, stored?.revision ?? 0, unsaved?.revision ?? 0) + 1
        : !stored ? Math.max(s.revision, above) : canonical(asCurrentVersion(stored.project)) === canonical(s.project) ? stored.revision : Math.max(s.revision, stored.revision + 1, above);
      seenProject.current = latest.current.project;
      Object.assign(state.current, { id: s.id, trackId: s.project.trackId, source: latest.current.sourceEpoch, name: s.project.name, revision, saved: stored?.revision ?? 0, pristine, content: canonical(latest.current.project), project: latest.current.project, floor: unsaved?.revision ?? 0 });
      setNotice(`Opened ${s.project.name} · r${s.revision} · stopped`);
      fileBehind.current = false;
      setSourceWarning(sourceChanged ? { id: s.id, text: `The ${s.project.trackId} track has changed in the library since ${s.project.name} was saved, so it may sound different. Your mix and edits are all here. Have a listen, then Save to keep it with the new track.` } : null);
    } catch (e) { setNotice(`Open failed: ${reasonOf(e)}`); }
    finally { loading.current = false; refresh((v) => v + 1); }
  }

  /**
   * One export: the one job slot, its progress, cancel and quit guard, handing the file
   * over and saying what happened. `render` runs in this same synchronous turn, so what it
   * captures before its first `await` is one moment of the project.
   */
  async function exporting(render: (signal: AbortSignal) => Promise<{ data: Blob | ArrayBuffer; name: string; type: string; said: string; release?: () => Promise<void> } | { said: string }>) {
    if (blocked || exportJob.current || loading.current) return;
    const controller = new AbortController(); exportJob.current = controller; setExportProgress(0);
    let finish!: () => void; exportFinished.current = new Promise<void>((resolve) => { finish = resolve; });
    let release: (() => Promise<void>) | undefined;
    try {
      const file = await render(controller.signal);
      if ('data' in file) release = file.release;
      controller.signal.throwIfAborted();
      if ('data' in file) {
        const out = await platform.saveFile(file.data, file.name, file.type, controller.signal, () => void release?.());
        if (out.cancelled) { setNotice('Export dialog cancelled; project unchanged'); return; }
      }
      setNotice(file.said);
    } catch (e) { await release?.(); setNotice(controller.signal.aborted ? 'Export cancelled; project unchanged' : `Export failed: ${(e as Error).message}`); }
    finally { exportJob.current = null; setExportProgress(null); finish(); exportFinished.current = null; }
  }

  // The source is captured in the same synchronous turn as the snapshot: a track handover
  // during its SHA-256 must not pair this revision with another source.
  async function captureMix() {
    const track = structuredClone(latest.current.track!);
    const s = await snapshot();
    return { snapshot: s, track, settings: { ...DEFAULT_RENDER, seconds: mixSeconds(s.project.params['transport.bpm']!), normalize } };
  }
  /** Everything an arrangement render reads: this project's scenes, lanes and mix too. */
  async function captureArrangement(working: Arrangement): Promise<ArrangementRenderInput> {
    const i = latest.current;
    const source = structuredClone(i.track!);
    const arrangement = structuredClone(working);
    const fillStyles = i.fillLibrary.styles ? structuredClone(i.fillLibrary.styles) : undefined;
    const beatFills = i.fillLibrary.beats ? structuredClone(i.fillLibrary.beats) : undefined;
    return { snapshot: await snapshot(), source, fillStyles, beatFills, arrangement };
  }
  const NO_ARRANGEMENT = 'No arrangement to export. Open or start one in the Arrangement drawer.';

  const exportWav = () => exporting(async (signal) => {
    const { snapshot: s, track, settings } = await captureMix();
    const result = await exportProject(s, track, settings, signal, setExportProgress);
    return {
      data: result.wav.buffer as ArrayBuffer, name: `${fileNamePart(s.project.name)}-r${s.revision}.wav`, type: 'audio/wav',
      said: `Exported ${s.project.name} · r${s.revision} · ${formatDuration(result.frames / DEFAULT_RENDER.sampleRate)} WAV${loudnessNote(result.loudness)}`,
    };
  });

  /**
   * Night 14: render the working arrangement (the Arrangement drawer's) to a WAV, against
   * this project's scenes, lanes and mix, in a fresh worker. On the phone, the download
   * becomes the Save to device / Share sheet (mobile-shell.js, ADR-032).
   */
  async function exportArrangement(settings: ArrangementRenderSettings = DEFAULT_ARRANGEMENT_RENDER) {
    const working = latest.current.arrangement.working;
    if (!working) { setNotice(NO_ARRANGEMENT); return; }
    await exporting(async (signal) => {
      const input = await captureArrangement(working);
      const { snapshot: s } = input;
      await platform.checkRoom(estimateArrangement(working, settings).bytes);
      const { blob, result } = await exportArrangementWav(input, { ...settings, normalize }, signal, setExportProgress);
      return {
        data: blob, name: `${fileNamePart(s.project.name)}-arrangement-r${s.revision}.wav`, type: 'audio/wav',
        said: `Exported arrangement · ${result.lengthBars} bars · ${formatDuration(result.seconds)} · ${result.sampleRate / 1000} kHz WAV${loudnessNote(result.loudness)}${result.notes.length ? ` · ${result.notes[0]}` : ''}`,
      };
    });
  }

  /** Night 27: the same two exports as a ZIP of stems (ADR-041). Null exports the mix's. */
  async function exportStems(settings: ArrangementRenderSettings | null) {
    const working = latest.current.arrangement.working;
    if (settings && !working) { setNotice(NO_ARRANGEMENT); return; }
    await exporting(async (signal) => {
      const input: StemRenderInput = settings
        ? { source: 'arrangement', input: await captureArrangement(working!), settings: { ...settings, normalize } }
        : { source: 'mix', ...await captureMix() };
      const s = input.source === 'mix' ? input.snapshot : input.input.snapshot;
      const name = `${fileNamePart(s.project.name)}${settings ? '-arrangement' : ''}-r${s.revision}-stems`;
      const bytes = stemBytesUpTo(input.source === 'mix' ? Math.round(input.settings.seconds * input.settings.sampleRate)
        : estimateArrangement(input.input.arrangement, input.settings).frames);
      // The app's shells copy the set out of the browser's storage: room for both at once.
      await platform.checkRoom(hasScratch() ? 2 * bytes : bytes);
      const { blob, result, release } = await exportStemsZip(input, name, bytes, signal, setExportProgress);
      if (!blob) return { said: 'Nothing to export: every stem is silent.' };
      const n = result.files.length;
      const silent = result.silent.map((id) => STEM_LANES.find((l) => l.id === id)!.name);
      return {
        data: blob, name: `${name}.zip`, type: 'application/zip', release,
        said: `Exported ${n} ${n === 1 ? 'stem' : 'stems'} · ${formatDuration(result.seconds)} · ${result.sampleRate / 1000} kHz${silent.length ? ` · Silent, so left out: ${silent.join(', ')}` : ''}`
          + `${result.trimDb ? ` · All turned down ${(-result.trimDb).toFixed(1)} dB so none clips` : ''}${loudnessNote(result.loudness)}${result.notes.length ? ` · ${result.notes[0]}` : ''}`,
      };
    });
  }

  async function nativeOpen() {
    if (blocked) return;
    try { const result = await nativeAction('open'); if (!result.cancelled) await open(result.document); }
    catch (e) { setNotice(`Open failed: ${reasonOf(e)}`); }
  }
  useEffect(() => {
    const bridge = window.BckgrndDesktop; if (!bridge) return;
    const offClose = bridge.onClose(() => { void (async () => {
      if (exportJob.current) {
        if (!window.confirm('Cancel export and quit? Choose Cancel to keep the app open.')) return;
        exportJob.current.abort();
        await exportFinished.current;
      }
      if (isDirty() && !(await save())) {
        // Never trap someone in the app, or quit silently: say why, and let them choose.
        const reason = saveError.current?.reason ?? 'the save did not finish';
        // Promise a recovery copy only if the store holds these edits: it can refuse them, or
        // write nothing because another window saved this revision first.
        const at = { id: state.current.id, revision: state.current.revision, name: state.current.name };
        const recovered = await snapshot().then((s) => store.current.recover(s)).then((kept) => kept, () => false);
        // The copy covers the edits it was made from. An edit during the write (a rename, say)
        // isn't in it, so neither promise nor quit: keep the window open, as after a save.
        if (state.current.id !== at.id || state.current.revision !== at.revision || state.current.name !== at.name) {
          setNotice('New changes arrived while the recovery copy was written. Close again to keep them.'); return;
        }
        const kept = recovered ? 'A recovery copy stays in Projects. Choose Cancel to keep the app open.'
          : 'They have no recovery copy either, so quitting loses them. Choose Cancel to keep the app open, then Save As or Download project file.';
        if (!window.confirm(`Your latest changes aren't saved: ${reason}\n\nQuit anyway? ${kept}`)) return;
      } else if (isDirty()) { setNotice('New changes arrived during save. Close again to save them.'); return; }
      if (fileBehind.current && !window.confirm("Your work is saved in the app, but the project file couldn't be updated.\n\nQuit anyway? Choose Cancel to keep the app open and use Save As.")) return;
      if (latest.current.arrangement.dirty && !window.confirm("Your arrangement has changes that aren't saved as a file, and saving the project doesn't include them.\n\nQuit anyway and lose them? Choose Cancel, then Save in the Arrangement drawer, to keep them.")) return;
      if (latest.current.recording.takeUnsaved() && !window.confirm("Your recorded take isn't saved as a file, and saving the project doesn't include it.\n\nQuit anyway and lose it? Choose Cancel, then Export in Take events, to keep it.")) return;
      closing.current = true; bridge.confirmClose();
    })(); });
    const offMenu = bridge.onMenu((action) => {
      if (action === 'bckgrnd.open') void nativeOpen();
      if (action === 'bckgrnd.save') void save();
      if (action === 'bckgrnd.saveAs') void save(true);
      if (action === 'bckgrnd.export') void exportWav();
      if (action === 'bckgrnd.recovery' || action === 'bckgrnd.reveal') void nativeAction(action === 'bckgrnd.recovery' ? 'recovery-folder' : 'reveal').catch((e: Error) => setNotice(e.message));
    });
    return () => { offClose(); offMenu(); };
  });

  const saveFailed = dirty && saveError.current?.revision === current.revision;

  return {
    name: current.name, revision: current.revision, saved: current.saved, dirty, blocked, records, unreadable, exportProgress,
    sourceWarning: sourceWarning?.id === current.id ? sourceWarning.text : '',
    notice: noticeAt.current === current.revision ? noticeText : '',
    status: current.pristine ? 'Track as written' : `${dirty ? 'Unsaved' : 'Saved'} · r${current.revision}`,
    /** The short word and state the transport shows; `status` carries the revision. */
    indicator: (saveFailed ? { state: 'error', label: 'Save failed' }
      : current.pristine ? { state: 'idle', label: 'As written' }
      : dirty ? { state: 'warn', label: 'Unsaved' }
      : { state: 'ok', label: 'Saved' }) as { state: 'error' | 'idle' | 'warn' | 'ok'; label: string },
    rename(name: string) {
      const next = name.trim().slice(0, 80).replace(/[\ud800-\udbff]$/, ''); // never half an emoji: PHP refuses it
      if (next && next !== current.name) { current.name = next; current.revision = nextRevision(); current.pristine = false; refresh((v) => v + 1); }
    },
    native: platform.capabilities.nativeFileDialogs, nativeOpen,
    async reveal() { try { await nativeAction('reveal'); } catch (e) { setNotice((e as Error).message); } },
    async recoveryFolder() { try { await nativeAction('recovery-folder'); } catch (e) { setNotice((e as Error).message); } },
    save, open, list, exportWav, exportArrangement, exportStems, exportTarget, setExportTarget,
    /** The working arrangement, for the export panel's Arrangement source. */
    arrangement: inst.arrangement.working,
    arrangementConflicts: inst.arrangement.conflicts.length,
    /** The loaded track, which an arrangement must be for. */
    trackId: inst.project?.trackId ?? null,
    /** How long an export of the current mix comes out, and the largest file this shell can hand over. */
    mixSeconds: mixSeconds(inst.project?.params['transport.bpm'] ?? 120),
    maxExportBytes: platform.capabilities.maxExportBytes,
    cancelExport() { exportJob.current?.abort(); },
    async projectFile() { try { const s = await snapshot(); download(JSON.stringify(s, null, 2), `${fileNamePart(s.project.name)}-r${s.revision}.bckgrnd.json`, 'application/json'); } catch (e) { setNotice((e as Error).message); } },
    async remove(id: string) {
      try {
        await store.current.remove(id);
        // The open project lost its saved copy, so it has to say so, and its next Save
        // must not expect a revision that is gone.
        if (id === state.current.id) { Object.assign(state.current, { saved: 0, pristine: false }); refresh((v) => v + 1); }
        await list();
      }
      catch (e) { setNotice(`Delete failed: ${(e as Error).message}`); }
    },
    async fresh() {
      if (blocked || !latest.current.track) return;
      const { projectFromTrack } = await import('./contract');
      await open(projectFromTrack(latest.current.track), true);
    },
  };
}

const NOT_KEPT = "These changes have no recovery copy, because another window saved or kept different work for this project.";

/**
 * Opening `s` puts the project's unsaved work at risk: it isn't that work, and the work isn't
 * already in the saved copy. Unsaved work is normally above the saved revision; after a
 * rollback and back, the older app may have saved past it without it.
 */
function replacesUnsaved(s: Snapshot, unsaved: Snapshot, stored?: Snapshot): boolean {
  const work = canonical(asCurrentVersion(unsaved.project));
  if (work === canonical(s.project)) return false;
  return !stored || unsaved.revision > stored.revision || work !== canonical(asCurrentVersion(stored.project));
}
function askReplace(s: Snapshot, unsaved: Snapshot, stored?: Snapshot): string {
  const name = (stored ?? unsaved).project.name;
  return !stored || unsaved.revision > stored.revision
    ? `${name} has unsaved work at r${unsaved.revision}. Open the older saved r${s.revision} anyway? Editing it will replace that work. Choose Cancel, then Recover, to keep it.`
    : `${name} has unsaved work at r${unsaved.revision} that the saved r${s.revision} doesn't include. It was left before the app was rolled back. Open the saved r${s.revision} anyway? Editing it will replace that work. Choose Cancel, then Recover, to keep it.`;
}

/** A failure in words: an aborted or empty error still says something. */
function reasonOf(e: unknown): string {
  const err = e as Partial<Error> | undefined;
  if (err?.message) return err.message;
  if (err?.name === 'AbortError') return 'it was interrupted before it finished.';
  return 'no reason was given.';
}

/**
 * The saved-project list failed to load. That may be storage refusing (a private window, a
 * blocked IndexedDB) or one unreadable record, so it doesn't claim a Save would fail: it
 * says what still works.
 */
function listUnavailable(e: unknown): string {
  return `Saved projects couldn't be loaded (${reasonOf(e)}). You can keep playing; Download project file keeps a copy of your work.`;
}
