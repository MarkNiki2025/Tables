import {
  cellContentSchema,
  columnWidthsSchema,
  loggedColumnWidthSchema,
  loggedOperationSchema,
  loggedStructureChangeSchema,
  restoredSheetSchema,
  sheetLookSchema,
  type CellContent,
  type ColumnWidths,
  type FormattedCell,
  type LoggedOperation,
  type OperationResult,
  type SavedStructureChange,
  type SheetLook,
} from '@gridly/shared/contracts';
import { MISSED_STRUCTURE_CHANGES_MAX, type SavedStep } from '@gridly/shared/document';
import { z } from 'zod';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';

export interface LockedSheet {
  id: string;
  version: number;
  rowCount: number;
  columnWidths: ColumnWidths;
}

export interface Replaced {
  previous: CellContent[];
  previousLook?: SheetLook | undefined;
}

export interface Outcome {
  result: OperationResult;
  accepted?: LoggedOperation;
}

export interface VersionRange {
  after: number;
  upTo: number;
}

export interface LoggedLines {
  version: number;
  change: Exclude<
    LoggedOperation['change'],
    { type: 'SET_CONTENT' | 'SET_COLUMN_WIDTH' | 'IMPORT' }
  >;
}

export type LoggedWidth = Extract<LoggedOperation['change'], { type: 'SET_COLUMN_WIDTH' }>;

export interface Author {
  id: string;
  name: string;
}

interface NewOperation extends LoggedOperation, Replaced {
  authorId: string;
  rowCount: number;
  columnWidths?: ColumnWidths | undefined;
}

const lockedSheetSchema = z.object({
  id: z.string(),
  version: z.int(),
  rowCount: z.int(),
  columnWidths: columnWidthsSchema,
});
const changeSchema = loggedOperationSchema.shape.change;
const linesSchema = z.union([loggedStructureChangeSchema, restoredSheetSchema]);
const replacedSchema = z.object({
  previous: z.array(cellContentSchema),
  previousLook: sheetLookSchema.nullable().transform((look) => look ?? undefined),
});
const REPLACED_FIELDS = { previous: true, previousLook: true } as const;

const ofType = (type: LoggedOperation['change']['type']) => ({ path: ['type'], equals: type });

export async function readOperations(
  client: Prisma.TransactionClient,
  sheetId: string,
  { after, upTo }: VersionRange,
): Promise<LoggedOperation[]> {
  const operations = await client.operation.findMany({
    where: { sheetId, version: { gt: after, lte: upTo } },
    select: { version: true, operationId: true, change: true },
    orderBy: { version: 'asc' },
  });
  return operations.map((operation) => ({
    ...operation,
    change: changeSchema.parse(operation.change),
  }));
}

export async function readSteps(
  client: Prisma.TransactionClient,
  sheetId: string,
  { after, upTo }: VersionRange,
): Promise<SavedStep[]> {
  const operations = await client.operation.findMany({
    where: { sheetId, version: { gt: after, lte: upTo } },
    select: { change: true, ...REPLACED_FIELDS },
    orderBy: { version: 'desc' },
  });
  return operations.map(({ change, ...replaced }) => ({
    change: changeSchema.parse(change),
    ...replacedSchema.parse(replaced),
  }));
}

export async function countMovedLines(
  client: Prisma.TransactionClient,
  sheetId: string,
  { after, upTo }: VersionRange,
): Promise<number> {
  return client.operation.count({
    where: {
      sheetId,
      version: { gt: after, lte: upTo },
      NOT: [
        { change: ofType('SET_CONTENT') },
        { change: ofType('SET_COLUMN_WIDTH') },
        { change: ofType('IMPORT') },
        { change: ofType('RESTORE') },
      ],
    },
  });
}

export async function readStructureChanges(
  client: Prisma.TransactionClient,
  sheetId: string,
  range: VersionRange,
  limit?: number,
): Promise<SavedStructureChange[]> {
  const logged = await readStructureLog(client, sheetId, range, limit);
  return logged.map(toSavedStructureChange);
}

export function toSavedStructureChange({ version, change }: LoggedLines): SavedStructureChange {
  if (change.type === 'RESTORE') return { version, change: { type: 'RESTORE' } };
  const { type, at, count } = change;
  return { version, change: { type, at, count } };
}

