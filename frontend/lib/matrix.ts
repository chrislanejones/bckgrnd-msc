/**
 * The two parameter matrices (Night 29): four settings of one control against four of
 * another, as a grid of starting points beside the knobs. A matrix holds no values of its
 * own. It is a way to pick two that the contracts already define, so its grids are checked
 * here against each control's own mapping (range and step): a cell a knob couldn't stop on
 * would be a value the project's readers might refuse.
 */

import type { DynamicsValueKey } from './dynamics';
import { COMP_MAPPINGS, SIDECHAIN_MAPPINGS, type Mapping } from './mappings';
import type { SidechainValueKey } from './sidechain';

export type MatrixAxis<K extends string = string> = {
  id: K;
  label: string;
  mapping: Mapping;
  values: readonly number[];
};
export type Matrix<K extends string = string> = { rows: MatrixAxis<K>; columns: MatrixAxis<K> };

function axis<K extends string>(id: K, label: string, mapping: Mapping, values: readonly number[]): MatrixAxis<K> {
  for (const v of values) {
    if (v < mapping.min || v > mapping.max || (mapping.quantize && mapping.quantize(v) !== v)) {
      throw new Error(`matrix: ${id} can't be ${v}`);
    }
  }
  return { id, label, mapping, values };
}

/** Both grids get stronger towards the bottom right. */
export const SIDECHAIN_MATRIX: Matrix<SidechainValueKey> = {
  rows: axis('amountDb', 'Amount', SIDECHAIN_MAPPINGS.amountDb, [2, 4, 6, 12]),
  columns: axis('releaseMs', 'Release', SIDECHAIN_MAPPINGS.releaseMs, [60, 120, 180, 250]),
};
export const COMP_MATRIX: Matrix<DynamicsValueKey> = {
  rows: axis('thresholdDb', 'Threshold', COMP_MAPPINGS.thresholdDb, [-6, -12, -18, -24]),
  columns: axis('ratio', 'Ratio', COMP_MAPPINGS.ratio, [1.5, 2, 4, 8]),
};

/** Where a value stands on its axis, or -1. Exact, as a preset match is: near isn't on. */
export const placeOn = (a: MatrixAxis, value: number): number => a.values.indexOf(value);
