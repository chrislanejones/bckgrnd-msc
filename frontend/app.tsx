/**
 * The stem machine, laid out as one instrument.
 *
 * A persistent transport across the top; the library on the left; the decks, pads
 * and stems in the middle; an inspector on the right; and a pattern drawer opened on
 * purpose from the bottom. On phones the same panels are shown one view at a time:
 * Perform, Mix and Edit. The rules behind the layout are in
 * docs/DESIGN_PHILOSOPHY.md.
 *
 * Every piece of state and every message to the engine lives in `useInstrument`; this
 * file only decides where things go. React holds no audio state and no musical clock.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useInstrument } from './lib/instrument';
import { param } from './lib/contract';
import { STEM_ORDER, soundingMap, stemState, stemStateLabel } from './lib/stems';
import type { StemId, TrackSummary } from './lib/types';
import { InstrumentPanel, PerformancePad, Segmented, cx } from './ui/controls';
import { RepeatSlot } from './ui/HoldFx';
import { DeckWave } from './ui/Deck';
import { Inspector, type InspectorTab } from './ui/Inspector';
import { JogWheel } from './ui/JogWheel';
import { LibraryPanel } from './ui/Library';
import { PatternDrawer } from './ui/PatternDrawer';
import { MixerChannel } from './ui/MixerChannel';
import { SceneHeader, SceneStrip, useSceneNotice } from './ui/SceneStrip';
import { PREF, readChoice, writeChoice } from './lib/prefs';
import { CompareBar } from './ui/CompareBar';
import { SCENE_SLOTS } from './lib/contract';
import { PanicButton, TransportBar } from './ui/Transport';
import { RecordToggle } from './ui/RecordToggle';
import { EventsDrawer, EventsToggle, useEventsOpen } from './ui/EventsDrawer';
import { ArrangementDrawer, TimelineToggle, useArrangementOpen } from './ui/ArrangementDrawer';

/** Web and desktop phones: Perform, Mix, Edit. The phone app: Mix, Pattern (edit), Arrange, Projects. */
type View = 'perform' | 'mix' | 'edit' | 'arrange' | 'projects';

/** Below this the library is an overlay opened from the transport. */
const LIBRARY_DOCKED = '(min-width: 1180px)';
/** Below this the app shows one view at a time. */
const PHONE = '(max-width: 899.98px)';
const PORTRAIT = '(orientation: portrait)';

/** The phone app's workspaces, in tab order. */
const WORKSPACES = [
  ['mix', 'Mix'],
  ['edit', 'Pattern'],
  ['arrange', 'Arrange'],
  ['projects', 'Projects'],
] as const;

/**
 * Android's back button walks the WebView's history (NativePHP: goBack, else close the
 * app). So while a workspace other than Mix, or a sheet, is showing, one history entry
 * stands above the page: back closes the sheet, then returns to Mix, then leaves.
 * `layered` is whether anything is showing; `onBack` undoes the top layer and returns
 * whether something is still layered afterwards.
 */
function useBackLayer(enabled: boolean, layered: boolean, onBack: () => boolean) {
  const pushed = useRef(false);
  const expected = useRef(0);
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    if (!enabled) return;
    if (layered && !pushed.current) {
      history.pushState({ bckgrnd: 'layer' }, '');
      pushed.current = true;
    } else if (!layered && pushed.current) {
      pushed.current = false;
      expected.current += 1;
      history.back();
    }
  }, [enabled, layered]);
  useEffect(() => {
    if (!enabled) return;
    const onPop = (event: PopStateEvent) => {
      if (expected.current > 0) { expected.current -= 1; return; }
      // Back from a sheet the mobile shell drew over our layer: our layer is still there.
      if ((event.state as { bckgrnd?: string } | null)?.bckgrnd === 'layer') return;
      if (!pushed.current) return;
      pushed.current = false;
      if (back.current()) {
        history.pushState({ bckgrnd: 'layer' }, '');
        pushed.current = true;
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [enabled]);
}

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const on = () => setMatches(list.matches);
    on();
    list.addEventListener('change', on);
    return () => list.removeEventListener('change', on);
  }, [query]);
  return matches;
}

