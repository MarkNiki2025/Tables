import { versionSummarySchema, type VersionEntry } from '@gridly/shared/contracts';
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
    cellCount: z.int().nullable(),
    first: z.unknown(),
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
        ("change"->>'undoes')::int AS "undoes",
        jsonb_array_length("change"->'cells') AS "cellCount",
        "change"->'cells'->0 AS "first"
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

function summaryOf({ type, at, count, restored, cellCount, first }: EntryRow): unknown {
  if (type === 'RESTORE') return { type, version: restored };
  if (type !== 'SET_CONTENT') return { type, at, count };
  const { row, column } = z.object({ row: z.int(), column: z.int() }).parse(first);
  return { type, cellCount, first: { row, column } };
}
