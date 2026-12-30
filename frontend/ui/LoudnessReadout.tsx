/**
 * The live loudness reading (Night 25, version 1.1; ADR-039), under the compressor in the
 * inspector's Comp tab: compressing changes the level, so comparing by ear needs it here.
 *
 * It is the worklet's meter over everything that leaves it, the same meter the exports
 * use. Integrated and true peak cover one listen: they start again with playback, a new
 * track, or Reset. "—" is no reading (a window not filled yet, or
 * silence: anything under the standard's absolute gate, such as an echo's last tail).
 * The legend says what each letter covers, since a touch screen shows no tooltips.
 */

import { useEffect, useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { engine, type Telemetry } from '../lib/engine';
import { LOUDNESS_GATE } from '../lib/loudness';

const FIELDS: Array<[keyof Telemetry['loudness'], string, string, string]> = [
  ['momentary', 'M', 'Momentary', 'LUFS'],
  ['shortTerm', 'S', 'Short-term', 'LUFS'],
  ['integrated', 'I', 'Integrated', 'LUFS'],
  ['truePeak', 'TP', 'True peak', 'dBTP'],
];
/** Numbers slower than telemetry, so they can be read. */
const EVERY_MS = 200;

export function LoudnessReadout() {
  const values = useRef<Array<HTMLElement | null>>([]);
  useEffect(() => {
    let at = 0;
    return engine.subscribe((t) => {
      const now = performance.now();
      if (now - at < EVERY_MS) return;
      at = now;
      FIELDS.forEach(([key], i) => {
        const v = t.loudness[key];
        const el = values.current[i];
        if (el) el.textContent = v === null || v < LOUDNESS_GATE ? '—' : `${v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`;
      });
    });
  }, []);

  return (
    <fieldset className="inspector-group inspector-loudness" aria-label="Loudness">
      <legend className="inspector-legend">
        Loudness
        <span className="inspector-fold-values">
          <span className="sr-only">, </span>
          M 0.4 s · S 3 s · I, TP since Reset
        </span>
      </legend>
      <div className="loudness-row">
        <dl className="loudness-values">
          {FIELDS.map(([key, tag, name, unit], i) => (
            <div key={key} title={`${name}, ${unit}`}>
              <dt>
                <span aria-hidden="true">{tag}</span>
                <span className="sr-only">{`${name}, ${unit}`}</span>
              </dt>
              <dd ref={(el) => { values.current[i] = el; }} data-loudness={key}>—</dd>
            </div>
          ))}
        </dl>
        <button type="button" className="comp-reset" onClick={() => engine.resetLoudness()} aria-label="Reset loudness reading" title="Start integrated and true peak again">
          <RotateCcw aria-hidden="true" size={14} strokeWidth={2.25} />
        </button>
      </div>
    </fieldset>
  );
}
