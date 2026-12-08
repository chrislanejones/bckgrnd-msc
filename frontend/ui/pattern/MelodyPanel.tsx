/**
 * Melodic variation (Night 16): pitch-aware variation for the bass and the lead.
 *
 *     Melodic variation                              Bass · Lead
 *     [the bar's notes, small]
 *     Density    ──────●────  55%
 *     Variation  ──●───────  25%
 *     Octave     -2 -1 [0] +1 +2
 *     [x] Lock notes to musical scale   [x] Follow the chords
 *     Range  Bar 5 · Groove · Whole lane     Seed [42] New seed
 *     [ Generate variation ]   Reset lane
 *
 * Generating previews a candidate (Keep or Revert in the editor's preview bar), made
 * by `lib/melody.ts` from the lane as it is now: the same seed gives the same notes.
 * While a melody is previewed, moving a control makes it again from the same source.
 * Reset lane puts the lane back as the track wrote it, in the song's current chords.
 */

import { useState } from 'react';
import { RotateCcw, Shuffle } from 'lucide-react';
import { changeSummary } from '../../lib/editing';
import { chordAt, chordName, factoryInHarmony } from '../../lib/harmony';
import type { Instrument } from '../../lib/instrument';
import { DEFAULT_MELODY, generateMelody, type MelodySettings } from '../../lib/melody';
import { STEPS_PER_BAR, laneSpec, type LaneId, type NoteEvent, type Pattern } from '../../lib/patterns';
import { Segmented, cx } from '../controls';
import { noteName, partOf, pct } from './shared';

type Range = 'bar' | 'part' | 'lane';
type Settings = Omit<MelodySettings, 'from' | 'to'> & { range: Range };

const newSeed = () => Math.floor(Math.random() * 99_999) + 1;
const OCTAVES = [-2, -1, 0, 1, 2];

