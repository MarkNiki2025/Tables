import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  operationResultSchema,
  sheetContentSchema,
  sheetSummarySchema,
  type RequestedChange,
} from '@gridly/shared/contracts';
import { COLUMN_COUNT, FILLED_CELLS_MAX } from '@gridly/shared/document';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { expectError } from '#test/auth.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

const FULL_ROWS = FILLED_CELLS_MAX / COLUMN_COUNT;

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let olena: SignedIn;
let sheetId: string;
let version: number;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  const registered = await send(`${url}/auth/register`, 'POST', { body: newAccount() });
  olena = await readSignedIn(registered);
  const { accessToken } = olena;
  const created = await send(`${url}/sheets`, 'POST', { accessToken, body: { name: 'Budget' } });
  sheetId = sheetSummarySchema.parse(await created.json()).id;
  version = 0;
  await fillWholeSheet();
});

afterEach(async () => {
  await app.close();
});

async function fillWholeSheet(): Promise<void> {
  await prisma.sheet.update({ where: { id: sheetId }, data: { rowCount: FULL_ROWS + 1_000 } });
  await prisma.$executeRaw`
    INSERT INTO "SheetRow" ("sheetId", "position", "cells")
    SELECT ${sheetId}::uuid, "row", (
      SELECT jsonb_object_agg("column"::text, '{"content": "1", "contentVersion": 0}'::jsonb)
      FROM generate_series(0, ${COLUMN_COUNT - 1}::int) AS "column")
    FROM generate_series(0, ${FULL_ROWS - 1}::int) AS "row"`;
}

function post(body: object): Promise<Response> {
  return send(`${url}/sheets/${sheetId}/operations`, 'POST', {
    accessToken: olena.accessToken,
    body: { operationId: randomUUID(), ...body },
  });
}

function setContent(change: Omit<RequestedChange, 'type'>): Promise<Response> {
  return post({
    baseVersion: version,
    addressedAt: version,
    change: { type: 'SET_CONTENT', ...change },
  });
}

async function expectSaved(response: Response): Promise<void> {
  expect(response.status).toBe(200);
  const result = operationResultSchema.parse(await response.json());
  expect(result).toEqual({ version: version + 1, rejected: [] });
  version = result.version;
}

async function readSheet() {
  const { accessToken } = olena;
  const response = await send(`${url}/sheets/${sheetId}`, 'GET', { accessToken });
  return sheetContentSchema.parse(await response.json());
}

const first = (content: string) => ({ row: 0, column: 0, content });
const below = (column: number, content = '2') => ({ row: FULL_ROWS, column, content });

describe('A sheet with the most filled cells', () => {
  it('refuses a whole edit that adds cells and takes edits that do not', async () => {
    await expectError(await setContent({ cells: [first('9'), below(0)] }), 422, 'SHEET_FULL');
    const sheet = await readSheet();
    expect(sheet.version).toBe(0);
    expect(sheet.cells[0]).toEqual(first('1'));

    await expectSaved(await setContent({ cells: [first('9')] }));
    await expectSaved(await setContent({ cells: [first(''), below(0)] }));
    await expectSaved(
      await setContent({
        cells: [below(1, '')],
        formats: [{ row: FULL_ROWS, column: 2, format: { bold: true } }],
      }),
    );
    await expectSaved(await setContent({ cells: [below(0, '')] }));
    await expectSaved(await setContent({ cells: [below(1)] }));
    await expectError(await setContent({ cells: [below(2)] }), 422, 'SHEET_FULL');
  });

  it('refuses an undo that brings back too many cells and still restores a version', async () => {
    await expectSaved(await setContent({ cells: [first('')] }));
    await expectSaved(
      await post({
        baseVersion: version,
        addressedAt: version,
        change: { type: 'DELETE_ROWS', at: 1, count: 1 },
      }),
    );
    const cells = Array.from({ length: COLUMN_COUNT }, (_, column) => below(column));
    await expectSaved(await setContent({ cells }));
    const before = await readSheet();

    await expectSaved(await setContent({ cells: [{ ...below(0), row: FULL_ROWS + 1 }] }));
    for (const undone of [1, 2]) {
      const undo = await post({ change: { type: 'UNDO', version: undone } });
      await expectError(undo, 422, 'SHEET_FULL');
    }

    await expectSaved(await post({ change: { type: 'RESTORE', version: 3 } }));
    expect(await readSheet()).toEqual({ ...before, version });
  });
});
