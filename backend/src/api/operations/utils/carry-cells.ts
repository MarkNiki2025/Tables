import type { RequestedChange, SavedStructureChange } from '@gridly/shared/contracts';
import { carryCell, CONTENT_MAX_LENGTH } from '@gridly/shared/document';

export type RequestedCell = RequestedChange['cells'][number];

export interface CarriedCell {
  sent: RequestedCell;
  cell: RequestedCell;
}

export interface LostCell extends CarriedCell {
  reason: 'DELETED' | 'RESTORED' | 'TOO_LONG';
  lostAt: number;
}

export interface CarriedCells {
  kept: CarriedCell[];
  lost: LostCell[];
}

export function carryCells(cells: CarriedCell[], later: SavedStructureChange[]): CarriedCells {
  if (later.length === 0) return { kept: cells, lost: [] };

  const result: CarriedCells = { kept: [], lost: [] };
  for (const { sent, cell } of cells) {
    const carried = carryCell(cell, later);
    if ('deletedAt' in carried) {
      result.lost.push({ sent, cell, reason: carried.reason, lostAt: carried.deletedAt });
    } else if (isTooLong(carried.cell)) {
      const lostAt = versionThatMadeTooLong(cell, later);
      result.lost.push({ sent, cell: carried.cell, reason: 'TOO_LONG', lostAt });
    } else {
      result.kept.push({ sent, cell: carried.cell });
    }
  }
  return result;
}

function versionThatMadeTooLong(cell: RequestedCell, later: SavedStructureChange[]): number {
  let carried = cell;
  for (const change of later) {
    const next = carryCell(carried, [change]);
    if ('deletedAt' in next || isTooLong(next.cell)) return change.version;
    carried = next.cell;
  }
  throw new Error('The carried formula is not too long');
}

function isTooLong({ content }: RequestedCell): boolean {
  return content.length > CONTENT_MAX_LENGTH;
}
