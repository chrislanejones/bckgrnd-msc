/**
 * The inspector: the effects rack for the master, or the selected stem.
 *
 * Detail lives here rather than on the first screen (docs/DESIGN_PHILOSOPHY.md,
 * "Progressive complexity"). Continuous parameters are knobs; the echo's note
 * divisions stay a stepped row, because a division is a choice, not a position.
 * Every control here is wired to a parameter the engine has and tested
 * (engine-core/tests, tools/verify-audio.mjs); ranges and defaults come from
 * contracts/parameters.json.
 *
 * A control with no audible effect in the current state says so: with the echo
 * off, its feedback and return have nothing to act on and are disabled.
 */

import { useEffect, useId, useState } from 'react';
import { ChevronRight, MoveVertical, RotateCw } from 'lucide-react';
import { defaultSend, param, stemRange } from '../lib/contract';
import type { Instrument } from '../lib/instrument';
import { EFFECT_DEFAULTS, MASTER_DEFAULT } from '../lib/instrument';
import {
  BALANCE,
  DECAY,
  FEEDBACK,
  FILTER,
  ISOLATOR,
  LEVEL,
  RESONANCE,
  RETURN,
  ROOM,
  SEND,
  SWING,
  TEMPO,
  WIDTH,
  display,
} from '../lib/mappings';
import { STEM_NAMES, STEM_ROLES, type StemState } from '../lib/stems';
import type { StemId, StemMeta } from '../lib/types';
import { ControlLabel, Fader, PerformancePad, Segmented, StatusIndicator, useRangeGesture } from './controls';
import { CompressorRack } from './CompressorRack';
import { Knob } from './Knob';
import { LoudnessReadout } from './LoudnessReadout';
import type { SettingView } from './settingRack';
import { SidechainRack } from './SidechainRack';
import { useKnobDragSetting, type KnobDrag } from './knobPrefs';

/** Master rack, the mix bus compressor (Night 23), the kick sidechain (Night 24), or the selected stem. */
export type InspectorTab = 'master' | 'dynamics' | 'sidechain' | 'stem';

const ECHO_NAMES: Record<string, string> = {
  '1/16': 'sixteenth',
  '1/8T': 'eighth triplet',
  '1/8': 'eighth',
  '1/8.': 'dotted eighth',
  '1/4': 'quarter',
  '1/4.': 'dotted quarter',
};

/**
 * Whether Output is unfolded: a per-viewer preference, kept in localStorage like the
 * knob drag mode (knobPrefs.tsx) and never part of a project. Folded until chosen.
 */
const OUTPUT_KEY = 'bckgrnd-msc:output-open';
/** The compressor's Advanced row: a viewer preference too, folded until chosen. */
const COMP_ADVANCED_KEY = 'bckgrnd-msc:compressor-advanced-open';
const SIDECHAIN_ADVANCED_KEY = 'bckgrnd-msc:sidechain-advanced-open';
/** Comp and Side set their main pair with knobs until the matrix is chosen; one choice for both. */
const MATRIX_KEY = 'bckgrnd-msc:mix-matrix-open';

function readOpen(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === 'open';
  } catch {
    return false;
  }
}

/** A fold's open state, remembered between sessions where storage allows. */
function useRememberedOpen(key: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => readOpen(key));
  useEffect(() => {
    try {
      window.localStorage.setItem(key, open ? 'open' : 'folded');
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
  }, [key, open]);
  return [open, setOpen];
}

const ECHO_OPTIONS = (param('fx.echoTime').options ?? [])
  .filter((o) => o.value !== 0)
  .map((o) => ({ value: o.value, label: o.label, aria: `Echo every ${ECHO_NAMES[o.label] ?? o.label}` }));

