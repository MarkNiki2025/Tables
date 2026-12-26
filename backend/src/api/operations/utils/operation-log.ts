import {
  loggedOperationSchema,
  structureChangeSchema,
  type CellContent,
  type LoggedOperation,
  type OperationResult,
  type SavedStructureChange,
} from '@gridly/shared/contracts';
import { MISSED_STRUCTURE_CHANGES_MAX } from '@gridly/shared/document';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';

export interface LockedSheet {
  id: string;
  version: number;
  rowCount: number;
}

export interface Outcome {
  result: OperationResult;
  accepted?: LoggedOperation;
}

export interface VersionRange {
  after: number;
  upTo: number;
}

export interface Author {
  id: string;
  name: string;
}

interface NewOperation extends LoggedOperation {
  authorId: string;
  rowCount: number;
  previous: CellContent[];
}

const changeSchema = loggedOperationSchema.shape.change;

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

export async function readStructureChanges(
  client: Prisma.TransactionClient,
  sheetId: string,
  { after, upTo }: VersionRange,
  limit?: number,
): Promise<SavedStructureChange[]> {
  if (after >= upTo) return [];
  const operations = await client.operation.findMany({
    where: {
      sheetId,
      version: { gt: after, lte: upTo },
      change: { path: ['type'], not: 'SET_CONTENT' },
    },
    select: { version: true, change: true },
    orderBy: { version: 'asc' },
    ...(limit === undefined ? {} : { take: limit }),
  });
  return operations.map(({ version, change }) => ({
    version,
    change: structureChangeSchema.parse(change),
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

export async function logOperation(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { version, operationId, change, rowCount, authorId, previous }: NewOperation,
): Promise<LoggedOperation> {
  await transaction.sheet.update({ where: { id: sheetId }, data: { version, rowCount } });
  await transaction.operation.create({
    data: { sheetId, version, operationId, authorId, change, previous },
  });
  return { version, operationId, change };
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

export function invalid(path: string): ApiException {
  return new ApiException({
    code: 'VALIDATION_FAILED',
    params: { fields: [{ path, code: 'INVALID_VALUE' }] },
  });
}
