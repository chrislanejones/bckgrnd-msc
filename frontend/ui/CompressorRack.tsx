/**
 * The mix bus compressor (Night 23, version 1.1; ADR-037): the inspector's Comp tab,
 * beside the master rack. A tab rather than another group in the rack, so the rack keeps
 * its 1.0 layout and still fits a 1366 x 640 window without scrolling.
 *
 * Every control here is wired to the engine's `set_dynamics` and saved in the project
 * (`dynamics`, contracts/dynamics.json). While the compressor is bypassed its knobs have
 * nothing to act on, so they are disabled and the heading says so, as Echo and Room do.
 * The gain-reduction meter shows only what the engine reports: no reading while bypassed.
 */

import { useId } from 'react';
import { ChevronRight } from 'lucide-react';
import { DYNAMICS_DEFAULT, DYNAMICS_PRESETS, isDefaultDynamics, matchPreset, type DynamicsValueKey } from '../lib/dynamics';
import type { Instrument } from '../lib/instrument';
import { COMP_MAPPINGS, display } from '../lib/mappings';
import { Knob } from './Knob';
import { reductionMeter, SettingHead, StageMeter } from './settingRack';

const MAIN: Array<[DynamicsValueKey, string]> = [
  ['thresholdDb', 'Threshold'],
  ['ratio', 'Ratio'],
  ['attackMs', 'Attack'],
  ['releaseMs', 'Release'],
];

const ADVANCED: Array<[DynamicsValueKey, string]> = [
  ['kneeDb', 'Knee'],
  ['makeupDb', 'Makeup'],
  ['mix', 'Mix'],
];

/** What each preset is for, said plainly. None of them listens to a voice. */
const PRESET_NOTES: Record<string, string> = {
  'gentle-glue': 'A light hold on the whole mix.',
  punch: 'Firmer, with the attacks let through.',
  parallel: 'Squashed copy blended under the dry mix.',
  'podcast-bed': 'Steadier music level. It does not duck to a voice.',
};

const REDUCTION = reductionMeter((t) => t.dynamicsReduction);

export function CompressorRack({
  inst,
  advancedOpen,
  onAdvancedOpen,
}: {
  inst: Instrument;
  advancedOpen: boolean;
  onAdvancedOpen: (open: boolean) => void;
}) {
  const d = inst.dynamics;
  const advancedId = useId();
  const noteId = useId();
  const preset = matchPreset(d);
  const presetName = preset ? preset.name : 'Custom';
  const state = d.enabled ? presetName : 'bypassed';
  const bypassNote = d.enabled ? '' : 'The compressor is bypassed';

  return (
    <fieldset className="inspector-group inspector-comp" aria-label="Compressor">
      <legend className="inspector-legend">
        Mix bus compressor
        <span className="inspector-fold-values">
          <span className="sr-only">, </span>
          {state}
        </span>
      </legend>
      <div className="comp-body">
        <SettingHead
          name="compressor"
          enabled={d.enabled}
          onEnabled={inst.setDynamicsEnabled}
          presets={DYNAMICS_PRESETS}
          preset={preset?.id ?? null}
          onPreset={inst.applyDynamicsPreset}
          onReset={inst.resetDynamics}
          canReset={!isDefaultDynamics(d)}
        />
        <p className="comp-note">{preset && d.enabled ? PRESET_NOTES[preset.id] : '\u00a0'}</p>
        <span id={noteId} className="sr-only">
          {bypassNote}
        </span>
        <StageMeter enabled={d.enabled} meter={REDUCTION} />
        <div className="knob-row comp-knobs">
          {MAIN.map(([id, label]) => (
            <Knob
              key={id}
              label={label}
              historyId={`dynamics.${id}`}
              value={d[id]}
              mapping={COMP_MAPPINGS[id]}
              defaultValue={DYNAMICS_DEFAULT[id]}
              onChange={(v) => inst.setDynamicsValue(id, v)}
              disabled={!d.enabled}
              describedBy={bypassNote ? noteId : undefined}
            />
          ))}
        </div>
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
              {ADVANCED.map(([id]) => display(COMP_MAPPINGS[id], d[id])).join(' · ')}
            </span>
          )}
        </button>
        <div id={advancedId} className="knob-row comp-knobs" hidden={!advancedOpen}>
          {ADVANCED.map(([id, label]) => (
            <Knob
              key={id}
              label={label}
              historyId={`dynamics.${id}`}
              value={d[id]}
              mapping={COMP_MAPPINGS[id]}
              defaultValue={DYNAMICS_DEFAULT[id]}
              onChange={(v) => inst.setDynamicsValue(id, v)}
              disabled={!d.enabled}
              describedBy={bypassNote ? noteId : undefined}
            />
          ))}
        </div>
      </div>
    </fieldset>
  );
}