export function Inspector({
  tab,
  onTab,
  stem,
  stemMeta,
  stemState,
  stemStateLabel,
  inst,
  onShowPattern,
}: {
  tab: InspectorTab;
  onTab: (tab: InspectorTab) => void;
  stem: StemId;
  stemMeta: StemMeta | undefined;
  stemState: StemState;
  stemStateLabel: string;
  inst: Instrument;
  onShowPattern: () => void;
}) {
  // Kept here rather than in the rack, so a visit to the stem tab doesn't fold it again,
  // and remembered between sessions.
  const [outputOpen, setOutputOpen] = useRememberedOpen(OUTPUT_KEY);
  const [compAdvancedOpen, setCompAdvancedOpen] = useRememberedOpen(COMP_ADVANCED_KEY);
  const [sidechainAdvancedOpen, setSidechainAdvancedOpen] = useRememberedOpen(SIDECHAIN_ADVANCED_KEY);
  const [matrixOpen, setMatrixOpen] = useRememberedOpen(MATRIX_KEY);
  const settingView = { view: matrixOpen ? 'matrix' : 'knobs', onView: (v: SettingView) => setMatrixOpen(v === 'matrix') } as const;
  return (
    <div className="inspector-body">
      {/* The tabs, then the panel's one setting as a header action, so the rack below
          fits a 1280 x 800 or 1024 x 768 screen without scrolling. */}
      <div className="inspector-head">
        <Segmented<InspectorTab>
          label="Inspect"
          hideLabel
          value={tab}
          onPick={onTab}
          options={[
            { value: 'master', label: 'Master' },
            { value: 'dynamics', label: 'Comp', aria: 'Compressor' },
            { value: 'sidechain', label: 'Side', aria: 'Sidechain' },
            { value: 'stem', label: STEM_NAMES[stem], aria: `Stem: ${STEM_NAMES[stem]}` },
          ]}
        />
        <KnobDragSetting />
      </div>
      {tab === 'master' ? (
        <MasterRack inst={inst} outputOpen={outputOpen} onOutputOpen={setOutputOpen} />
      ) : tab === 'dynamics' ? (
        <>
          <CompressorRack inst={inst} advancedOpen={compAdvancedOpen} onAdvancedOpen={setCompAdvancedOpen} {...settingView} />
          <LoudnessReadout />
        </>
      ) : tab === 'sidechain' ? (
        <SidechainRack inst={inst} advancedOpen={sidechainAdvancedOpen} onAdvancedOpen={setSidechainAdvancedOpen} {...settingView} />
      ) : (
        <StemControls
          stem={stem}
          meta={stemMeta}
          state={stemState}
          stateLabel={stemStateLabel}
          inst={inst}
          onShowPattern={onShowPattern}
        />
      )}
    </div>
  );
}

/** Whether anything reaches the echo line: the stem sends (echo time on) or the throw. */
function echoLive(inst: Instrument): boolean {
  return inst.echoBeats > 0 || inst.echo;
}

