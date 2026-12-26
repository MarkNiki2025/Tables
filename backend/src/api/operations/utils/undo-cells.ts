import { isDeepStrictEqual } from 'node:util';
import type { SheetChange } from '@gridly/shared/contracts';
import { applyChange, carryCell, cellKey, EMPTY_CELL } from '@gridly/shared/document';
import type { Prisma } from '#generated/prisma/client.js';
import {
  asSent,
  carryCells,
  carryFormats,
  type Carried,
  type CarriedCell,
  type RequestedFormat,
} from './carry-cells.js';
import { acceptedCount, logCells, rowsOf } from './cell-operation.js';
import { describeRejected, rejectionCount } from './describe-rejected.js';
import { readAuthors, toSavedStructureChange, type Outcome } from './operation-log.js';
import { readRows } from './sheet-rows.js';
import type { Undo } from './undo-operation.js';

export async function undoCells(
  transaction: Prisma.TransactionClient,
  { sheet, userId, operationId, undoes, previous, previousLook, later }: Undo,
  { cells, formats = [] }: SheetChange,
  allOrNothing: boolean,
): Promise<Outcome> {
  const changes = later.map(toSavedStructureChange);
  const contents = carryCells(asSent(previous), changes);
  const looks = carryFormats(asSent(previousLook?.formats ?? []), changes);
  const rows = await readRows(transaction, sheet.id, rowsOf({ contents, formats: looks }));
  const currentAt = ({ cell }: CarriedCell | Carried<RequestedFormat>) =>
    rows.get(cell.row)?.[cell.column] ?? EMPTY_CELL;

  const versions = [
    ...contents.kept.map((cell) => currentAt(cell).contentVersion),
    ...looks.kept.map((cell) => currentAt(cell).formatVersion ?? 0),
  ].filter((version) => version > 0);
  const authorAt = await readAuthors(transaction, sheet.id, versions);
  const isOwnVersion = (version: number) => version === 0 || authorAt(version).id === userId;

  const writtenContents = new Map(cells.map((cell) => [cellKey(cell), cell]));
  const isOwnContent = (cell: CarriedCell) => {
    const { content, contentVersion } = currentAt(cell);
    const written = carryCell(writtenContents.get(cellKey(cell.sent))!, changes);
    return 'cell' in written && written.cell.content === content && isOwnVersion(contentVersion);
  };
  const writtenFormats = new Map(formats.map((cell) => [cellKey(cell), cell.format]));
  const isOwnFormat = (cell: Carried<RequestedFormat>) => {
    const { format = null, formatVersion = 0 } = currentAt(cell);
    const written = writtenFormats.get(cellKey(cell.sent));
    return isDeepStrictEqual(written, format) && isOwnVersion(formatVersion);
  };

  const ownContents = new Set(contents.kept.filter(isOwnContent));
  const ownFormats = new Set(looks.kept.filter(isOwnFormat));
  const version = sheet.version + 1;
  const applied = applyChange(
    rows,
    {
      type: 'SET_CONTENT',
      cells: [...ownContents].map(({ cell }) => cell),
      formats: [...ownFormats].map(({ cell }) => cell),
    },
    { baseVersion: sheet.version, version },
  );
  const rejections = await describeRejected(
    transaction,
    sheet.id,
    rows,
    { contents: { kept: [], lost: contents.lost }, formats: { kept: [], lost: looks.lost } },
    {
      rejected: contents.kept
        .filter((cell) => !ownContents.has(cell))
        .map((skipped) => {
          const { row, column } = skipped.cell;
          const { content, contentVersion } = currentAt(skipped);
          return { row, column, content, contentVersion: contentVersion || undoes };
        }),
      rejectedFormats: looks.kept
        .filter((cell) => !ownFormats.has(cell))
        .map((skipped) => {
          const { row, column } = skipped.cell;
          const { format = null, formatVersion = undoes } = currentAt(skipped);
          return { row, column, format, formatVersion };
        }),
    },
  );
  if (acceptedCount(applied) === 0 || (allOrNothing && rejectionCount(rejections) > 0)) {
    return { result: { version: sheet.version, ...rejections } };
  }
  const accepted = await logCells(transaction, sheet, { operationId, userId, undoes }, applied);
  return { result: { version, ...rejections }, accepted };
}
