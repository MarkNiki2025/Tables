import type { CellContent, SheetChange } from '../contracts/operation.js';
import type { RowCells } from './cells.js';

export type SheetRows = ReadonlyMap<number, RowCells>;

export interface RejectedCell extends CellContent {
  contentVersion: number;
}

export interface AppliedChange {
  changedRows: Map<number, RowCells>;
  accepted: CellContent[];
  previous: CellContent[];
  rejected: RejectedCell[];
}

export function applyChange(
  rows: SheetRows,
  change: SheetChange,
  { baseVersion, version }: { baseVersion: number; version: number },
): AppliedChange {
  const result: AppliedChange = {
    changedRows: new Map(),
    accepted: [],
    previous: [],
    rejected: [],
  };

  for (const { row, column, content } of change.cells) {
    const cells = result.changedRows.get(row) ?? rows.get(row) ?? {};
    const current = cells[column];

    if (current && current.contentVersion > baseVersion) {
      result.rejected.push({ row, column, ...current });
      continue;
    }

    result.changedRows.set(row, { ...cells, [column]: { content, contentVersion: version } });
    result.accepted.push({ row, column, content });
    result.previous.push({ row, column, content: current?.content ?? '' });
  }

  return result;
}
