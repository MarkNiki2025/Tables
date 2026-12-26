import {
  versionSummarySchema,
  type CellPosition,
  type VersionEntry,
} from '@gridly/shared/contracts';
import { z } from 'zod';
import type { Prisma } from '#generated/prisma/client.js';

const entryRowsSchema = z.array(
  z.strictObject({
    version: z.int(),
    author: z.string(),
    createdAt: z.date(),
    type: z.string(),
    at: z.int().nullable(),
    count: z.int().nullable(),
    restored: z.int().nullable(),
    undoes: z.int().nullable(),
    column: z.int().nullable(),
    fileName: z.string().nullable(),
    cellCount: z.int().nullable(),
    firstCell: z.unknown(),
    formatCount: z.int().nullable(),
    firstFormat: z.unknown(),
  }),
);

type EntryRow = z.infer<typeof entryRowsSchema>[number];

export async function readVersionEntries(
  client: Prisma.TransactionClient,
  sheetId: string,
  before: number | undefined,
  limit: number,
): Promise<VersionEntry[]> {
  const rows = entryRowsSchema.parse(
    await client.$queryRaw`
      SELECT "Operation"."version", "User"."name" AS "author", "Operation"."createdAt",
        "change"->>'type' AS "type", ("change"->>'at')::int AS "at",
        ("change"->>'count')::int AS "count", ("change"->>'version')::int AS "restored",
        ("change"->>'undoes')::int AS "undoes", ("change"->>'column')::int AS "column",
        "change"->>'fileName' AS "fileName",
        jsonb_array_length("change"->'cells') AS "cellCount",
        "change"->'cells'->0 AS "firstCell",
        jsonb_array_length("change"->'formats') AS "formatCount",
        "change"->'formats'->0 AS "firstFormat"
      FROM "Operation" JOIN "User" ON "User"."id" = "Operation"."authorId"
      WHERE "sheetId" = ${sheetId}::uuid
        AND (${before ?? null}::int IS NULL OR "version" < ${before ?? null}::int)
      ORDER BY "version" DESC
      LIMIT ${limit}::int`,
  );
  return rows.map((row) => ({
    version: row.version,
    author: row.author,
    createdAt: row.createdAt.toISOString(),
    summary: versionSummarySchema.parse(summaryOf(row)),
    ...(row.undoes === null ? {} : { undoes: row.undoes }),
  }));
}

function summaryOf(row: EntryRow): unknown {
  const { type, at, count, restored, column, fileName } = row;
  const { cellCount, firstCell, formatCount, firstFormat } = row;
  switch (type) {
    case 'RESTORE':
      return { type, version: restored };
    case 'IMPORT':
      return { type, fileName };
    case 'SET_COLUMN_WIDTH':
      return { type, column };
    case 'SET_CONTENT':
      return cellCount === 0
        ? { type: 'SET_FORMAT', cellCount: formatCount, first: positionOf(firstFormat) }
        : { type, cellCount, first: positionOf(firstCell) };
    default:
      return { type, at, count };
  }
}

function positionOf(cell: unknown): CellPosition {
  return z.object({ row: z.int(), column: z.int() }).parse(cell);
}
