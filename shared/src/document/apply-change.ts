import type { CellContent } from '../contracts/cell.js';
import type { RequestedChange } from '../contracts/operation.js';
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

export interface ChangeConditions {
  baseVersion: number;
  version: number;
  allOrNothing?: boolean | undefined;
}

export function applyChange(
  rows: SheetRows,
  change: RequestedChange,
  { baseVersion, version, allOrNothing = false }: ChangeConditions,
): AppliedChange {
  const result: AppliedChange = {
    changedRows: new Map(),
    accepted: [],
    previous: [],
    rejected: [],
  };

  for (const { row, column, content, baseVersion: seenVersion = baseVersion } of change.cells) {
    const cells = result.changedRows.get(row) ?? rows.get(row) ?? {};
    const current = cells[column];

    if (current && current.contentVersion > seenVersion) {
      result.rejected.push({ row, column, ...current });
      continue;
    }

    result.changedRows.set(row, { ...cells, [column]: { content, contentVersion: version } });
    result.accepted.push({ row, column, content });
    result.previous.push({ row, column, content: current?.content ?? '' });
  }

  return allOrNothing && result.rejected.length > 0 ? withNothingSaved(result) : result;
}

function withNothingSaved({ rejected }: AppliedChange): AppliedChange {
  return { changedRows: new Map(), accepted: [], previous: [], rejected };
}
