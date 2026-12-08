/**
 * Chords (Night 16): the song's key, scale and progression, in the Pattern editor.
 *
 *     Chord progression                         4 bars · 8 bars
 *     Key [A ▾]   Scale  Major · Minor
 *     [Bar 1 Am i] [Bar 2 Am i] [Bar 3 F VI] [Bar 4 Em v]
 *     Choose a chord for bar 1:  Am i · Bdim ii° · C III · …
 *     Presets  Classic · Cinematic · Smooth · Minimal
 *     [Copy progression]  [Restore original]
 *
 * Every pick is one undoable edit (the editor's Undo and Redo), and every note lane
 * follows it (`lib/harmony.ts`). While playing it goes in at the next bar, like any
 * pattern edit; the Change line above says when it is in the music.
 */

import { useEffect, useState } from 'react';
import { Copy, RotateCcw } from 'lucide-react';
import {
  KEY_NAMES,
  LENGTHS,
  PRESETS,
  SCALE_IDS,
  SCALE_LABEL,
  chordName,
  describe,
  roman,
  sameHarmony,
  withLength,
  withPreset,
  type Harmony,
  type ScaleId,
} from '../../lib/harmony';
import type { Instrument } from '../../lib/instrument';
import { Segmented, cx } from '../controls';

export function ChordPanel({
  inst,
  bar,
  onPin,
  onMessage,
}: {
  inst: Instrument;
  /** The song bar on screen: its progression bar is the one picked first. */
  bar: number;
  onPin: () => void;
  onMessage: (m: string) => void;
}) {
  const ws = inst.patterns;
  const song = ws.songHarmony;
  const orig = ws.originalHarmony;
  const [picked, setPicked] = useState(() => (song ? bar % song.bars : 0));
  // Following the bar on screen keeps the picker on the chord you are hearing.
  useEffect(() => {
    if (song) setPicked(bar % song.bars);
    // Only when the bar on screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bar]);

  if (!song || !orig) {
    return (
      <div className="editor-panel chord-panel" role="group" aria-label="Chord progression">
        <p className="panel-lede">This track records no chord progression, so its chords can't be edited.</p>
      </div>
    );
  }

  const busy = Boolean(ws.preview) || Boolean(inst.mixing);
  const original = sameHarmony(song, orig);
  const at = Math.min(picked, song.bars - 1);

  function change(next: Harmony, label: string) {
    if (busy) return;
    onPin();
    ws.setSongHarmony(label, next);
    onMessage('');
  }

  const setChord = (degree: number) => {
    const chords = [...song!.chords];
    chords[at] = degree;
    change({ ...song!, chords }, `Bar ${at + 1} → ${chordName(song!.key, song!.scale, degree)}`);
  };

  // The clipboard can refuse, or never answer (no permission prompt in some shells):
  // either way the progression is shown, so it can still be read or selected.
  async function copy() {
    const text = describe(song!);
    const wrote = navigator.clipboard?.writeText(text).then(() => true, () => false) ?? Promise.resolve(false);
    const late = new Promise<boolean>((r) => setTimeout(() => r(false), 1500));
    onMessage((await Promise.race([wrote, late])) ? `Copied: ${text}` : `Progression: ${text}`);
  }

  return (
    <div className="editor-panel chord-panel" role="group" aria-label="Chord progression">
      <div className="chord-head">
        <h3 className="chord-title">Chord progression</h3>
        <Segmented<number>
          label="Length"
          hideLabel
          value={song.bars}
          onPick={(bars) => bars !== song.bars && change(withLength(song, bars), `${bars}-bar progression`)}
          options={LENGTHS.map((n) => ({ value: n, label: `${n} bars` }))}
        />
      </div>

      <div className="chord-keyrow">
        <label className="field chord-key">
          <span>Key</span>
          <select
            value={song.key}
            disabled={busy}
            onChange={(e) => change({ ...song, key: Number(e.target.value) }, `Key ${KEY_NAMES[Number(e.target.value)]} ${song.scale}`)}
          >
            {KEY_NAMES.map((name, k) => (
              <option key={name} value={k}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <Segmented<ScaleId>
          label="Scale"
          value={song.scale}
          onPick={(scale) => scale !== song.scale && change({ ...song, scale }, `Key ${KEY_NAMES[song.key]} ${scale}`)}
          options={SCALE_IDS.map((s) => ({ value: s, label: SCALE_LABEL[s] }))}
        />
      </div>

      <ol className={cx('chord-bars', song.bars === 8 && 'is-eight')} aria-label="Bars of the progression">
        {song.chords.map((degree, i) => {
          const playing = inst.playing && inst.songStep >= 0 && inst.bar % song.bars === i;
          return (
            <li key={i}>
              <button
                type="button"
                className={cx('chord-card tap', playing && 'is-playing')}
                aria-pressed={i === at}
                aria-label={`Bar ${i + 1}: ${chordName(song.key, song.scale, degree)}, ${roman(song.scale, degree)}${playing ? ', playing' : ''}`}
                onClick={() => setPicked(i)}
              >
                <span className="chord-card-bar">Bar {i + 1}</span>
                <span className="chord-card-name">{chordName(song.key, song.scale, degree)}</span>
                <span className="chord-card-roman">{roman(song.scale, degree)}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <p className="chord-choose" id="chord-choose">
        Choose a chord for bar {at + 1}
      </p>
      <div className="chord-choices" role="group" aria-labelledby="chord-choose">
        {[1, 2, 3, 4, 5, 6, 7].map((d) => (
          <button
            key={d}
            type="button"
            className="chord-choice tap"
            aria-pressed={song.chords[at] === d}
            disabled={busy}
            onClick={() => song.chords[at] !== d && setChord(d)}
          >
            <span className="chord-choice-name">{chordName(song.key, song.scale, d)}</span>
            <span className="chord-choice-roman">{roman(song.scale, d)}</span>
          </button>
        ))}
      </div>

      <div className="chord-presets">
        <span className="chord-label" id="chord-presets">
          Progression presets
        </span>
        <div className="panel-row" role="group" aria-labelledby="chord-presets">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className="segment tap"
              disabled={busy}
              aria-pressed={song.chords.every((c, i) => c === p[song.scale][i])}
              title={p[song.scale].slice(0, song.bars).map((d) => chordName(song.key, song.scale, d)).join(' ')}
              onClick={() => change(withPreset(song, p), `${p.name} progression`)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="panel-row chord-actions">
        <button type="button" className="segment tap chord-copy" onClick={() => void copy()}>
          <Copy className="size-3.5" aria-hidden /> Copy progression
        </button>
        <button
          type="button"
          className="segment tap"
          disabled={busy || original}
          onClick={() => change(orig, 'Restore original harmony')}
          title={describe(orig)}
        >
          <RotateCcw className="size-3.5" aria-hidden /> Restore original
        </button>
      </div>
      <p className="editor-hint">
        {original ? 'The track’s own chords. ' : `The track was written in ${describe(orig)}. `}
        Every note lane follows; while playing, a change goes in at the next bar. Undo and Redo above take it back.
      </p>
    </div>
  );
}
