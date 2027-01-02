/**
 * Two parameters as a grid (Night 29): rows are one, columns the other, and a cell sets
 * both. One component for every pair (lib/matrix.ts says which and where).
 *
 * It shows the project's values and keeps none: a cell is lit only when both values are
 * exactly its own. Between cells it says Custom, and opening the grid moves nothing. A pick
 * goes out as one change (`onPick` gets both values), so it is one step to undo.
 *
 * An ARIA grid rather than radios: arrows, Home and End move the focus without changing
 * the sound; Enter or a tap picks. Space stays play/stop, as everywhere (app.tsx).
 */

import { useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { MoveDown, MoveRight } from 'lucide-react';
import { display } from '../lib/mappings';
import { placeOn, type Matrix, type MatrixAxis } from '../lib/matrix';

function AxisValue({ axis, value, children }: { axis: MatrixAxis; value: number; children: ReactNode }) {
  return (
    <span className="matrix-axis">
      <span className="matrix-axis-name">
        {axis.label}
        {children}
      </span>{' '}
      <span className="matrix-axis-value">{display(axis.mapping, value)}</span>
    </span>
  );
}

/** "amount 6.0 decibels"; a mapping that names itself ("ratio 2.0 to 1") isn't named twice. */
function spoken(axis: MatrixAxis, value: number): string {
  const name = axis.label.toLowerCase();
  const words = axis.mapping.speak(value);
  return words.startsWith(name) ? words : `${name} ${words}`;
}

/** Both exact values, on or off the grid, with which way each runs. Stands beside the
    Knobs and Matrix switch, and describes the grid (`id`). */
export function MatrixReadout<K extends string>({ id, matrix, values }: { id: string; matrix: Matrix<K>; values: Record<K, number> }) {
  const { rows, columns } = matrix;
  const custom = placeOn(rows, values[rows.id]) < 0 || placeOn(columns, values[columns.id]) < 0;
  return (
    <span id={id} className="matrix-readout">
      <AxisValue axis={rows} value={values[rows.id]}>
        <MoveDown aria-hidden="true" size={10} strokeWidth={2.5} />
      </AxisValue>
      <AxisValue axis={columns} value={values[columns.id]}>
        <MoveRight aria-hidden="true" size={10} strokeWidth={2.5} />
      </AxisValue>
      {custom ? <span className="sr-only">, custom: not one of the cells</span> : null}
    </span>
  );
}

export function ParameterMatrix<K extends string>({
  matrix,
  values,
  onPick,
  disabled = false,
  describedBy,
}: {
  matrix: Matrix<K>;
  /** The setting's current values, straight from the project. */
  values: Record<K, number>;
  /** Both values of the picked cell, to apply as one change. */
  onPick: (values: Partial<Record<K, number>>) => void;
  disabled?: boolean;
  /** The ids of its readout and, bypassed, the line that says so. */
  describedBy: string;
}) {
  const { rows, columns } = matrix;
  /** The cell the arrows are on, while the focus is in the grid. */
  const [cursor, setCursor] = useState<{ row: number; column: number } | null>(null);
  const row = placeOn(rows, values[rows.id]);
  const column = placeOn(columns, values[columns.id]);
  const custom = row < 0 || column < 0;
  // One tab stop: where the arrows are, else the lit cell, else the first in its row or column.
  const stop = cursor ?? { row: Math.max(0, row), column: Math.max(0, column) };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, r: number, c: number) => {
    const lastRow = rows.values.length - 1;
    const lastColumn = columns.values.length - 1;
    const far = event.ctrlKey || event.metaKey;
    let to: [number, number];
    switch (event.key) {
      case 'ArrowUp': to = [Math.max(0, r - 1), c]; break;
      case 'ArrowDown': to = [Math.min(lastRow, r + 1), c]; break;
      case 'ArrowLeft': to = [r, Math.max(0, c - 1)]; break;
      case 'ArrowRight': to = [r, Math.min(lastColumn, c + 1)]; break;
      case 'Home': to = [far ? 0 : r, 0]; break;
      case 'End': to = [far ? lastRow : r, lastColumn]; break;
      default: return;
    }
    event.preventDefault();
    const cells = event.currentTarget.closest('[role="grid"]')?.querySelectorAll<HTMLButtonElement>('[role="gridcell"]');
    cells?.[to[0] * columns.values.length + to[1]]?.focus();
  };

  return (
    <div
      role="grid"
      className="matrix"
      aria-label={`${rows.label} by ${columns.label.toLowerCase()}`}
      aria-describedby={describedBy}
      aria-disabled={disabled || undefined}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setCursor(null);
      }}
    >
      <div role="row" className="matrix-row">
        <span className="matrix-corner" aria-hidden="true">
          {custom ? 'Custom' : ''}
        </span>
        {columns.values.map((c, ci) => (
          <span key={c} role="columnheader" className="matrix-head" data-on={ci === column ? 'yes' : undefined}>
            {display(columns.mapping, c)}
          </span>
        ))}
      </div>
      {rows.values.map((r, ri) => (
        <div key={r} role="row" className="matrix-row">
          <span role="rowheader" className="matrix-head" data-on={ri === row ? 'yes' : undefined}>
            {display(rows.mapping, r)}
          </span>
          {columns.values.map((c, ci) => (
            <button
              key={c}
              type="button"
              role="gridcell"
              className="matrix-cell"
              aria-selected={ri === row && ci === column}
              aria-label={`${spoken(rows, r)}, ${spoken(columns, c)}`}
              data-line={ri === row || ci === column ? 'yes' : undefined}
              tabIndex={ri === stop.row && ci === stop.column ? 0 : -1}
              disabled={disabled}
              onFocus={() => setCursor({ row: ri, column: ci })}
              onKeyDown={(event) => onKeyDown(event, ri, ci)}
              onClick={() => {
                if (ri === row && ci === column) return;
                onPick({ [rows.id]: r, [columns.id]: c } as Partial<Record<K, number>>);
              }}
            >
              <span className="matrix-dot" aria-hidden="true" />
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
