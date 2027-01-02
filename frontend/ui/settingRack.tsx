/**
 * What the inspector's two mix-processing tabs share (the compressor, Night 23, and the
 * kick sidechain, Night 24): the header row (switch, preset menu, reset) and the
 * telemetry meters. Styled by the `.comp-*` rules.
 */

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { engine, type Telemetry } from '../lib/engine';
import { Segmented } from './controls';

/** How fast a bar falls back between readings, so a momentary dip can be seen. */
const METER_FALL_DB_PER_S = 24;

/** What a meter shows. Keep one constant per meter: the subscription follows it. */
export type MeterSpec = {
  /** The visible tag, short: "GR", "Kick". */
  tag: string;
  /** The meter's accessible name. */
  name: string;
  min: number;
  max: number;
  /** The bar's end that stays put: reduction grows from the right, a level from the left. */
  from: 'left' | 'right';
  /** The engine's reading this frame, or null for none. */
  read: (t: Telemetry) => number | null;
  /** The reading as a value between `min` and `max`. */
  value: (reading: number) => number;
  text: (value: number) => string;
  spoken: (value: number) => string;
};

/** A gain-reduction meter from a stage's reading (dB, 0 or negative), 20 dB full scale. */
export const reductionMeter = (read: MeterSpec['read']): MeterSpec => ({
  tag: 'GR',
  name: 'Gain reduction',
  min: 0,
  max: 20,
  from: 'right',
  read,
  value: (r) => -r,
  text: (v) => `${v < 0.05 ? '0.0' : `−${v.toFixed(1)}`} dB`,
  spoken: (v) => `${v.toFixed(1)} dB of gain reduction`,
});

/** On/Bypassed, the preset menu (Custom once a value leaves the preset) and Reset. */
export function SettingHead({
  name,
  enabled,
  onEnabled,
  presets,
  preset,
  onPreset,
  onReset,
  canReset,
}: {
  /** The stage in a sentence: "compressor", "sidechain". */
  name: string;
  enabled: boolean;
  onEnabled: (enabled: boolean) => void;
  presets: ReadonlyArray<{ id: string; name: string }>;
  /** The preset the setting matches, or null for a custom one. */
  preset: string | null;
  onPreset: (id: string) => void;
  onReset: () => void;
  canReset: boolean;
}) {
  const presetId = useId();
  const title = name[0]!.toUpperCase() + name.slice(1);
  return (
    <div className="comp-head">
      <button
        type="button"
        role="switch"
        className="comp-switch"
        aria-checked={enabled}
        onClick={() => onEnabled(!enabled)}
      >
        <span className="comp-switch-track" aria-hidden="true">
          <span className="comp-switch-thumb" />
        </span>
        <span>{enabled ? 'On' : 'Bypassed'}</span>
        <span className="sr-only"> ({name})</span>
      </button>
      <label className="comp-preset" htmlFor={presetId}>
        <span className="sr-only">{title} preset</span>
        <select
          id={presetId}
          value={enabled && preset ? preset : 'current'}
          onChange={(e) => {
            if (e.target.value !== 'current') onPreset(e.target.value);
          }}
        >
          {/* Bypassed, the name shown is not the preset's own option, so picking that preset
              is a change and turns the stage on. */}
          {enabled && preset ? null : (
            <option value="current" disabled hidden={preset !== null}>
              {presets.find((p) => p.id === preset)?.name ?? 'Custom'}
            </option>
          )}
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="comp-reset"
        onClick={onReset}
        disabled={!canReset}
        aria-label={`Reset ${name} to default (bypassed)`}
        title="Reset to default (bypassed)"
      >
        <RotateCcw aria-hidden="true" size={14} strokeWidth={2.25} />
      </button>
    </div>
  );
}

/** The two ways to set a stage's main pair (Night 29). A viewer preference, never saved in a project. */
export type SettingView = 'knobs' | 'matrix';

/** One short line (what the preset is for, or the matrix's values), and Knobs or Matrix for
    the controls under it. */
export function SettingNote({ children, view, onView }: { children: ReactNode; view: SettingView; onView: (view: SettingView) => void }) {
  return (
    <div className="setting-view">
      <p className="comp-note">{children}</p>
      <Segmented<SettingView>
        radio
        label="Set with"
        hideLabel
        value={view}
        onPick={onView}
        options={[
          { value: 'knobs', label: 'Knobs' },
          { value: 'matrix', label: 'Matrix' },
        ]}
      />
    </div>
  );
}

/**
 * A value as the engine reports it: the extreme since the last telemetry frame. Written
 * to the DOM from telemetry, without a React render. The bar falls back at a fixed rate
 * between readings so it can be read; the number is the latest reading. No telemetry
 * reading (bypassed, or nothing playing through the engine yet) shows no value, never a
 * made-up zero.
 */
export function StageMeter({ enabled, meter: m }: { enabled: boolean; meter: MeterSpec }) {
  const bar = useRef<HTMLSpanElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const shown = useRef({ value: m.min, at: 0, spoke: 0 });

  useEffect(() => {
    const clear = () => {
      shown.current = { value: m.min, at: 0, spoke: 0 };
      if (bar.current) bar.current.style.transform = 'scaleX(0)';
      if (text.current) text.current.textContent = '—';
      root.current?.setAttribute('aria-valuenow', String(m.min));
      root.current?.setAttribute('aria-valuetext', 'no reading');
    };
    clear();
    return engine.subscribe((t) => {
      const r = m.read(t);
      // A bypassed stage shows no reading, even one still settling in the engine.
      if (r === null || !enabled) {
        if (shown.current.at !== 0) clear();
        return;
      }
      const now = performance.now();
      const s = shown.current;
      const value = m.value(r);
      const inRange = Math.min(m.max, Math.max(m.min, value));
      const fallen = s.at ? s.value - (METER_FALL_DB_PER_S * (now - s.at)) / 1000 : m.min;
      s.value = Math.max(inRange, fallen);
      s.at = now;
      if (bar.current) bar.current.style.transform = `scaleX(${(s.value - m.min) / (m.max - m.min)})`;
      if (text.current) text.current.textContent = m.text(value);
      // A screen reader hears the value when it asks; the attributes change a few
      // times a second, not every frame.
      if (now - s.spoke > 250 && root.current) {
        s.spoke = now;
        root.current.setAttribute('aria-valuenow', inRange.toFixed(1));
        root.current.setAttribute('aria-valuetext', m.spoken(value));
      }
    });
  }, [enabled, m]);

  return (
    <div
      ref={root}
      className="comp-meter"
      role="meter"
      aria-label={m.name}
      aria-valuemin={m.min}
      aria-valuemax={m.max}
      data-enabled={enabled ? 'true' : 'false'}
      data-from={m.from}
    >
      <span className="comp-meter-label" aria-hidden="true">
        {m.tag}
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