const LOOP_OPTIONS = (param('performance.loopBars').options ?? [])
  .filter((o) => o.value !== 0)
  .map((o) => ({ value: o.value, label: o.label, aria: `Loop ${o.label} bar${o.value === 1 ? '' : 's'}` }));

import { useProjects } from './lib/projects';
import { ProjectMenu, ProjectPanel, ProjectStatusButton } from './ui/ProjectMenu';
import { isMobileShell } from './lib/native-projects';
import { StemRow } from './ui/StemRow';
import { resolvedArrangement } from './lib/patterns';

export function App() {
  const inst = useInstrument();
  const projects = useProjects(inst);
  const { library, track, vols, error } = inst;

  const libraryDocked = useMedia(LIBRARY_DOCKED);
  const phone = useMedia(PHONE);
  const portrait = useMedia(PORTRAIT);
  // The phone app (NativePHP Mobile) on a phone-sized screen gets the four workspaces.
  const [mobileShell] = useState(isMobileShell);
  const workspaces = mobileShell && phone;
  const [view, setView] = useState<View>(() => (mobileShell ? 'mix' : 'perform'));
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  // On a phone the inspector is a sheet from the right, closed until asked for.
  const [knobsOpen, setKnobsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // The take's event inspector (Night 11): folded by default, remembered per viewer.
  const [eventsOpen, setEventsOpen] = useEventsOpen();
  const eventsId = useId();
  const eventsToggle = useRef<HTMLButtonElement>(null);
  const closeEvents = useCallback(() => setEventsOpen(false), [setEventsOpen]);
  // The take as a timeline (Night 11B): a bottom sheet, opened from the events drawer.
  const [arrangementOpen, setArrangementOpen] = useArrangementOpen();
  const arrangementId = useId();
  const timelineToggle = useRef<HTMLButtonElement>(null);
  const closeArrangement = useCallback(() => setArrangementOpen(false), [setArrangementOpen]);
  const sceneSlots = inst.scenes?.slots;
  const sceneName = useCallback(
    (slot: string) => sceneSlots?.find((s) => s.slot === slot)?.name ?? slot.charAt(0).toUpperCase() + slot.slice(1),
    [sceneSlots],
  );
  // Back to the Timeline toggle, or to the Events toggle when its drawer is folded.
  const arrangementReturn = useCallback(
    () => (timelineToggle.current?.isConnected && timelineToggle.current.getClientRects().length ? timelineToggle.current : eventsToggle.current),
    [],
  );
  const [selected, setSelected] = useState<StemId>('kick');
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('master');
  // Compare A/B folds into the scenes header (Night 9B): closed until chosen, remembered
  // per viewer, and held open by a capture so a comparison never hides its own state.
  const [compareOpen, setCompareOpen] = useState(() => readChoice(PREF.compareOpen, ['open', 'closed'], 'closed') === 'open');
  const compareId = useId();
  const holdFxId = useId();
  const compareShown = compareOpen || inst.compare !== null;
  const toggleCompare = useCallback(() => {
    setCompareOpen((open) => {
      writeChoice(PREF.compareOpen, open ? 'closed' : 'open');
      return !open;
    });
  }, []);
  const [sceneStatus, sceneNotice] = useSceneNotice(inst.sceneStatus);

  const songStep = inst.songStep;
  const bar = inst.bar;

  const soundingTrack = useMemo(() => track ? resolvedArrangement(track, inst.patterns.audible) : null, [track, inst.patterns.audible]);
  const sounding = useMemo(() => (soundingTrack ? soundingMap(soundingTrack) : null), [soundingTrack]);
  const soloedBy = STEM_ORDER.filter((id) => inst.solo[id]);
  const stateOf = (id: StemId) =>
    stemState(id, {
      muted: inst.muted,
      solo: inst.solo,
      playing: inst.playing,
      soundsThisBar: Boolean(sounding?.[bar]?.[id]),
    });

  /** Which stems are silent because of the user, for the live waveform. */
  const silenced = useMemo(() => {
    const anySolo = STEM_ORDER.some((id) => inst.solo[id]);
    return Object.fromEntries(
      STEM_ORDER.map((id) => [id, Boolean(inst.muted[id]) || (anySolo && !inst.solo[id])]),
    ) as Record<StemId, boolean>;
  }, [inst.muted, inst.solo]);

  const closeLibrary = useCallback(() => setLibraryOpen(false), []);
  const { selectTrack } = inst;
  const pickTrack = useCallback(
    (t: TrackSummary) => {
      selectTrack(t);
      if (!libraryDocked) setLibraryOpen(false);
    },
    [selectTrack, libraryDocked],
  );

  const selectStem = useCallback((id: StemId) => {
    setSelected(id);
    setInspectorTab('stem');
    // "Inspect" has to show something, even after the inspector was hidden for room.
    setInspectorOpen(true);
    setKnobsOpen(true);
    setLibraryOpen(false);
  }, []);

  function openPattern(id?: StemId) {
    if (id) setSelected(id);
    if (phone) setView('edit');
    else setDrawerOpen(true);
  }

  function changeView(next: View) {
    setView(next);
    // A tab is a place, not a layer: whatever sheet was open over the old one closes.
    if (workspaces) {
      setLibraryOpen(false);
      setKnobsOpen(false);
    }
    // Edit is about one stem, so it opens on that stem; Mix opens on the master.
    if (next === 'edit') setInspectorTab('stem');
    if (next === 'mix') setInspectorTab('master');
  }

  // Space plays, 1–8 cut a stem, Shift+1–4 launch a scene, Escape closes whatever was
  // opened on purpose.
  // Ignored while a text field or a slider has focus, so their own keys still work.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Save works from anywhere, a text field included, rather than the browser's own.
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        void projects.save(event.shiftKey);
        return;
      }
      // A modal dialog owns the keyboard: nothing behind it may play, cut or launch.
      if (document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape') {
        // Handled already: the events drawer closes itself on an Esc from inside it.
        if (event.defaultPrevented) return;
        if (drawerOpen) {
          setDrawerOpen(false);
          return;
        }
        if (libraryOpen) {
          setLibraryOpen(false);
          document.querySelector<HTMLElement>('[aria-controls="library"]')?.focus();
        }
        if (phone && knobsOpen) {
          setKnobsOpen(false);
          document.querySelector<HTMLElement>('[aria-controls="inspector"]')?.focus();
        }
        // The take's drawers last: they are non-modal, so a sheet opened over them goes
        // first; the arrangement (the bottom sheet) before the events drawer.
        if (arrangementOpen && !libraryOpen && !(phone && knobsOpen)) {
          setArrangementOpen(false);
          if (document.activeElement === document.body) arrangementReturn()?.focus();
          return;
        }
        if (eventsOpen && !libraryOpen && !(phone && knobsOpen)) {
          setEventsOpen(false);
          if (document.activeElement === document.body) eventsToggle.current?.focus();
        }
        return;
      }
      const focus = event.target as HTMLElement | null;
      if ((event.metaKey || event.ctrlKey) && !event.altKey && !focus?.closest('[data-editor]') && !/^(INPUT|TEXTAREA)$/.test(focus?.tagName ?? '')) {
        if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? inst.patterns.redo() : inst.patterns.undo(); return; }
      }
      if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      // Inside the pattern editor the digits are not stem cuts (they would cut a stem
      // while typing a value or nudging a note), and Space on a step is the step's.
      const inEditor = Boolean(target?.closest('[data-editor]'));
      if (event.code === 'Space') {
        // Space is play/stop wherever focus is, as it always has been, so clicking a
        // Cut badge and then pressing Space doesn't cut it again. The controls that use
        // Space themselves (the jog wheel's backspin, the hold-to-bend pads) opt out.
        if (target?.closest('[data-own-space]')) return;
        event.preventDefault();
        void inst.togglePlay();
        return;
      }
      // Shift+1–4 launch a scene. Checked by physical key, because Shift+1 types "!".
      const digit = /^Digit([1-4])$/.exec(event.code);
      if (event.shiftKey && digit) {
        const slot = SCENE_SLOTS[Number(digit[1]) - 1];
        if (slot) inst.launchScene(slot);
        return;
      }
      if (event.shiftKey || inEditor) return;
      const n = Number(event.key);
      if (n >= 1 && n <= 8) {
        const id = STEM_ORDER[n - 1];
        if (id) inst.toggleMute(id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // The overlay library closes itself when the screen gets wide enough to dock it.
  useEffect(() => {
    if (libraryDocked) setLibraryOpen(false);
  }, [libraryDocked]);

  // The phone's inspector sheet doesn't carry over to a window with a column for it.
  useEffect(() => {
    if (!phone) setKnobsOpen(false);
  }, [phone]);

  useBackLayer(workspaces, view !== 'mix' || libraryOpen || knobsOpen, () => {
    if (libraryOpen || knobsOpen) {
      setLibraryOpen(false);
      setKnobsOpen(false);
      return view !== 'mix';
    }
    setView('mix');
    return false;
  });
  const arrangeView = workspaces && view === 'arrange';

  // The phone app keeps no audio running behind the home screen: nothing would keep
  // it alive (no foreground service yet), and a held effect would be left holding.
  // Going to the background stops the deck, which also releases held effects and
  // cancels a pending fill; coming back says why it is quiet.
  const [backgroundStop, setBackgroundStop] = useState(false);
  const live = useRef(inst);
  live.current = inst;
  useEffect(() => {
    if (!mobileShell) return;
    const onHide = () => {
      if (document.visibilityState !== 'hidden' || !live.current.playing) return;
      live.current.nudge(0);
      void live.current.togglePlay();
      setBackgroundStop(true);
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onHide);
    };
  }, [mobileShell]);
  useEffect(() => {
    if (inst.playing) setBackgroundStop(false);
  }, [inst.playing]);
  // A rotation swaps the mixer between rows and strips: no hold survives it.
  const rotated = useRef(portrait);
  useEffect(() => {
    if (!workspaces || rotated.current === portrait) return;
    rotated.current = portrait;
    live.current.nudge(0);
    live.current.releaseAllEffects();
  }, [workspaces, portrait]);

  if (error && (!library || !track || !vols)) {
    return (
      <main className="grid min-h-dvh place-items-center bg-bg p-6 text-fg">
        <div className="max-w-md text-center" role="alert">
          <h1 className="font-display text-2xl font-extrabold">bckgrnd-msc could not start</h1>
          <p className="mt-2 text-sm text-muted">{error}</p>
          <p className="mt-4 text-xs text-muted">
            The audio engine is a WebAssembly module; if this is a packaged build, check
            that <code>public/wasm</code> and <code>public/build</code> were copied in.
          </p>
        </div>
      </main>
    );
  }

  if (!library || !track || !vols) {
    return (
      <main className="grid min-h-dvh place-items-center bg-bg text-fg">
        <p className="text-sm text-muted" role="status">
          Loading the library…
        </p>
      </main>
    );
  }

  const deckStatus = (side: 'a' | 'b') =>
    inst.liveDeck === side ? (inst.playing ? 'Live' : 'Cue') : 'Idle';
  const metaFor = (id: StemId) => library.stems.find((s) => s.id === id);

  return (
    <div
      className="app"
      data-view={view}
      data-shell={workspaces ? 'mobile' : undefined}
      data-orientation={workspaces ? (portrait ? 'portrait' : 'landscape') : undefined}
      data-playing={inst.playing ? 'yes' : 'no'}
      data-library={libraryDocked ? 'docked' : libraryOpen ? 'open' : 'closed'}
      data-inspector={(phone ? knobsOpen : inspectorOpen) ? 'open' : 'closed'}
    >
      {error && <div className="audio-error" role="alert"><span>{error}</span><button onClick={() => void inst.togglePlay()}>Resume Audio</button></div>}
      {backgroundStop && !error ? (
        <div className="audio-error" role="status" data-background="yes">
          <span>Stopped when the app went to the background.</span>
          <button onClick={() => setBackgroundStop(false)}>OK</button>
        </div>
      ) : null}
      {inst.audioStalled && !error && (
        <div className="audio-error" role="alert" data-stalled="yes">
          <span>Audio has stalled: the audio thread stopped answering. It may come back by itself; if not, Stop, then Play.</span>
        </div>
      )}
      <TransportBar
        track={track}
        playing={inst.playing}
        bar={bar}
        bpm={inst.bpm}
        edited={inst.edited}
        projects={
          workspaces ? (
            <ProjectStatusButton projects={projects} current={view === 'projects'} onOpen={() => changeView('projects')} />
          ) : (
            <ProjectMenu projects={projects} />
          )
        }
        mixing={inst.mixing}
        liveDeck={inst.liveDeck}
        onTogglePlay={() => void inst.togglePlay()}
        onPanic={phone ? undefined : inst.panic}
        record={
          <RecordToggle recording={inst.recording}>
            <EventsToggle
              open={eventsOpen}
              onToggle={() => setEventsOpen(!eventsOpen)}
              controls={eventsId}
              count={inst.recording.count}
              buttonRef={eventsToggle}
            />
          </RecordToggle>
        }
        libraryToggle={
          libraryDocked
            ? undefined
            : {
                open: libraryOpen,
                onToggle: () => {
                  setLibraryOpen((o) => !o);
                  setKnobsOpen(false);
                },
              }
        }
        inspectorToggle={
          phone
            ? {
                open: knobsOpen,
                onToggle: () => {
                  setKnobsOpen((o) => !o);
                  setLibraryOpen(false);
                },
              }
            : libraryDocked
              ? undefined
              : {
                  open: inspectorOpen,
                  onToggle: () => setInspectorOpen((o) => !o),
                }
        }
      />

      <div className="workspace">
        {!libraryDocked && libraryOpen ? (
          <button
            type="button"
            className="scrim"
            aria-label="Close the library"
            tabIndex={-1}
            onClick={() => setLibraryOpen(false)}
          />
        ) : null}
        {phone && knobsOpen ? (
          <button
            type="button"
            className="scrim"
            aria-label="Close the inspector"
            tabIndex={-1}
            onClick={() => setKnobsOpen(false)}
          />
        ) : null}
        <aside
          id="library"
          className="library-panel"
          aria-label="Library"
        >
          <LibraryPanel
            tracks={inst.tracks}
            current={track.id}
            overlay={!libraryDocked}
            onClose={closeLibrary}
            onPick={pickTrack}
          />
        </aside>

        <main className="perform-area" aria-label="Performance">
          <InstrumentPanel title="Decks" views={['perform']} hideTitle>
            <div className="decks">
              {(['a', 'b'] as const).map((side) => (
                <DeckWave
                  key={side}
                  side={side}
                  track={inst.liveDeck === side ? soundingTrack : inst.cued}
                  step={inst.liveDeck === side ? songStep : -1}
                  status={deckStatus(side)}
                  silenced={inst.liveDeck === side ? silenced : undefined}
                  bpm={inst.bpm}
                  mixing={inst.mixing !== null}
                />
              ))}
            </div>
          </InstrumentPanel>

          <InstrumentPanel
            title="Stems"
            views={['perform', 'mix']}
            className="stems-panel"
          >
            <div className="stems-toolbar">
              <Segmented
                label="Stem selection · applies immediately"
                hideLabel
                title="Sound selection applies immediately; scenes use the timing selector."
                value={inst.mask}
                onPick={(m) => m !== 'custom' && inst.applyMask(m)}
                options={[
                  { value: 'full', label: 'All sounds', short: 'All' },
                  { value: 'nomusic', label: 'Drums only', short: 'Drums' },
                  { value: 'nodrums', label: 'Music only', short: 'Music' },
                ]}
              />
              <dl className="stems-guide" id="stems-guide">
                <div><dt>Level</dt><dd>Volume</dd></div>
                <div><dt>Solo</dt><dd>Hear alone</dd></div>
                <div><dt>Cut</dt><dd>Mute</dd></div>
              </dl>
              <button
                type="button"
                className="text-button"
                aria-expanded={drawerOpen}
                aria-controls="pattern-drawer"
                onClick={() => (drawerOpen ? setDrawerOpen(false) : openPattern())}
              >
                {drawerOpen ? 'Close patterns' : 'Edit patterns'}
              </button>
            </div>
            {workspaces && portrait ? (
              <div className="stem-rows" role="group" aria-label="Mixer">
                {library.stems.map((meta, index) => {
                  const state = stateOf(meta.id);
                  return (
                    <StemRow
                      key={meta.id}
                      meta={meta}
                      index={index}
                      state={state}
                      stateLabel={stemStateLabel(state, soloedBy)}
                      volume={vols[meta.id]}
                      muted={inst.muted[meta.id]}
                      soloed={inst.solo[meta.id]}
                      selected={selected === meta.id && inspectorTab === 'stem'}
                      onVolume={inst.setStemVolume}
                      onCut={inst.toggleMute}
                      onSolo={inst.toggleSolo}
                      onSelect={selectStem}
                    />
                  );
                })}
              </div>
            ) : (
            <div className="stems mixer-bank" role="group" aria-label="Mixer" aria-describedby="stems-guide">
              {library.stems.map((meta, index) => {
                const state = stateOf(meta.id);
                return (
                  <MixerChannel
                    key={meta.id}
                    meta={meta}
                    index={index}
                    state={state}
                    stateLabel={stemStateLabel(state, soloedBy)}
                    volume={vols[meta.id]}
                    home={track.mix[meta.id]}
                    muted={inst.muted[meta.id]}
                    soloed={inst.solo[meta.id]}
                    selected={selected === meta.id && inspectorTab === 'stem'}
                    onVolume={inst.setStemVolume}
                    onCut={inst.toggleMute}
                    onSolo={inst.toggleSolo}
                    onSelect={selectStem}
                  />
                );
              })}
            </div>
            )}
            <div className="stems-footer">
              <p>Select a name for details. <span className="stems-shortcuts">Keys <kbd>1–8</kbd> toggle sounds.</span></p>
            </div>
          </InstrumentPanel>

          {/* One performance surface (Night 10): the transition group (scenes, Fill,
              Fill → Drop, Rise) over the momentary group (the deck's pads, Hold FX,
              Loop), joined by a single rule rather than two cards. */}
          <div className="performance" data-views="perform mix">
          {inst.scenes ? (
            <InstrumentPanel
              title="Scenes & comparison"
              views={['perform', 'mix']}
              className="scenes-panel"
              actions={
                <SceneHeader
                  status={sceneStatus}
                  {...(inst.hasFill
                    ? {
                        fillStyle: {
                          style: inst.fillStyle,
                          next: inst.fillNextBy,
                          onStyle: inst.setFillStyle,
                          length: inst.fillLength,
                          onLength: inst.setFillLength,
                          lengthUnavailable: inst.fillLengthUnavailable,
                        },
                      }
                    : {})}
                  compare={{
                    shown: compareShown,
                    comparing: inst.compare !== null,
                    controls: compareId,
                    onToggle: toggleCompare,
                    onUnavailable: sceneNotice,
                  }}
                />
              }
            >
              <SceneStrip
                scenes={inst.scenes.slots}
                track={track}
                active={inst.activeScene}
                modified={inst.sceneModified}
                request={inst.sceneRequest}
                timing={inst.sceneTiming}
                buildBars={inst.buildBars}
                onBuildBars={inst.setBuildBars}
                unavailable={inst.mixing ? 'Available after mix' : inst.sceneRestoring ? 'Restoring previous mix' : null}
                onTiming={inst.setSceneTiming}
                onLaunch={inst.launchScene}
                onCancel={inst.cancelScene}
                onCapture={inst.captureSceneSlot}
                onRename={inst.renameSceneSlot}
                onDuplicate={inst.duplicateSceneSlot}
                onReset={inst.resetSceneSlot}
                onCrash={inst.setSceneCrashSlot}
                onUnavailable={sceneNotice}
                {...(inst.hasFill
                  ? {
                      fill: {
                        job: inst.fill,
                        name: inst.fillName,
                        at: inst.fillAt,
                        phraseBars: inst.phraseBars,
                        riseFill: inst.riseFill,
                        unavailable: inst.fillUnavailable,
                        intoName: inst.fillIntoName,
                        intoUnavailable: inst.fillIntoUnavailable,
                        onFill: inst.toggleFill,
                        onFillInto: inst.toggleFillInto,
                        onAt: inst.setFillAt,
                        onPhraseBars: inst.setPhraseBars,
                        onRiseFill: inst.setRiseFill,
                        length: inst.fillLength,
                        onLength: inst.setFillLength,
                        lengthUnavailable: inst.fillLengthUnavailable,
                      },
                    }
                  : {})}
              >
                {compareShown ? (
                  <CompareBar
                    id={compareId}
                    compare={inst.compare}
                    modified={inst.compareModified}
                    request={inst.sceneRequest}
                    disabled={inst.mixing ? 'Available after mix' : inst.sceneRestoring ? 'Restoring previous mix' : null}
                    onCapture={inst.captureCompare}
                    onListen={inst.listenCompare}
                    onUpdate={inst.updateCompare}
                    onKeep={inst.keepCompare}
                    onExit={inst.exitCompare}
                  />
                ) : null}
              </SceneStrip>
            </InstrumentPanel>
          ) : null}

          <InstrumentPanel title="Deck" views={workspaces ? ['mix'] : ['perform']} className="deck-panel">
            <div className="deck-row">
              <JogWheel spinning={inst.playing} />
              {/* One five-column grid, three rows: the deck's own gestures; Hold FX
                  (Filter, Beat Repeat with its division across three and four:
                  ui/HoldFx.tsx, then Release FX at the far end); then Echo and Loop. */}
              <div className="deck-pads">
                <div className="deck-pad-row">
                  <PerformancePad label="Cue" ariaLabel="Cue to the start" onPress={inst.cue} />
                  <PerformancePad label="Brake" ariaLabel="Vinyl brake" onPress={inst.brake} />
                  <PerformancePad label="Backspin" ariaLabel="Backspin the platter" onPress={inst.backspin} />
                  <PerformancePad
                    label="Bend −"
                    hint="hold"
                    ariaLabel="Nudge tempo down"
                    onHoldStart={() => inst.nudge(-1)}
                    onHoldEnd={() => inst.nudge(0)}
                  />
                  <PerformancePad
                    label="Bend +"
                    hint="hold"
                    ariaLabel="Nudge tempo up"
                    onHoldStart={() => inst.nudge(1)}
                    onHoldEnd={() => inst.nudge(0)}
                  />
                </div>
                <div className="deck-group" role="group" aria-labelledby={holdFxId}>
                  <span id={holdFxId} className="control-label">Hold FX</span>
                  <div className="deck-pad-row hold-fx">
                    <PerformancePad
                      label="Filter"
                      hint="hold"
                      ariaLabel="Filter hold, while held"
                      latched={inst.filterHeld}
                      onHoldStart={() => inst.holdEffect('filter')}
                      onHoldEnd={() => inst.releaseEffect('filter')}
                    />
                    <RepeatSlot
                      held={inst.repeatHeld}
                      division={inst.repeatDivision}
                      onHoldStart={() => inst.holdEffect('repeat')}
                      onHoldEnd={() => inst.releaseEffect('repeat')}
                      onDivision={inst.setRepeatDivision}
                    />
                    {/* Three different exits, kept apart: Cancel scene (in the scene strip)
                        restores the previous mix, Release FX (here, at the end of the Hold
                        FX row, past the division and apart from the held pads) lets go of
                        every held effect, Echo's included, and Panic (in the bar, or the
                        phone's bottom dock, so it never scrolls away) stops everything and
                        clears the tails. */}
                    <div className="deck-safety">
                      <button
                        type="button"
                        className="text-button"
                        disabled={!inst.echo && !inst.filterHeld && !inst.repeatHeld}
                        onClick={inst.releaseAllEffects}
                      >
                        Release FX
                      </button>
                    </div>
                  </div>
                </div>
                {/* Echo leads the Loop row (Night 21): a throw out of, or over, a loop.
                    Still momentary, still the same pad; Loop stays latched beside it. */}
                <div className="deck-pad-row deck-foot" role="group" aria-label="Echo and loop">
                  <PerformancePad
                    label="Echo"
                    hint="throw"
                    ariaLabel="Echo throw, while held"
                    latched={inst.echo}
                    onHoldStart={() => inst.holdEffect('echo')}
                    onHoldEnd={() => inst.releaseEffect('echo')}
                  />
                  <Segmented<number>
                    label={inst.loopBars ? `Loop · ${inst.loopBars} bar${inst.loopBars === 1 ? '' : 's'}` : 'Loop · off'}
                    value={inst.loopBars}
                    onPick={inst.pickLoop}
                    options={LOOP_OPTIONS}
                  />
                </div>
              </div>
            </div>
          </InstrumentPanel>
          </div>

          <InstrumentPanel title="Mix to the next track" views={workspaces ? ['mix'] : ['perform']} className="next-panel">
            <div className="next-row">
              <label className="next-select">
                <span className="control-label">Next</span>
                <select
                  className="next-song"
                  aria-label="Next song"
                  value={inst.nextId}
                  disabled={Boolean(inst.mixing)}
                  onChange={(event) => inst.setNextId(event.target.value)}
                >
                  {inst.tracks
                    .filter((item) => item.id !== track.id)
                    .map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} · {item.bpm} bpm
                      </option>
                    ))}
                </select>
              </label>
              <button
                type="button"
                aria-pressed={Boolean(inst.mixing)}
                className="mix-action tap"
                onClick={inst.autoMix}
              >
                <span className="block">{inst.mixing ? 'Mixing' : 'Auto mix'}</span>
                <span className="mix-action-note">{inst.mixing ?? 'track'}</span>
              </button>
              {(
                [
                  ['swap', 'Continuous mix', 'stem swap'],
                  ['plain', 'Continuous mix', 'song after song'],
                ] as const
              ).map(([mode, label, note]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={inst.continuous === mode}
                  className="mix-action tap"
                  // Picking one turns the other off; pressing the lit one stops.
                  onClick={() => inst.setContinuous((now) => (now === mode ? 'off' : mode))}
                >
                  <span className="block">{label}</span>
                  <span className="mix-action-note">{note}</span>
                </button>
              ))}
            </div>
          </InstrumentPanel>

        </main>

        <aside id="inspector" className="inspector panel" aria-label="Inspector">
          <Inspector
            tab={inspectorTab}
            onTab={setInspectorTab}
            stem={selected}
            stemMeta={metaFor(selected)}
            stemState={stateOf(selected)}
            stemStateLabel={stemStateLabel(stateOf(selected), soloedBy)}
            inst={inst}
            onShowPattern={() => openPattern(selected)}
          />
        </aside>
      </div>

      <PatternDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        inst={inst}
        stem={selected}
        onStem={setSelected}
        phone={phone}
      />

      <EventsDrawer
        id={eventsId}
        open={eventsOpen || arrangeView}
        source={inst.recording}
        onClose={closeEvents}
        returnFocus={eventsToggle}
        timeline={
          <TimelineToggle
            open={arrangementOpen}
            onToggle={() => setArrangementOpen(!arrangementOpen)}
            controls={arrangementId}
            buttonRef={timelineToggle}
          />
        }
      />
      <ArrangementDrawer
        id={arrangementId}
        open={arrangementOpen || arrangeView}
        editor={inst.arrangement}
        sceneName={sceneName}
        source={inst.recording}
        onClose={closeArrangement}
        returnFocus={arrangementReturn}
      />

      {workspaces && view === 'projects' ? (
        <section className="project-dialog project-page" aria-labelledby="projects-page-title">
          <h2 id="projects-page-title">Projects</h2>
          <ProjectPanel projects={projects} />
          {/* The phone app opens on the instrument; the device checks stay one tap away
              (MOBILE_NIGHT4_SPEC.md). A full page load: /diagnostics is its own page. */}
          <p className="project-page-foot">
            <a className="project-page-link tap" href="/diagnostics">App diagnostics</a>
          </p>
        </section>
      ) : null}

      {phone ? (
        <div className="phone-dock">
          <nav className="view-tabs" aria-label={workspaces ? 'Workspaces' : 'Views'}>
            {(workspaces
              ? WORKSPACES
              : ([
                  ['perform', 'Perform'],
                  ['mix', 'Mix'],
                  ['edit', 'Edit'],
                ] as const)
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={cx('view-tab tap')}
                aria-pressed={view === id}
                onClick={() => changeView(id)}
              >
                {label}
              </button>
            ))}
          </nav>
          <PanicButton onPanic={inst.panic} className="dock-panic" />
        </div>
      ) : null}
    </div>
  );
}
