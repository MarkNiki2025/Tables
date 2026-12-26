import type { CellContent } from '../contracts/cell.js';
import type { CellFormat, FormattedCell } from '../contracts/format.js';
import type { RequestedChange } from '../contracts/operation.js';
import { EMPTY_CELL, type RowCells, type StoredCellContent } from './cells.js';

export type SheetRows = ReadonlyMap<number, RowCells>;

export interface RejectedCell extends CellContent {
  contentVersion: number;
}

export interface RejectedFormat extends FormattedCell {
  formatVersion: number;
}

export interface AppliedChange {
  changedRows: Map<number, RowCells>;
  accepted: CellContent[];
  previous: CellContent[];
  rejected: RejectedCell[];
  acceptedFormats: FormattedCell[];
  previousFormats: FormattedCell[];
  rejectedFormats: RejectedFormat[];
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
  const result = nothingApplied();
  const rowAt = (row: number) => result.changedRows.get(row) ?? rows.get(row) ?? {};
  const write = (row: number, column: number, cell: StoredCellContent) =>
    result.changedRows.set(row, { ...rowAt(row), [column]: cell });

  for (const { row, column, content, baseVersion: seenVersion = baseVersion } of change.cells) {
    const current = rowAt(row)[column] ?? EMPTY_CELL;
    const { content: currentContent, contentVersion } = current;
    if (contentVersion > seenVersion) {
      result.rejected.push({ row, column, content: currentContent, contentVersion });
      continue;
    }
    write(row, column, { ...current, content, contentVersion: version });
    result.accepted.push({ row, column, content });
    result.previous.push({ row, column, content: currentContent });
  }

  for (const { row, column, format, baseVersion: seenVersion = baseVersion } of change.formats ??
    []) {
    const current = rowAt(row)[column] ?? EMPTY_CELL;
    const { format: currentFormat = null, formatVersion = 0 } = current;
    if (formatVersion > seenVersion) {
      result.rejectedFormats.push({ row, column, format: currentFormat, formatVersion });
      continue;
    }
    write(row, column, withFormat(current, format, version));
    result.acceptedFormats.push({ row, column, format });
    result.previousFormats.push({ row, column, format: currentFormat });
  }

  const { rejected, rejectedFormats } = result;
  const isRefused = allOrNothing && rejected.length + rejectedFormats.length > 0;
  return isRefused ? { ...nothingApplied(), rejected, rejectedFormats } : result;
}

export function withFormat(
  { content, contentVersion }: StoredCellContent,
  format: CellFormat | null,
  formatVersion: number,
): StoredCellContent {
  return { content, contentVersion, ...(format && { format }), formatVersion };
}

function nothingApplied(): AppliedChange {
  return {
    changedRows: new Map(),
    accepted: [],
    previous: [],
    rejected: [],
    acceptedFormats: [],
    previousFormats: [],
    rejectedFormats: [],
  };
}