export function MelodyPanel({
  inst,
  lane,
  bar,
  shown,
  onLane,
  onPin,
  onMessage,
}: {
  inst: Instrument;
  lane: LaneId;
  bar: number;
  /** The lane as the editor shows it (the candidate while one is previewed). */
  shown: Pattern | null;
  onLane: (lane: 'bass' | 'lead') => void;
  onPin: () => void;
  onMessage: (m: string) => void;
}) {
  const ws = inst.patterns;
  const spec = laneSpec(lane);
  const [s, setS] = useState<Settings>({ ...DEFAULT_MELODY, seed: newSeed(), range: 'part' });
  const harmony = ws.songHarmony;
  const locked = ws.locks.lanes.includes(lane);
  const previewing = ws.preview?.title.startsWith('Melody') ?? false;
  const blocked = Boolean(inst.mixing) || (Boolean(ws.preview) && !previewing);

  const range = (r: Range): [number, number, string] => {
    if (r === 'lane') return [0, 255, 'whole lane'];
    if (r === 'part') {
      const first = Math.floor(bar / 4) * 4;
      return [first * 16, first * 16 + 63, `bars ${first + 1}–${first + 4} (${partOf(bar)})`];
    }
    return [bar * 16, bar * 16 + 15, `bar ${bar + 1}`];
  };

  function generate(next: Settings = s) {
    const source = ws.lane(lane);
    if (!source) return;
    const [from, to, where] = range(next.range);
    const candidate = generateMelody(source, harmony, { ...next, from, to }, ws.locks);
    if (!candidate) {
      onMessage(`${spec.label} is locked; unlock it to vary it.`);
      return;
    }
    onPin();
    ws.startPreview({
      lane,
      candidate,
      title: `Melody ${spec.label.toLowerCase()} · seed ${next.seed}`,
      summary: changeSummary(source, candidate),
      scope: `${spec.label} · ${where} · density ${pct(next.density)}% · variation ${pct(next.variation)}%${next.octave ? ` · octave ${next.octave > 0 ? '+' : ''}${next.octave}` : ''}${next.scaleLock ? ' · in the scale' : ''}${next.chordAware ? ' · on the chords' : ''}`,
    });
  }

  // A melody being previewed follows its controls, always from the same source.
  function set(patch: Partial<Settings>) {
    const next = { ...s, ...patch };
    setS(next);
    if (previewing && ws.preview?.lane === lane) generate(next);
  }

  function reset() {
    const t = inst.track;
    if (!t || ws.preview) return;
    const back = factoryInHarmony(t, lane, ws.working, ws.harmony);
    if (!ws.working[lane] && !back) {
      onMessage(`${spec.label} is already as the track wrote it`);
      return;
    }
    onPin();
    ws.commit(`Reset ${spec.label.toLowerCase()}`, { [lane]: back });
    onMessage(`${spec.label} reset to the track's own part${back ? ', in the song’s chords' : ''}`);
  }

  return (
    <div className="editor-panel melody-panel" role="group" aria-label="Melodic variation">
      <div className="chord-head">
        <h3 className="chord-title">Melodic variation</h3>
        <Segmented<'bass' | 'lead'>
          label="Melodic lane"
          hideLabel
          value={lane === 'bass' ? 'bass' : 'lead'}
          onPick={onLane}
          options={[
            { value: 'bass', label: 'Bass' },
            { value: 'lead', label: 'Lead' },
          ]}
        />
      </div>

      <NotePreview pattern={shown} bar={bar} lane={lane} chord={harmony ? chordName(harmony.key, harmony.scale, chordAt(harmony, bar)) : null} />

      <div className="melody-sliders">
        <label className="melody-slider">
          <span>Density</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct(s.density)}
            disabled={blocked}
            onChange={(e) => set({ density: Number(e.target.value) / 100 })}
            aria-valuetext={`${pct(s.density)}%`}
          />
          <output className="tabular-nums">{pct(s.density)}%</output>
        </label>
        <label className="melody-slider">
          <span>Variation</span>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={pct(s.variation)}
            disabled={blocked}
            onChange={(e) => set({ variation: Number(e.target.value) / 100 })}
            aria-valuetext={`${pct(s.variation)}%`}
          />
          <output className="tabular-nums">{pct(s.variation)}%</output>
        </label>
        <div className="melody-slider">
          <span id="melody-octave">Octave</span>
          <Segmented<number>
            label="Octave"
            hideLabel
            value={s.octave}
            onPick={(octave) => set({ octave })}
            options={OCTAVES.map((o) => ({ value: o, label: o > 0 ? `+${o}` : String(o), aria: `Octave ${o > 0 ? '+' : ''}${o}` }))}
          />
        </div>
      </div>

      <div className="panel-row">
        <label className="field check">
          <input type="checkbox" checked={s.scaleLock} disabled={blocked} onChange={(e) => set({ scaleLock: e.target.checked })} />
          <span>Lock notes to musical scale</span>
        </label>
        <label className="field check">
          <input type="checkbox" checked={s.chordAware} disabled={blocked} onChange={(e) => set({ chordAware: e.target.checked })} />
          <span>Follow the chords</span>
        </label>
      </div>

      <div className="panel-row">
        <Segmented<Range>
          label="Range"
          value={s.range}
          onPick={(r) => set({ range: r })}
          options={[
            { value: 'bar', label: `Bar ${bar + 1}` },
            { value: 'part', label: partOf(bar) },
            { value: 'lane', label: 'Whole lane' },
          ]}
        />
        <label className="field">
          <span>Seed</span>
          <input
            type="number"
            min={1}
            max={99999}
            value={s.seed}
            disabled={blocked}
            onChange={(e) => set({ seed: Math.max(1, Math.min(99999, Math.floor(Number(e.target.value)) || 1)) })}
          />
        </label>
        <button type="button" className="segment tap" disabled={blocked} onClick={() => set({ seed: newSeed() })}>
          New seed
        </button>
      </div>

      <div className="panel-row melody-actions">
        <button
          type="button"
          className="segment tap is-primary melody-generate"
          disabled={blocked || locked}
          onClick={() => generate()}
        >
          <Shuffle className="size-3.5" aria-hidden /> Generate variation
        </button>
        <button type="button" className="segment tap" disabled={Boolean(ws.preview) || Boolean(inst.mixing)} onClick={reset}>
          <RotateCcw className="size-3.5" aria-hidden /> Reset lane
        </button>
      </div>
      {locked ? <p className="panel-lede">{spec.label} is locked; unlock it to vary it.</p> : null}
      <p className="editor-hint">
        {harmony
          ? 'Pitches move within the song’s key and chords. Locked notes and each bar’s first note keep their place; silent bars stay silent.'
          : 'This track records no chords, so pitches stay on the notes the lane already uses.'}
      </p>
    </div>
  );
}

