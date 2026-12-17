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

import { useEffect, useId, useRef } from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import { DYNAMICS_DEFAULT, DYNAMICS_PRESETS, isDefaultDynamics, matchPreset, type DynamicsValueKey } from '../lib/dynamics';
import { engine } from '../lib/engine';
import type { Instrument } from '../lib/instrument';
import { COMP_MAPPINGS, display } from '../lib/mappings';
import { Knob } from './Knob';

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

/** The meter's full scale, in dB of gain reduction. */
const METER_RANGE_DB = 20;
/** How fast the meter's bar falls back between readings, in dB per second. */
const METER_FALL_DB_PER_S = 24;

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
  const presetId = useId();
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
        <div className="comp-head">
          <button
            type="button"
            role="switch"
            className="comp-switch"
            aria-checked={d.enabled}
            onClick={() => inst.setDynamicsEnabled(!d.enabled)}
          >
            <span className="comp-switch-track" aria-hidden="true">
              <span className="comp-switch-thumb" />
            </span>
            <span>{d.enabled ? 'On' : 'Bypassed'}</span>
            <span className="sr-only"> (compressor)</span>
          </button>
          <label className="comp-preset" htmlFor={presetId}>
            <span className="sr-only">Compressor preset</span>
            <select
              id={presetId}
              value={preset?.id ?? 'custom'}
              onChange={(e) => {
                if (e.target.value !== 'custom') inst.applyDynamicsPreset(e.target.value);
              }}
            >
              {preset ? null : (
                <option value="custom" disabled>
                  Custom
                </option>
              )}
              {DYNAMICS_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="comp-reset"
            onClick={inst.resetDynamics}
            disabled={isDefaultDynamics(d)}
            aria-label="Reset compressor to default (bypassed)"
            title="Reset to default (bypassed)"
          >
            <RotateCcw aria-hidden="true" size={14} strokeWidth={2.25} />
          </button>
        </div>
        <p className="comp-note">{preset && d.enabled ? PRESET_NOTES[preset.id] : '\u00a0'}</p>
        <span id={noteId} className="sr-only">
          {bypassNote}
        </span>
        <ReductionMeter enabled={d.enabled} />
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

/**
 * Gain reduction as the engine reports it: the deepest since the last telemetry frame.
 * Written to the DOM from telemetry, without a React render. The bar falls back at a
 * fixed rate between readings so it can be read; the number is the latest reading.
 * No telemetry reading (bypassed, or nothing playing through the engine yet) shows no
 * value, never a made-up zero.
 */
function ReductionMeter({ enabled }: { enabled: boolean }) {
  const bar = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const meter = useRef<HTMLDivElement>(null);
  const shown = useRef({ db: 0, at: 0, spoke: 0 });

  useEffect(() => {
    const clear = () => {
      shown.current = { db: 0, at: 0, spoke: 0 };
      if (bar.current) bar.current.style.transform = 'scaleX(0)';
      if (text.current) text.current.textContent = '—';
      const m = meter.current;
      if (m) {
        m.setAttribute('aria-valuenow', '0');
        m.setAttribute('aria-valuetext', 'no reading');
      }
    };
    clear();
    return engine.subscribe((t) => {
      const r = t.dynamicsReduction;
      // A bypassed compressor shows no reading, even one still settling in the engine.
      if (r === null || !enabled) {
        if (shown.current.at !== 0) clear();
        return;
      }
      const now = performance.now();
      const s = shown.current;
      const depth = Math.min(METER_RANGE_DB, Math.max(0, -r));
      const fallen = s.at ? Math.max(0, s.db - (METER_FALL_DB_PER_S * (now - s.at)) / 1000) : 0;
      s.db = Math.max(depth, fallen);
      s.at = now;
      if (bar.current) bar.current.style.transform = `scaleX(${s.db / METER_RANGE_DB})`;
      if (text.current) text.current.textContent = `${depth < 0.05 ? '0.0' : `−${depth.toFixed(1)}`} dB`;
      // A screen reader hears the value when it asks; the attributes change a few
      // times a second, not every frame.
      if (now - s.spoke > 250 && meter.current) {
        s.spoke = now;
        meter.current.setAttribute('aria-valuenow', depth.toFixed(1));
        meter.current.setAttribute('aria-valuetext', `${depth.toFixed(1)} dB of gain reduction`);
      }
    });
  }, [enabled]);

  return (
    <div
      ref={meter}
      className="comp-meter"
      role="meter"
      aria-label="Gain reduction"
      aria-valuemin={0}
      aria-valuemax={METER_RANGE_DB}
      data-enabled={enabled ? 'true' : 'false'}
    >
      <span className="comp-meter-label" aria-hidden="true">
        GR
      </span>
      <span className="comp-meter-track" aria-hidden="true">
        <span ref={bar} className="comp-meter-fill" />
      </span>
      <span ref={text} className="comp-meter-value" aria-hidden="true">
        —
      </span>
    </div>
  );
}