function MasterRack({
  inst,
  outputOpen,
  onOutputOpen,
}: {
  inst: Instrument;
  outputOpen: boolean;
  onOutputOpen: (open: boolean) => void;
}) {
  const { track, effects, setEffect } = inst;
  const outputId = useId();
  const echoOn = echoLive(inst);
  const echoNote = !echoOn ? 'Echo is off' : inst.echo ? 'Held open by the throw' : '';
  const echoNoteId = useId();
  const roomOff = effects['fx.reverbMix'] <= 0;
  const roomNoteId = useId();
  const resonanceNote = inst.filter >= 0.999 ? 'Heard as it closes' : '';
  const resonanceNoteId = useId();

  return (
    <>
      <fieldset className="inspector-group">
        <legend className="inspector-legend">Tempo and feel</legend>
        <div className="knob-row">
          <Knob
            label="Tempo"
            historyId="transport.bpm"
            value={inst.bpm}
            mapping={TEMPO}
            defaultValue={track?.bpm ?? inst.bpm}
            onChange={inst.setBpm}
          />
          <Knob
            label="Swing"
            historyId="transport.swing"
            value={inst.swing}
            mapping={SWING}
            defaultValue={track?.swing ?? inst.swing}
            onChange={inst.setSwing}
          />
        </div>
      </fieldset>

      <fieldset className="inspector-group">
        {/* A held filter is an override: the knobs keep showing the mix underneath,
            and the heading says what is on top of it for now. */}
        <legend className="inspector-legend">{inst.filterHeld ? 'Filter · held' : 'Filter'}</legend>
        {/* Resonance's note stands in the row's third column, as Echo's Time does,
            rather than holding two lines under the knob. */}
        <div className="knob-row">
          <Knob
            label="Cutoff"
            historyId="fx.filter"
            value={inst.filter}
            mapping={FILTER}
            defaultValue={1}
            onChange={inst.setFilter}
          />
          <Knob
            label="Resonance"
            historyId="fx.filterQ"
            value={effects['fx.filterQ']}
            mapping={RESONANCE}
            defaultValue={EFFECT_DEFAULTS['fx.filterQ']}
            onChange={(v) => setEffect('fx.filterQ', v)}
            describedBy={resonanceNote ? resonanceNoteId : undefined}
          />
          <p id={resonanceNoteId} className="knob-row-note">
            {resonanceNote}
          </p>
        </div>
      </fieldset>

      <fieldset className="inspector-group">
        <legend className="inspector-legend">Isolators</legend>
        <div className="knob-row">
          {(
            [
              ['low', 'Low', 'fx.low'],
              ['mid', 'Mid', 'fx.mid'],
              ['high', 'High', 'fx.high'],
            ] as const
          ).map(([id, label, historyId]) => (
            <Knob
              key={id}
              label={label}
              historyId={historyId}
              value={inst.bands[id]}
              mapping={ISOLATOR}
              defaultValue={1}
              onChange={(v) => inst.setBand(id, v)}
            />
          ))}
        </div>
      </fieldset>

      <fieldset className="inspector-group inspector-echo">
        {/* Held open by the throw is an override, said in the heading like a held
            filter, so the Time label stays one short line beside the knobs. */}
        <legend className="inspector-legend">
          {inst.echo ? 'Echo · held open by the throw' : 'Echo'}
          {/* A short window hides the word "Time" (styles.css), so "off" moves up here.
              Hidden from screen readers, which hear it in the Time label. */}
          {!echoOn ? (
            <span className="inspector-short-only" aria-hidden="true">
              {' · off'}
            </span>
          ) : null}
        </legend>
        {/* The echo's state is said once, in the Time label, rather than as the same
            note under both knobs. Screen readers get it on each knob as well. */}
        <Segmented<number>
          label={!echoOn ? 'Time · off' : 'Time'}
          value={inst.echoBeats}
          onPick={inst.pickEchoTime}
          options={ECHO_OPTIONS}
          perKnobColumn={2}
        />
        <span id={echoNoteId} className="sr-only">
          {echoNote}
        </span>
        <div className="knob-row">
          <Knob
            label="Feedback"
            historyId="fx.echoFeedback"
            value={effects['fx.echoFeedback']}
            mapping={FEEDBACK}
            defaultValue={EFFECT_DEFAULTS['fx.echoFeedback']}
            onChange={(v) => setEffect('fx.echoFeedback', v)}
            disabled={!echoOn}
            describedBy={echoNote ? echoNoteId : undefined}
          />
          <Knob
            label="Return"
            historyId="fx.echoReturn"
            value={effects['fx.echoReturn']}
            mapping={RETURN}
            defaultValue={EFFECT_DEFAULTS['fx.echoReturn']}
            onChange={(v) => setEffect('fx.echoReturn', v)}
            disabled={!echoOn}
            describedBy={echoNote ? echoNoteId : undefined}
          />
        </div>
      </fieldset>

      <fieldset className="inspector-group">
        {/* As with the echo, "off" is said once, in the heading, not as a note that
            holds two empty lines under Decay. */}
        <legend className="inspector-legend">{roomOff ? 'Room · off' : 'Room'}</legend>
        <span id={roomNoteId} className="sr-only">
          {roomOff ? 'Room is off' : ''}
        </span>
        <div className="knob-row">
          <Knob
            label="Mix"
            historyId="fx.reverbMix"
            value={effects['fx.reverbMix']}
            mapping={ROOM}
            defaultValue={EFFECT_DEFAULTS['fx.reverbMix']}
            onChange={(v) => setEffect('fx.reverbMix', v)}
          />
          <Knob
            label="Decay"
            historyId="fx.reverbDecay"
            value={effects['fx.reverbDecay']}
            mapping={DECAY}
            defaultValue={EFFECT_DEFAULTS['fx.reverbDecay']}
            onChange={(v) => setEffect('fx.reverbDecay', v)}
            disabled={roomOff}
            describedBy={roomOff ? roomNoteId : undefined}
          />
        </div>
      </fieldset>

      {/* Output is set once and left: it folds, with its three values on the heading,
          so the rack above fits a 1440 x 900 screen without scrolling. */}
      <fieldset className="inspector-group inspector-fold" aria-label="Output">
        <legend className="inspector-legend">
          <button
            type="button"
            className="inspector-fold-toggle"
            aria-expanded={outputOpen}
            aria-controls={outputId}
            onClick={() => onOutputOpen(!outputOpen)}
          >
            <ChevronRight className="inspector-fold-chevron" aria-hidden="true" size={12} strokeWidth={2.5} />
            Output
            {outputOpen ? null : (
              <span className="inspector-fold-values">
                {/* A pause between the heading and its values when read aloud. */}
                <span className="sr-only">, </span>
                {display(WIDTH, effects['fx.width'])} · {display(BALANCE, inst.stereo)} · {display(LEVEL, inst.master)}
              </span>
            )}
          </button>
        </legend>
        <div id={outputId} className="knob-row" hidden={!outputOpen}>
          <Knob
            label="Width"
            historyId="fx.width"
            value={effects['fx.width']}
            mapping={WIDTH}
            defaultValue={EFFECT_DEFAULTS['fx.width']}
            onChange={(v) => setEffect('fx.width', v)}
          />
          <Knob
            label="Balance"
            historyId="fx.stereo"
            value={inst.stereo}
            mapping={BALANCE}
            defaultValue={0.5}
            onChange={inst.setStereo}
          />
          <Knob
            label="Master"
            historyId="master.level"
            value={inst.master}
            mapping={LEVEL}
            defaultValue={MASTER_DEFAULT}
            onChange={inst.setMaster}
          />
        </div>
      </fieldset>
    </>
  );
}

