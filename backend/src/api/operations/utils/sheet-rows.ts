import { cellFormatSchema, type FormattedCell } from '@gridly/shared/contracts';
import { rowCellsSchema, type RowCells, type SheetRows } from '@gridly/shared/document';
import { z } from 'zod';
import type { Prisma } from '#generated/prisma/client.js';

export interface SheetArea {
  firstRow: number;
  lastRow: number;
  firstColumn: number;
  lastColumn: number;
}

export interface LineShift {
  removedFirst: number;
  removedLast: number;
  movedFrom: number;
  offset: number;
}

const storedCellsSchema = z.array(
  z.strictObject({
    row: z.int(),
    column: z.int(),
    content: z.string(),
    contentVersion: z.int(),
    format: cellFormatSchema.nullable(),
    formatVersion: z.int().nullable(),
  }),
);

const storedRowsSchema = z.array(z.strictObject({ position: z.int(), cells: rowCellsSchema }));

export type StoredCell = z.infer<typeof storedCellsSchema>[number];
export type StoredRow = z.infer<typeof storedRowsSchema>[number];

export async function readRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  positions: number[],
): Promise<SheetRows> {
  const rows = await transaction.sheetRow.findMany({
    where: { sheetId, position: { in: [...new Set(positions)] } },
    select: { position: true, cells: true },
  });
  return new Map(rows.map((row) => [row.position, rowCellsSchema.parse(row.cells)]));
}

export async function readAllRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
): Promise<Map<number, RowCells>> {
  const rows = await transaction.sheetRow.findMany({
    where: { sheetId },
    select: { position: true, cells: true },
    orderBy: { position: 'asc' },
  });
  return new Map(rows.map((row) => [row.position, rowCellsSchema.parse(row.cells)]));
}

export async function writeRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: Map<number, RowCells>,
): Promise<void> {
  await transaction.sheetRow.deleteMany({
    where: { sheetId, position: { in: [...rows.keys()] } },
  });
  await transaction.sheetRow.createMany({
    data: [...rows].map(([position, cells]) => ({ sheetId, position, cells })),
  });
}

export async function writeManyRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: StoredRow[],
): Promise<void> {
  await transaction.$executeRaw`
    INSERT INTO "SheetRow" ("sheetId", "position", "cells")
    SELECT ${sheetId}::uuid, "position", "cells"
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS "written"("position" int, "cells" jsonb)
    ON CONFLICT ("sheetId", "position") DO UPDATE SET "cells" = EXCLUDED."cells"`;
}

export async function readCellsIn(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { firstRow, lastRow, firstColumn, lastColumn }: SheetArea,
): Promise<StoredCell[]> {
  return storedCellsSchema.parse(
    await transaction.$queryRaw`
      SELECT "position" AS "row", "key"::int AS "column", "value"->>'content' AS "content",
        ("value"->>'contentVersion')::int AS "contentVersion", "value"->'format' AS "format",
        ("value"->>'formatVersion')::int AS "formatVersion"
      FROM "SheetRow", jsonb_each("cells")
      WHERE "sheetId" = ${sheetId}::uuid
        AND "position" BETWEEN ${firstRow}::int AND ${lastRow}::int
        AND "key"::int BETWEEN ${firstColumn}::int AND ${lastColumn}::int
      ORDER BY "row", "column"`,
  );
}

export function formatsOf(cells: StoredCell[]): FormattedCell[] {
  return cells
    .filter(({ format }) => format !== null)
    .map(({ row, column, format }) => ({ row, column, format }));
}

export async function countFilledCells(
  transaction: Prisma.TransactionClient,
  sheetId: string,
): Promise<number> {
  const [counted] = await transaction.$queryRaw<{ count: number | null }[]>`
    SELECT sum(jsonb_array_length(
      jsonb_path_query_array("cells", '$.*.content ? (@ != "")')))::int AS "count"
    FROM "SheetRow"
    WHERE "sheetId" = ${sheetId}::uuid`;
  return counted?.count ?? 0;
}

export async function countContentsAndFormats(
  client: Prisma.TransactionClient,
  sheetId: string,
): Promise<number> {
  const [counted] = await client.$queryRaw<{ count: number }[]>`
    SELECT (count(*) FILTER (WHERE "value"->>'content' <> '') + count("value"->'format'))::int
      AS "count"
    FROM "SheetRow", jsonb_each("cells")
    WHERE "sheetId" = ${sheetId}::uuid`;
  return counted?.count ?? 0;
}

export async function readFormulaRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  afterPosition: number,
  limit: number,
): Promise<StoredRow[]> {
  return storedRowsSchema.parse(
    await transaction.$queryRaw`
      SELECT "position", "cells" FROM "SheetRow"
      WHERE "sheetId" = ${sheetId}::uuid AND "position" > ${afterPosition}::int
        AND jsonb_path_exists("cells", '$.*.content ? (@ starts with "=")')
      ORDER BY "position"
      LIMIT ${limit}::int`,
  );
}

export async function updateRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  rows: StoredRow[],
): Promise<void> {
  if (rows.length === 0) return;
  await transaction.$executeRaw`
    UPDATE "SheetRow" SET "cells" = "changed"."cells"
    FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS "changed"("position" int, "cells" jsonb)
    WHERE "SheetRow"."sheetId" = ${sheetId}::uuid
      AND "SheetRow"."position" = "changed"."position"`;
}

export async function shiftRows(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { removedFirst, removedLast, movedFrom, offset }: LineShift,
): Promise<void> {
  await transaction.sheetRow.deleteMany({
    where: { sheetId, position: { gte: removedFirst, lte: removedLast } },
  });
  await transaction.$executeRaw`
    UPDATE "SheetRow" SET "position" = -("position" + ${offset}::int) - 1
    WHERE "sheetId" = ${sheetId}::uuid AND "position" >= ${movedFrom}::int`;
  await transaction.$executeRaw`
    UPDATE "SheetRow" SET "position" = -"position" - 1
    WHERE "sheetId" = ${sheetId}::uuid AND "position" < 0`;
}

export async function shiftColumns(
  transaction: Prisma.TransactionClient,
  sheetId: string,
  { removedFirst, removedLast, movedFrom, offset }: LineShift,
): Promise<void> {
  await transaction.$executeRaw`
    UPDATE "SheetRow" SET "cells" = (
      SELECT COALESCE(
        jsonb_object_agg(
          CASE WHEN "key"::int >= ${movedFrom}::int
            THEN ("key"::int + ${offset}::int)::text ELSE "key" END,
          "value"),
        '{}')
      FROM jsonb_each("cells")
      WHERE "key"::int NOT BETWEEN ${removedFirst}::int AND ${removedLast}::int)
    WHERE "sheetId" = ${sheetId}::uuid AND EXISTS (
      SELECT 1 FROM jsonb_object_keys("cells") AS "key"
      WHERE "key"::int >= LEAST(${movedFrom}::int, ${removedFirst}::int))`;
  await transaction.$executeRaw`
    DELETE FROM "SheetRow" WHERE "sheetId" = ${sheetId}::uuid AND "cells" = '{}'::jsonb`;
}
