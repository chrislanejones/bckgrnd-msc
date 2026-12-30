/**
 * The control shells. Every control in the app is built from these, so labels,
 * readouts, sizes, states and focus look and behave the same everywhere
 * (docs/DESIGN_PHILOSOPHY.md, "Control shells").
 *
 * They are presentational: they take values and callbacks and know nothing about the
 * engine. The one exception is `StemMeter`, which subscribes to telemetry itself so a
 * 30 Hz stream is written straight to the DOM instead of re-rendering the tree.
 */

import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, PointerEvent as ReactPointerEvent } from 'react';
import { engine } from '../lib/engine';
import { editHistory } from '../lib/history';
import type { StemState } from '../lib/stems';

export function cx(...parts: Array<string | false | undefined | null>) {
  return parts.filter(Boolean).join(' ');
}

/** The uppercase name of a control. */
export function ControlLabel({
  children,
  htmlFor,
  id,
}: {
  children: ReactNode;
  htmlFor?: string;
  id?: string;
}) {
  return htmlFor ? (
    <label className="control-label" htmlFor={htmlFor} id={id}>
      {children}
    </label>
  ) : (
    <span className="control-label" id={id}>
      {children}
    </span>
  );
}

/** A control's current value, in tabular figures, with words where a number says nothing. */
export function ValueReadout({
  children,
  unit,
  htmlFor,
}: {
  children: ReactNode;
  unit?: string;
  htmlFor?: string;
}) {
  return (
    <output className="value-readout" htmlFor={htmlFor}>
      {children}
      {unit ? <span className="value-unit"> {unit}</span> : null}
    </output>
  );
}

/**
 * A titled panel: the unit of layout.
 *
 * `views` names the phone views (perform, mix, edit) that show it. Below the phone
 * breakpoint a panel outside the current view is not rendered visibly at all, so it
 * leaves the tab order too. On wider screens every panel shows.
 */
export function InstrumentPanel({
  title,
  actions,
  children,
  className,
  views,
  hideTitle = false,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  views?: Array<'perform' | 'mix' | 'edit'>;
  hideTitle?: boolean;
}) {
  const id = useId();
  return (
    <section
      className={cx('panel', className)}
      aria-labelledby={id}
      data-views={views?.join(' ')}
    >
      <header className={cx('panel-head', hideTitle && 'sr-only')}>
        <h2 id={id} className="panel-title">
          {title}
        </h2>
        {actions ? <div className="panel-actions">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * A raised pad. Three behaviors:
 *
 * - a plain press (`onPress`)
 * - latching (`latched` set): reads as on while latched
 * - momentary (`onHoldStart`/`onHoldEnd`): fires while held. Pointer capture keeps the
 *   hold when the finger slides off, and cancel and lost-capture release it too, so a
 *   held gesture always lets go.
 */
export function PerformancePad({
  label,
  hint,
  ariaLabel,
  latched,
  onPress,
  onHoldStart,
  onHoldEnd,
  keys,
  size = 'lg',
  icon,
}: {
  label: string;
  hint?: string;
  /** A small glyph before the label (decorative: the name is the label or ariaLabel). */
  icon?: ReactNode;
  ariaLabel?: string;
  latched?: boolean;
  onPress?: () => void;
  onHoldStart?: () => void;
  onHoldEnd?: () => void;
  keys?: string;
  size?: 'md' | 'lg';
}) {
  const held = useRef(false);
  /**
   * What started the hold. Focus leaving the pad ends a *keyboard* hold (the key-up
   * would go elsewhere), but not a pointer hold: pointer capture, cancel and lost
   * capture already end those, and on a touchscreen a second finger tapping another
   * control moves focus while the first is still down (hold Filter, tap Drop).
   */
  const heldBy = useRef<'pointer' | 'key' | null>(null);
  const momentary = Boolean(onHoldStart);
  const release = () => {
    if (!held.current) return;
    held.current = false;
    heldBy.current = null;
    onHoldEnd?.();
  };
  // The pointer and key paths above cover the pad itself. These cover the rest: the
  // window losing focus (alt-tab, a dialog), the tab being hidden, and the pad going
  // away while held. Without them a held gesture outlives the hand that held it.
  const releaseRef = useRef(release);
  releaseRef.current = release;
  useEffect(() => {
    if (!momentary) return;
    const onBlur = () => releaseRef.current();
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') releaseRef.current();
    };
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      releaseRef.current();
    };
  }, [momentary]);
  return (
    <button
      type="button"
      className={cx('pad tap', size === 'md' && 'pad-md')}
      aria-label={ariaLabel}
      aria-pressed={latched}
      aria-keyshortcuts={keys}
      data-own-space={momentary ? '' : undefined}
      onClick={momentary ? undefined : onPress}
      onPointerDown={
        momentary
          ? (event: ReactPointerEvent<HTMLButtonElement>) => {
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* pointer already released */
              }
              held.current = true;
              heldBy.current = 'pointer';
              onHoldStart?.();
            }
          : undefined
      }
      onPointerUp={momentary ? release : undefined}
      onPointerCancel={momentary ? release : undefined}
      onLostPointerCapture={momentary ? release : undefined}
      onKeyDown={
        momentary
          ? (event) => {
              if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
                event.preventDefault();
                if (held.current) return;
                held.current = true;
                heldBy.current = 'key';
                onHoldStart?.();
              }
            }
          : undefined
      }
      onKeyUp={
        momentary
          ? (event) => {
              if (event.key === ' ' || event.key === 'Enter') release();
            }
          : undefined
      }
      onBlur={momentary ? () => heldBy.current === 'key' && release() : undefined}
    >
      <span className="pad-label">
        {icon ? <span className="pad-icon" aria-hidden="true">{icon}</span> : null}
        {label}
      </span>
      {hint ? <span className="pad-hint">{hint}</span> : null}
    </button>
  );
}