export async function readStructureLog(
  client: Prisma.TransactionClient,
  sheetId: string,
  { after, upTo }: VersionRange,
  limit?: number,
): Promise<LoggedLines[]> {
  if (after >= upTo) return [];
  const operations = await client.operation.findMany({
    where: {
      sheetId,
      version: { gt: after, lte: upTo },
      NOT: [
        { change: ofType('SET_CONTENT') },
        { change: ofType('SET_COLUMN_WIDTH') },
        { change: ofType('IMPORT') },
        {
          AND: [{ change: ofType('RESTORE') }, { change: { path: ['movesLines'], equals: false } }],
        },
      ],
    },
    select: { version: true, change: true },
    orderBy: { version: 'asc' },
    ...(limit === undefined ? {} : { take: limit }),
  });
  return operations.map(({ version, change }) => ({
    version,
    change: linesSchema.parse(change),
  }));
}

export async function readChangesToCarry(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  range: VersionRange,
): Promise<SavedStructureChange[]> {
  const limit = MISSED_STRUCTURE_CHANGES_MAX + 1;
  const changes = await readStructureChanges(transaction, sheetId, range, limit);
  if (changes.length === limit) throw new ApiException({ code: 'SHEET_OUTDATED' });
  return changes;
}

export async function findOwnOperation(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  operationId: string,
): Promise<LoggedOperation | null> {
  const operation = await transaction.operation.findUnique({
    where: { sheetId_operationId: { sheetId, operationId } },
    select: { version: true, authorId: true, change: true },
  });
  if (!operation) return null;
  if (operation.authorId !== userId) throw invalid('operationId');
  return { version: operation.version, operationId, change: changeSchema.parse(operation.change) };
}

export async function readOwnChange(
  client: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  version: number,
): Promise<LoggedOperation['change']> {
  const operation = await client.operation.findUnique({
    where: { sheetId_version: { sheetId, version } },
    select: { authorId: true, change: true },
  });
  if (operation?.authorId !== userId) throw invalid('version');
  return changeSchema.parse(operation.change);
}

export async function readReplaced(
  client: Prisma.TransactionClient,
  sheetId: string,
  version: number,
): Promise<Replaced> {
  const replaced = await client.operation.findUniqueOrThrow({
    where: { sheetId_version: { sheetId, version } },
    select: REPLACED_FIELDS,
  });
  return replacedSchema.parse(replaced);
}

export async function logOperation(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  operation: NewOperation,
): Promise<LoggedOperation> {
  const { version, operationId, change, rowCount, columnWidths, ...saved } = operation;
  await transaction.sheet.update({
    where: { id: sheetId },
    data: { version, rowCount, ...(columnWidths && { columnWidths }) },
  });
  const { authorId, previous, previousLook } = saved;
  await transaction.operation.create({
    data: {
      sheetId,
      version,
      operationId,
      authorId,
      change,
      previous,
      ...(previousLook && { previousLook }),
    },
  });
  return { version, operationId, change };
}

export function lookOf(
  formats: FormattedCell[],
  columnWidths?: ColumnWidths,
): SheetLook | undefined {
  if (formats.length === 0 && !columnWidths) return undefined;
  return { formats, ...(columnWidths && { columnWidths }) };
}

export async function lockSheet(
  transaction: Prisma.TransactionClient,
  sheetId: string,
): Promise<LockedSheet> {
  const [sheet] = await transaction.$queryRaw<unknown[]>`
    SELECT "id", "version", "rowCount", "columnWidths" FROM "Sheet"
    WHERE "id" = ${sheetId}::uuid FOR UPDATE`;
  if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
  return lockedSheetSchema.parse(sheet);
}

export async function readAuthors(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  versions: number[],
): Promise<(version: number) => Author> {
  const operations = await transaction.operation.findMany({
    where: { sheetId, version: { in: [...new Set(versions)] } },
    select: { version: true, author: { select: { id: true, name: true } } },
  });
  const authors = new Map(operations.map(({ version, author }) => [version, author]));
  return (version) => {
    const author = authors.get(version);
    if (!author) throw new Error(`No operation for version ${version}`);
    return author;
  };
}

export async function readOtherAuthors(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  { after, upTo }: VersionRange,
): Promise<Author[]> {
  return transaction.user.findMany({
    where: {
      id: { not: userId },
      operations: { some: { sheetId, version: { gt: after, lte: upTo } } },
    },
    select: { id: true, name: true },
  });
}

export async function readOtherWidthChanges(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  { after, upTo }: VersionRange,
): Promise<{ version: number; change: LoggedWidth }[]> {
  const operations = await transaction.operation.findMany({
    where: {
      sheetId,
      version: { gt: after, lte: upTo },
      authorId: { not: userId },
      change: ofType('SET_COLUMN_WIDTH'),
    },
    select: { version: true, change: true },
  });
  return operations.map(({ version, change }) => ({
    version,
    change: loggedColumnWidthSchema.parse(change),
  }));
}

export function invalid(path: string): ApiException {
  return new ApiException({
    code: 'VALIDATION_FAILED',
    params: { fields: [{ path, code: 'INVALID_VALUE' }] },
  });
}
