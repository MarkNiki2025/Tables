import type { RequestedChange, SavedStructureChange } from '@gridly/shared/contracts';
import { carryCell, carryPosition, CONTENT_MAX_LENGTH } from '@gridly/shared/document';

export type RequestedCell = RequestedChange['cells'][number];

export type RequestedFormat = NonNullable<RequestedChange['formats']>[number];

export interface Carried<Cell> {
  sent: Cell;
  cell: Cell;
}

interface Lost<Cell, Reason> extends Carried<Cell> {
  reason: Reason;
  lostAt: number;
}

export type CarriedCell = Carried<RequestedCell>;
export type LostCell = Lost<RequestedCell, 'DELETED' | 'RESTORED' | 'TOO_LONG'>;
export type LostFormat = Lost<RequestedFormat, 'DELETED' | 'RESTORED'>;

export interface CarriedCells {
  kept: CarriedCell[];
  lost: LostCell[];
}

export interface CarriedFormats {
  kept: Carried<RequestedFormat>[];
  lost: LostFormat[];
}

export function asSent<Cell>(cells: Cell[]): Carried<Cell>[] {
  return cells.map((cell) => ({ sent: cell, cell }));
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

export function carryFormats(
  formats: Carried<RequestedFormat>[],
  later: SavedStructureChange[],
): CarriedFormats {
  const result: CarriedFormats = { kept: [], lost: [] };
  for (const { sent, cell } of formats) {
    const carried = carryPosition(cell, later);
    if ('cell' in carried) result.kept.push({ sent, cell: carried.cell });
    else result.lost.push({ sent, cell, reason: carried.reason, lostAt: carried.deletedAt });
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
