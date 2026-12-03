/**
 * One stem as a single row: name, a horizontal level slider with its meter beneath,
 * Solo and Cut. The phone app's portrait mixer (eight rows fit one screen without
 * scrolling); landscape and every other layout use the vertical MixerChannel.
 *
 * Same rules as the channel strip: the slider is the level you set, the meter is the
 * measured audio, and cutting dims the row but leaves the slider where it was.
 */

import { memo } from 'react';
import { stemRange } from '../lib/contract';
import { ICONS, isSilenced, type StemState } from '../lib/stems';
import type { StemId, StemMeta } from '../lib/types';
import { StemMeter, cx, useRangeGesture } from './controls';

const VOLUME = stemRange('volume');

export const StemRow = memo(function StemRow({
  meta,
  index,
  state,
  stateLabel,
  volume,
  muted,
  soloed,
  selected,
  onVolume,
  onCut,
  onSolo,
  onSelect,
}: {
  meta: StemMeta;
  index: number;
  state: StemState;
  stateLabel: string;
  volume: number;
  muted: boolean;
  soloed: boolean;
  selected: boolean;
  onVolume: (id: StemId, value: number) => void;
  onCut: (id: StemId) => void;
  onSolo: (id: StemId) => void;
  onSelect: (id: StemId) => void;
}) {
  const Icon = ICONS[meta.id];
  const silenced = isSilenced(state);
  const gesture = useRangeGesture(`stem.${meta.id}.volume`, volume);
  const percent = Math.round(volume * 100);
  return (
    <div className={cx('stem-row', silenced && 'is-cut', selected && 'is-selected')} data-state={state} role="group" aria-label={meta.name}>
      <button
        type="button"
        className="stem-row-name"
        aria-pressed={selected}
        aria-label={`Inspect ${meta.name} · ${stateLabel}`}
        onClick={() => onSelect(meta.id)}
      >
        <Icon className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
        <span>{meta.name}</span>
      </button>
      <div className="stem-row-level">
        <input
          type="range"
          className="stem-row-slider"
          min={VOLUME.min}
          max={VOLUME.max}
          step={VOLUME.step}
          value={volume}
          aria-label={`${meta.name} volume`}
          aria-valuetext={`${percent}%`}
          onChange={(event) => onVolume(meta.id, Number(event.target.value))}
          {...gesture}
        />
        <StemMeter index={index} />
      </div>
      <button
        type="button"
        className="badge stem-badge stem-row-solo tap"
        aria-pressed={soloed}
        aria-label={`Solo ${meta.name}`}
        onClick={() => onSolo(meta.id)}
      >
        S
      </button>
      <button
        type="button"
        className={cx('badge stem-badge stem-row-cut tap', muted && 'is-cut')}
        aria-pressed={muted}
        aria-label={`${muted ? 'Bring in' : 'Cut'} ${meta.name}`}
        onClick={() => onCut(meta.id)}
      >
        {muted ? 'In' : 'Cut'}
      </button>
    </div>
  );
});