/** A dot and words for one state from the stem state vocabulary. */
export function StatusIndicator({
  state,
  label,
  compact = false,
}: {
  state: StemState | 'ok' | 'warn' | 'error' | 'idle';
  label: string;
  compact?: boolean;
}) {
  return (
    <span className={cx('status', compact && 'status-compact')} data-state={state}>
      <span className="status-dot" aria-hidden="true" />
      <span className="status-text">{label}</span>
    </span>
  );
}

/**
 * A labelled fader with a value readout and a reset badge.
 *
 * The reset badge sits outside the label, so clicking it never also focuses the fader.
 * It stays in the row when the fader is already home — disabled and dimmed — so the
 * row doesn't jump as you move off the default and back.
 */
export function Fader({
  label,
  value,
  display,
  unit,
  min,
  max,
  step,
  atDefault,
  onChange,
  onReset,
  valueText,
  ends,
}: {
  label: string;
  value: number;
  display: ReactNode;
  unit?: string;
  min: number;
  max: number;
  step: number;
  atDefault?: boolean;
  onChange: (value: number) => void;
  onReset?: () => void;
  valueText?: string;
  ends?: [string, string, string];
}) {
  const id = useId();
  return (
    <div className="fader-block">
      <div className="fader-head">
        <ControlLabel htmlFor={id}>{label}</ControlLabel>
        <span className="fader-head-right">
          <ValueReadout htmlFor={id} unit={unit}>
            {display}
          </ValueReadout>
          {onReset ? (
            <button
              type="button"
              className="badge badge-reset"
              disabled={atDefault}
              aria-label={`Reset ${label.toLowerCase()}`}
              onClick={onReset}
            >
              Reset
            </button>
          ) : null}
        </span>
      </div>
      <input
        id={id}
        className="fader"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={valueText}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {ends ? (
        <span className="fader-ends" aria-hidden="true">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
          <span>{ends[2]}</span>
        </span>
      ) : null}
    </div>
  );
}

/** Arrow keys, Home and End inside a radio group: the next pill is focused and picked. */
export function radioKey(event: ReactKeyboardEvent<HTMLButtonElement>) {
  const step =
    event.key === 'ArrowRight' || event.key === 'ArrowDown'
      ? 1
      : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : event.key === 'Home'
          ? -Infinity
          : event.key === 'End'
            ? Infinity
            : 0;
  if (!step) return;
  const group = event.currentTarget.closest('[role="radiogroup"]');
  const radios = group ? [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)')] : [];
  const at = radios.indexOf(event.currentTarget);
  if (at < 0 || radios.length < 2) return;
  event.preventDefault();
  const next =
    step === -Infinity ? radios[0] : step === Infinity ? radios[radios.length - 1] : radios[(at + step + radios.length) % radios.length];
  next?.focus();
  next?.click();
}

/**
 * A row of mutually exclusive pills. Picking the lit one again is passed through to
 * `onPick` so a caller can make it mean "off" (Loop and Echo time do).
 *
 * `radio` makes it a real radio group (role radiogroup, aria-checked, one tab stop,
 * arrow keys move and pick) for pickers where one choice is always on and picking it
 * again means nothing: the scene strip's Switch on, Rise over, Fill at and phrase
 * length. The others stay toggle buttons, since some of them can be picked off.
 */
