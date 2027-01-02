/**
 * The kick sidechain (Night 24, version 1.1; ADR-038): the inspector's Side tab, beside
 * Comp. The kick turns the target stems down in the engine; there is no other trigger,
 * so it is stated here rather than offered as a choice.
 *
 * Every control is wired to the engine's `set_sidechain` and saved in the project
 * (`sidechain`, contracts/sidechain.json). As in the compressor's rack, the controls are
 * disabled while it is bypassed, and both meters show only what the engine reports: the
 * kick as the detector hears it, and the reduction it caused.
 */

import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import type { Instrument } from '../lib/instrument';
import { SIDECHAIN_MAPPINGS, display } from '../lib/mappings';
import {
  SIDECHAIN_DEFAULT,
  SIDECHAIN_PRESETS,
  SIDECHAIN_TARGETS,
  isDefaultSidechain,
  matchSidechainPreset,
  type SidechainTarget,
  type SidechainValueKey,
} from '../lib/sidechain';
import { Segmented } from './controls';
import { SIDECHAIN_MATRIX } from '../lib/matrix';
import { Knob } from './Knob';
import { MatrixReadout, ParameterMatrix } from './ParameterMatrix';
import { PumpTrace } from './PumpTrace';
import { reductionMeter, SettingHead, SettingNote, StageMeter, type MeterSpec, type SettingView } from './settingRack';

const MAIN: Array<[SidechainValueKey, string]> = [
  ['amountDb', 'Amount'],
  ['attackMs', 'Attack'],
  ['releaseMs', 'Release'],
  ['mix', 'Mix'],
];

/** The main values the matrix doesn't set: they stay knobs beside it. */
const MATRIX_REST = MAIN.filter(([id]) => id !== SIDECHAIN_MATRIX.rows.id && id !== SIDECHAIN_MATRIX.columns.id);

const ADVANCED: Array<[SidechainValueKey, string]> = [
  ['thresholdDb', 'Threshold'],
  ['ratio', 'Ratio'],
  ['kneeDb', 'Knee'],
  ['keyHpfHz', 'Key filter'],
];

const PRESET_NOTES: Record<string, string> = {
  'subtle-space': 'A small dip under each kick, up to 3 dB.',
  'kick-space': 'Clear room for the kick, up to 6 dB.',
  'deep-pump': 'The music breathes with the kick, up to 12 dB.',
  'tight-bass': 'Only the bass dips, and it is back quickly.',
};

const REDUCTION = reductionMeter((t) => t.sidechainReduction);
/** The kick after its fader and the key filter: what the detector hears. */
const KICK: MeterSpec = {
  tag: 'Kick',
  name: 'Kick trigger level',
  min: -60,
  max: 0,
  from: 'left',
  read: (t) => t.sidechainKey,
  value: (r) => r,
  text: (v) => (v < -60 ? 'quiet' : `${v <= -0.05 ? '−' : ''}${Math.abs(v).toFixed(1)} dB`),
  spoken: (v) => (v < -60 ? 'no kick' : `${v.toFixed(1)} dB`),
};

export function SidechainRack({
  inst,
  advancedOpen,
  onAdvancedOpen,
  view,
  onView,
}: {
  inst: Instrument;
  advancedOpen: boolean;
  onAdvancedOpen: (open: boolean) => void;
  view: SettingView;
  onView: (view: SettingView) => void;
}) {
  const d = inst.sidechain;
  const advancedId = useId();
  const noteId = useId();
  const readoutId = useId();
  const preset = matchSidechainPreset(d);
  const state = d.enabled ? (preset?.name ?? 'Custom') : 'bypassed';
  const bypassNote = d.enabled ? '' : 'The sidechain is bypassed';
  const knob = ([id, label]: [SidechainValueKey, string]) => (
    <Knob
      key={id}
      label={label}
      historyId={`sidechain.${id}`}
      value={d[id]}
      mapping={SIDECHAIN_MAPPINGS[id]}
      defaultValue={SIDECHAIN_DEFAULT[id]}
      onChange={(v) => inst.setSidechainValue(id, v)}
      disabled={!d.enabled}
      describedBy={bypassNote ? noteId : undefined}
    />
  );

  return (
    <fieldset className="inspector-group inspector-comp inspector-sidechain" aria-label="Kick sidechain">
      <legend className="inspector-legend">
        Kick sidechain
        <span className="inspector-fold-values">
          <span className="sr-only">, </span>
          {state}
        </span>
      </legend>
      <div className="comp-body">
        <SettingHead
          name="sidechain"
          enabled={d.enabled}
          onEnabled={inst.setSidechainEnabled}
          presets={SIDECHAIN_PRESETS}
          preset={preset?.id ?? null}
          onPreset={inst.applySidechainPreset}
          onReset={inst.resetSidechain}
          canReset={!isDefaultSidechain(d)}
        />
        <SettingNote view={view} onView={onView}>
          {view === 'matrix' ? <MatrixReadout id={readoutId} matrix={SIDECHAIN_MATRIX} values={d} /> : preset && d.enabled ? PRESET_NOTES[preset.id] : null}
        </SettingNote>
        <span id={noteId} className="sr-only">
          {bypassNote}
        </span>
        <div className="sidechain-route">
          <span className="sidechain-trigger">
            <span className="sidechain-route-label">Trigger</span> Kick
          </span>
          <Segmented<SidechainTarget>
            label="Ducks"
            radio
            value={d.target}
            onPick={inst.setSidechainTarget}
            disabled={!d.enabled}
            describedBy={bypassNote ? noteId : undefined}
            options={SIDECHAIN_TARGETS.map((t) => ({ value: t.id, label: t.label }))}
            title="Bass: the bass alone. Music: bass, stab, lead, pad and arp."
          />
        </div>
        <StageMeter enabled={d.enabled} meter={KICK} />
        <StageMeter enabled={d.enabled} meter={REDUCTION} />
        <PumpTrace setting={d} bpm={inst.bpm} />
        {view === 'matrix' ? (
          <ParameterMatrix
            matrix={SIDECHAIN_MATRIX}
            values={d}
            onPick={inst.setSidechainValues}
            disabled={!d.enabled}
            describedBy={bypassNote ? `${readoutId} ${noteId}` : readoutId}
          />
        ) : null}
        <div className="knob-row comp-knobs">{(view === 'matrix' ? MATRIX_REST : MAIN).map(knob)}</div>
        <button
          type="button"
          className="comp-advanced-toggle"
          aria-expanded={advancedOpen}
          aria-controls={advancedId}
          onClick={() => onAdvancedOpen(!advancedOpen)}
        >
          <ChevronRight className="inspector-fold-chevron" aria-hidden="true" size={12} strokeWidth={2.5} />
          Advanced
          {advancedOpen ? null : (
            <span className="inspector-fold-values">
              <span className="sr-only">, </span>
              {ADVANCED.map(([id]) => display(SIDECHAIN_MAPPINGS[id], d[id])).join(' · ')}
            </span>
          )}
        </button>
        <div id={advancedId} className="knob-row comp-knobs" hidden={!advancedOpen}>
          {ADVANCED.map(knob)}
        </div>
      </div>
    </fieldset>
  );
}
