import type { CellPosition, OperationResult } from '@gridly/shared/contracts';
import { cellKey, type AppliedChange, type SheetRows } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import type { Carried, CarriedCells, CarriedFormats } from './carry-cells.js';
import { readAuthors, type Author } from './operation-log.js';

type AuthorAt = (version: number) => Author;
type Rejection = OperationResult['rejected'][number];
type FormatRejection = NonNullable<OperationResult['rejectedFormats']>[number];
export type Rejections = Pick<OperationResult, 'rejected' | 'rejectedFormats'>;

export interface CarriedChange {
  contents: CarriedCells;
  formats: CarriedFormats;
}

export async function describeRejected(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: SheetRows,
  { contents, formats }: CarriedChange,
  { rejected, rejectedFormats }: Pick<AppliedChange, 'rejected' | 'rejectedFormats'>,
): Promise<Rejections> {
  const versions = [
    ...[...contents.lost, ...formats.lost].map(({ lostAt }) => lostAt),
    ...rejected.map(({ contentVersion }) => contentVersion),
    ...rejectedFormats.map(({ formatVersion }) => formatVersion),
  ];
  if (versions.length === 0) return { rejected: [] };

  const authorAt = await readAuthors(transaction, sheetId, versions);
  const refusedFormats = describeFormats(formats, rejectedFormats, authorAt);
  return {
    rejected: describeContents(rows, contents, rejected, authorAt),
    ...(refusedFormats.length > 0 && { rejectedFormats: refusedFormats }),
  };
}

export function rejectionCount({ rejected, rejectedFormats = [] }: Rejections): number {
  return rejected.length + rejectedFormats.length;
}

function describeContents(
  rows: SheetRows,
  { kept, lost }: CarriedCells,
  rejected: AppliedChange['rejected'],
  authorAt: AuthorAt,
): Rejection[] {
  const sentPosition = sentPositions(kept);
  return [
    ...lost.map(({ sent: { row, column }, cell, reason, lostAt }): Rejection => {
      const changedBy = authorAt(lostAt).name;
      if (reason !== 'TOO_LONG') return { row, column, content: '', changedBy, reason };
      const content = rows.get(cell.row)?.[cell.column]?.content ?? '';
      return { row, column, content, changedBy };
    }),
    ...rejected.map((conflict): Rejection => ({
      ...sentPosition(conflict),
      content: conflict.content,
      changedBy: authorAt(conflict.contentVersion).name,
    })),
  ];
}

function describeFormats(
  { kept, lost }: CarriedFormats,
  rejected: AppliedChange['rejectedFormats'],
  authorAt: AuthorAt,
): FormatRejection[] {
  const sentPosition = sentPositions(kept);
  return [
    ...lost.map(({ sent: { row, column }, reason, lostAt }): FormatRejection => ({
      row,
      column,
      format: null,
      changedBy: authorAt(lostAt).name,
      reason,
    })),
    ...rejected.map((conflict): FormatRejection => ({
      ...sentPosition(conflict),
      format: conflict.format,
      changedBy: authorAt(conflict.formatVersion).name,
    })),
  ];
}

function sentPositions(kept: Carried<CellPosition>[]): (position: CellPosition) => CellPosition {
  const sentAs = new Map(kept.map(({ sent, cell }) => [cellKey(cell), sent]));
  return (position) => {
    const { row, column } = sentAs.get(cellKey(position)) ?? position;
    return { row, column };
  };
}