function StemControls({
  stem,
  meta,
  state,
  stateLabel,
  inst,
  onShowPattern,
}: {
  stem: StemId;
  meta: StemMeta | undefined;
  state: StemState;
  stateLabel: string;
  inst: Instrument;
  onShowPattern: () => void;
}) {
  const volume = inst.vols?.[stem] ?? 0;
  const gesture = useRangeGesture(`stem.${stem}.volume`, volume);
  const sendsOn = inst.echoBeats > 0;
  return (
    <>
      <div className="inspector-stem-head">
        <div>
          <p className="inspector-stem-name">{STEM_NAMES[stem]}</p>
          <p className="inspector-stem-note">{STEM_ROLES[stem]}</p>
          {meta ? <p className="inspector-stem-note">Key {meta.keys} toggles sound</p> : null}
        </div>
        <StatusIndicator state={state} label={stateLabel} />
      </div>
      <div {...gesture}>
        <Fader
          label="Volume"
          display={Math.round(volume * 100)}
          unit="%"
          value={volume}
          {...stemRange('volume')}
          onChange={(v) => inst.setStemVolume(stem, v)}
        />
      </div>
      <div className="knob-row">
        <Knob
          label="Echo send"
          historyId={`stem.${stem}.send`}
          value={inst.sends[stem]}
          mapping={SEND}
          defaultValue={defaultSend(stem)}
          onChange={(v) => inst.setStemSend(stem, v)}
          disabled={!sendsOn}
          note={sendsOn ? '' : 'Echo time is off'}
        />
      </div>
      <div className="inspector-pads">
        <PerformancePad
          size="md"
          label="Solo"
          ariaLabel={`Solo ${STEM_NAMES[stem]}`}
          latched={inst.solo[stem]}
          onPress={() => inst.toggleSolo(stem)}
        />
        <PerformancePad
          size="md"
          label={inst.muted[stem] ? 'Bring in' : 'Cut'}
          ariaLabel={`${inst.muted[stem] ? 'Bring in' : 'Cut'} ${STEM_NAMES[stem]}`}
          latched={inst.muted[stem]}
          onPress={() => inst.toggleMute(stem)}
          keys={meta?.keys}
        />
      </div>
      <div className="inspector-group">
        <ControlLabel>Pattern</ControlLabel>
        <button type="button" className="text-button" onClick={onShowPattern}>
          Show the {STEM_NAMES[stem].toLowerCase()} pattern
        </button>
      </div>
    </>
  );
}

function KnobDragSetting() {
  const { mode, setMode } = useKnobDragSetting();
  return (
    <div className="inspector-setting">
      <Segmented<KnobDrag>
        label="Knobs turn by dragging"
        hideLabel
        title="Knobs turn by dragging"
        value={mode}
        onPick={setMode}
        options={[
          { value: 'vertical', label: 'Up and down', icon: <MoveVertical aria-hidden="true" size={14} strokeWidth={2.25} /> },
          { value: 'circular', label: 'Round', icon: <RotateCw aria-hidden="true" size={14} strokeWidth={2.25} /> },
        ]}
      />
    </div>
  );
}
