import { useState } from 'react';
import type { useProjects } from '../lib/projects';
import { LOUDNESS_TARGETS, lufsText, peakText } from '../lib/loudness';
import {
  ARRANGEMENT_RATES, ARRANGEMENT_TAIL_SECONDS, DEFAULT_ARRANGEMENT_RENDER, estimateArrangement, formatBytes, formatDuration,
  type ArrangementRate,
} from '../lib/arrangement-renderer';

type Projects = ReturnType<typeof useProjects>;

/**
 * The Export group of the Projects dialog (Night 14): what to render, Current mix or
 * Arrangement, then the one action. Current mix is the export as it always was. For an
 * arrangement it shows what the file will be before it is made: its length in bars and
 * its tempo, the sample rate, the effect tail, the duration, the size, and progress while
 * it renders. No waveform: nothing is drawn that hasn't been rendered.
 */
export function ExportGroup({ p }: { p: Projects }) {
  const trackId = p.trackId;
  const [source, setSource] = useState<'mix' | 'arrangement'>('mix');
  const [rate, setRate] = useState<ArrangementRate>(DEFAULT_ARRANGEMENT_RENDER.sampleRate);
  const [tail, setTail] = useState(DEFAULT_ARRANGEMENT_RENDER.tail);
  const busy = p.exportProgress !== null;
  const a = p.arrangement;
  const est = a ? estimateArrangement(a, { sampleRate: rate, tail }) : null;
  const refusal = !a ? 'No arrangement is open. Start or open one in the Arrangement drawer.'
    : trackId && a.track !== trackId ? `This arrangement is for ${a.track}: load that track to export it.`
    : p.arrangementConflicts ? `Fix the arrangement's ${p.arrangementConflicts === 1 ? 'conflict' : `${p.arrangementConflicts} conflicts`} first.`
    : est?.refusal ?? null;
  const arrangement = source === 'arrangement';
  const target = LOUDNESS_TARGETS.find((t) => t.id === p.exportTarget);
  return (
    <div className="project-group" role="group" aria-label="Export">
      <div className="export-head">
        <span className="control-label" aria-hidden="true">Export</span>
        <div className="segmented export-source" role="radiogroup" aria-label="Export source">
          {(['mix', 'arrangement'] as const).map((v) => (
            <button key={v} type="button" role="radio" className="segment" aria-checked={source === v} tabIndex={source === v ? 0 : -1}
              disabled={busy} onClick={() => setSource(v)}>
              {v === 'mix' ? 'Current mix' : 'Arrangement'}
            </button>
          ))}
        </div>
      </div>
      {arrangement && (
        <div className="export-arrangement" data-testid="export-arrangement">
          <p className="export-meta" data-testid="export-meta">
            {a && est ? <>{a.lengthBars} bars · {round(est.bpm)} BPM · Stereo · 16-bit WAV</> : 'No arrangement'}
          </p>
          <div className="export-options">
            <div className="segmented export-rate" role="radiogroup" aria-label="Sample rate">
              {ARRANGEMENT_RATES.map((r) => (
                <button key={r} type="button" role="radio" className="segment" aria-checked={rate === r} tabIndex={rate === r ? 0 : -1}
                  disabled={busy} onClick={() => setRate(r)}>
                  {r / 1000} kHz
                </button>
              ))}
            </div>
            <label className="export-tail">
              <input type="checkbox" checked={tail} disabled={busy} onChange={(e) => setTail(e.target.checked)} />
              Include effect tail ({ARRANGEMENT_TAIL_SECONDS} s)
            </label>
          </div>
          {est && (
            <dl className="export-readout">
              <div><dt>Duration</dt><dd data-testid="export-duration">{formatDuration(est.seconds)}</dd></div>
              <div><dt>File size</dt><dd data-testid="export-size">{formatBytes(est.bytes)}</dd></div>
              <div><dt>Format</dt><dd>WAV</dd></div>
            </dl>
          )}
          {refusal && <p className="export-refusal" role="note" data-testid="export-refusal">{refusal}</p>}
        </div>
      )}
      <label className="export-loudness">
        <span>Loudness</span>
        <select value={p.exportTarget ?? ''} disabled={busy} onChange={(e) => p.setExportTarget(e.target.value || null)}>
          <option value="">As mixed</option>
          {LOUDNESS_TARGETS.map((t) => (
            <option key={t.id} value={t.id}>{t.label}, {lufsText(t.targetLufs)}</option>
          ))}
        </select>
      </label>
      {target && (
        <p className="export-meta" data-testid="export-loudness-note">
          One gain for the whole file, never past {peakText(target.truePeakDbtp)}. The mix isn’t limited or compressed to get there.
        </p>
      )}
      <div className="project-group-row">
        {arrangement
          ? <button className="project-primary" disabled={!!p.blocked || busy || !!refusal}
              onClick={() => void p.exportArrangement({ sampleRate: rate, tail })}>Render arrangement</button>
          : <button disabled={!!p.blocked || busy} onClick={() => void p.exportWav()}>Export WAV</button>}
        {busy && <button onClick={p.cancelExport}>Cancel export ({p.exportProgress}%)</button>}
        {p.native && <button onClick={() => void p.reveal()}>Reveal Export</button>}
      </div>
      {busy && (
        <div className="export-progress" role="progressbar" aria-label="Rendering" aria-valuemin={0} aria-valuemax={100} aria-valuenow={p.exportProgress ?? 0}>
          <span style={{ width: `${p.exportProgress ?? 0}%` }} />
        </div>
      )}
    </div>
  );
}

const round = (bpm: number) => (Number.isInteger(bpm) ? bpm : bpm.toFixed(1));