/** The bar's notes, small: a picture of what Generate is working on, not an editor. */
function NotePreview({ pattern, bar, lane, chord }: { pattern: Pattern | null; bar: number; lane: LaneId; chord: string | null }) {
  const from = bar * STEPS_PER_BAR;
  const notes = ((pattern?.events ?? []) as NoteEvent[]).filter((e) => e.step + e.len > from && e.step < from + STEPS_PER_BAR);
  const pitches = notes.flatMap((e) => e.notes);
  const [lo0, hi0] = laneSpec(lane).range ?? [0, 127];
  const mid = pitches.length ? Math.round((Math.min(...pitches) + Math.max(...pitches)) / 2) : lane === 'bass' ? 40 : 67;
  let lo = Math.min(pitches.length ? Math.min(...pitches) : mid - 4, mid - 4);
  let hi = Math.max(pitches.length ? Math.max(...pitches) : mid + 4, mid + 4);
  lo = Math.max(lo0, lo);
  hi = Math.min(hi0, Math.max(hi, lo + 8));
  const rows = Array.from({ length: hi - lo + 1 }, (_, i) => hi - i);
  return (
    <figure className="note-preview" aria-label={`${laneSpec(lane).label}, bar ${bar + 1}: ${notes.length} notes${chord ? `, over ${chord}` : ''}`}>
      <div className="note-preview-grid" style={{ gridTemplateRows: `repeat(${rows.length}, 1fr)` }}>
        {[0, 1, 2, 3].map((b) => (
          <span key={`beat${b}`} className="note-preview-beat" style={{ gridRow: `1 / ${rows.length + 1}`, gridColumn: `${2 + b * 4} / span 4` }} />
        ))}
        {rows.map((p, r) => (
          <span key={p} className={cx('note-preview-row', [1, 3, 6, 8, 10].includes(p % 12) && 'is-black')} style={{ gridRow: r + 1 }}>
            {p % 12 === 0 || r === 0 || r === rows.length - 1 ? noteName(p) : ''}
          </span>
        ))}
        {notes.flatMap((e) =>
          e.notes
            .filter((p) => p >= lo && p <= hi)
            .map((p) => {
              const start = Math.max(0, e.step - from);
              const end = Math.min(STEPS_PER_BAR, e.step - from + e.len);
              return (
                <span
                  key={`${e.id}-${p}`}
                  className={cx('note-preview-note', e.accent && 'is-accent')}
                  style={{ gridRow: hi - p + 1, gridColumn: `${start + 2} / ${end + 2}`, opacity: 0.55 + e.vel * 0.45 }}
                />
              );
            }),
        )}
      </div>
      <figcaption className="note-preview-chord">
        Bar {bar + 1}
        {chord ? ` · ${chord}` : ''}
        {notes.length === 0 ? ` · no ${laneSpec(lane).label.toLowerCase()} here: a silent bar stays silent` : ''}
      </figcaption>
    </figure>
  );
}