export function Segmented<T extends string | number>({
  label,
  shortLabel,
  options,
  value,
  onPick,
  hideLabel = false,
  perKnobColumn,
  title,
  radio = false,
  disabled = false,
  describedBy,
}: {
  label: string;
  /** A shorter word shown in place of the label; the full label stays the group's name. */
  shortLabel?: string;
  /**
   * `short` replaces the label on the phone tier; the full label stays the name.
   * `icon` replaces it everywhere: the label becomes the pill's name and its tooltip.
   */
  options: Array<{ value: T; label: string; short?: string; aria?: string; icon?: ReactNode }>;
  value: T;
  onPick: (value: T) => void;
  hideLabel?: boolean;
  /**
   * Lay the pills on the knob rack's three columns, this many to a column, so a row of
   * pills above or below knobs lines up with them (Echo's Time over Feedback/Return).
   */
  perKnobColumn?: number;
  /** A tooltip for this control alone, not the row it sits in. */
  title?: string;
  /** A radio group rather than toggle buttons (see above). */
  radio?: boolean;
  disabled?: boolean;
  /** The id of a note about the group, such as why it is disabled. */
  describedBy?: string;
}) {
  const id = useId();
  // With nothing checked, the first radio takes the group's one tab stop.
  const tabStop = options.some((o) => o.value === value) ? value : options[0]?.value;
  const pill = (o: { value: T; label: string; short?: string; aria?: string; icon?: ReactNode }) => (
    <button
      key={String(o.value)}
      type="button"
      className={cx('segment tap', o.icon ? 'segment-icon' : undefined)}
      {...(radio
        ? { role: 'radio', 'aria-checked': value === o.value, tabIndex: o.value === tabStop ? 0 : -1, onKeyDown: radioKey }
        : { 'aria-pressed': value === o.value })}
      aria-label={o.aria ?? (o.short ? o.label : undefined)}
      title={o.icon ? o.label : undefined}
      disabled={disabled}
      onClick={() => onPick(o.value)}
    >
      {o.icon ? (
        <>
          {o.icon}
          <span className="sr-only">{o.label}</span>
        </>
      ) : o.short ? (
        <>
          <span className="seg-full">{o.label}</span>
          <span className="seg-short">{o.short}</span>
        </>
      ) : (
        o.label
      )}
    </button>
  );
  const cells: Array<typeof options> = [];
  if (perKnobColumn) {
    for (let i = 0; i < options.length; i += perKnobColumn) cells.push(options.slice(i, i + perKnobColumn));
  }
  return (
    <div className="segmented-block" title={title}>
      <span id={id} className={cx('control-label', hideLabel && 'sr-only')}>
        {shortLabel ? (
          <>
            <span aria-hidden="true">{shortLabel}</span>
            <span className="sr-only">{label}</span>
          </>
        ) : (
          label
        )}
      </span>
      {perKnobColumn ? (
        <div className="segmented segmented-knob-columns" role="group" aria-labelledby={id}>
          {cells.map((cell, i) => (
            <div
              key={i}
              className="segmented-cell"
              style={{ gridTemplateColumns: `repeat(${perKnobColumn}, minmax(0, 1fr))` }}
            >
              {cell.map(pill)}
            </div>
          ))}
        </div>
      ) : (
        <div
          className="segmented"
          role={radio ? 'radiogroup' : 'group'}
          aria-labelledby={id}
          aria-describedby={describedBy}
          style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
        >
          {options.map(pill)}
        </div>
      )}
    </div>
  );
}

/**
 * Gesture boundaries for a native range input, so a fader drag or a held arrow key is
 * recorded as one edit rather than one per value.
 */
export function useRangeGesture(historyId: string, value: number) {
  const from = useRef<number | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const start = () => {
    if (from.current === null) from.current = valueRef.current;
  };
  const end = () => {
    if (from.current === null) return;
    const f = from.current;
    from.current = null;
    // The value lands after the last change event, so read it after this frame.
    requestAnimationFrame(() => editHistory.record(historyId, f, valueRef.current));
  };
  return {
    onPointerDown: start,
    onPointerUp: end,
    onPointerCancel: end,
    onKeyDown: start,
    onKeyUp: end,
    onBlur: end,
  };
}

/** One stem's level meter, written from telemetry without a React render. */
export function StemMeter({ index }: { index: number }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(
    () =>
      engine.subscribe((t) => {
        const el = bar.current;
        if (el) el.style.transform = `scaleX(${Math.max(0.035, t.levels[index] ?? 0)})`;
      }),
    [index],
  );
  return (
    <div className="meter" aria-hidden="true">
      <span ref={bar} />
    </div>
  );
}
