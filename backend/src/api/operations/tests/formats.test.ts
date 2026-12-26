import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  operationResultSchema,
  sheetContentSchema,
  sheetSummarySchema,
  versionContentSchema,
  versionsPageSchema,
  type CellFormat,
  type OperationResult,
  type SheetContent,
  type SheetRole,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

const BOLD: CellFormat = { bold: true };
const RED: CellFormat = { fill: 'RED' };
const A1 = { row: 0, column: 0 };
const B1 = { row: 0, column: 1 };
const C1 = { row: 0, column: 2 };
const DELETE_B = { type: 'DELETE_COLUMNS', at: 1, count: 1 };

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let olena: SignedIn;
let taras: SignedIn;
let sheetId: string;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  olena = await register('Olena');
  const response = await send(`${url}/sheets`, 'POST', {
    accessToken: olena.accessToken,
    body: { name: 'Budget' },
  });
  sheetId = sheetSummarySchema.parse(await response.json()).id;
  taras = await join('EDITOR', 'Taras');
});

afterEach(async () => {
  await app.close();
});

async function register(name: string): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount({ name }) }));
}

async function join(role: SheetRole, name: string): Promise<SignedIn> {
  const member = await register(name);
  await prisma.sheetMember.create({ data: { sheetId, userId: member.user.id, role } });
  return member;
}

function post({ accessToken }: SignedIn, body: object): Promise<Response> {
  return send(`${url}/sheets/${sheetId}/operations`, 'POST', {
    accessToken,
    body: { operationId: randomUUID(), ...body },
  });
}

async function request(user: SignedIn, body: object): Promise<OperationResult> {
  const response = await post(user, body);
  expect(response.status).toBe(200);
  return operationResultSchema.parse(await response.json());
}

const change = (user: SignedIn, version: number, body: object) =>
  request(user, { baseVersion: version, addressedAt: version, change: body });

const setFormats = (user: SignedIn, version: number, formats: object[], cells: object[] = []) =>
  change(user, version, { type: 'SET_CONTENT', cells, formats });

const setWidth = (user: SignedIn, addressedAt: number, column: number, width: number | null) =>
  request(user, { addressedAt, change: { type: 'SET_COLUMN_WIDTH', column, width } });

const undo = (user: SignedIn, version: number) =>
  request(user, { change: { type: 'UNDO', version } });

async function get(path = ''): Promise<unknown> {
  const { accessToken } = olena;
  return (await send(`${url}/sheets/${sheetId}${path}`, 'GET', { accessToken })).json();
}

async function look(): Promise<Pick<SheetContent, 'cells' | 'formats' | 'columnWidths'>> {
  const { cells, formats, columnWidths } = sheetContentSchema.parse(await get());
  return { cells, formats, columnWidths };
}

describe('formats and column widths', () => {
  it.each<[SheetRole | null, number]>([
    ['OWNER', 200],
    ['EDITOR', 200],
    ['VIEWER', 403],
    [null, 404],
  ])('answers a change by %s with %i', async (role, status) => {
    const user = role === null ? await register('Ivan') : await join(role, 'Ivan');
    const format = { type: 'SET_CONTENT', cells: [], formats: [{ ...A1, format: BOLD }] };
    const width = { type: 'SET_COLUMN_WIDTH', column: 0, width: 200 };

    const formatted = await post(user, { baseVersion: 0, addressedAt: 0, change: format });
    const resized = await post(user, { addressedAt: 0, change: width });

    expect([formatted.status, resized.status]).toEqual([status, status]);
    expect(await look()).toEqual({
      cells: [],
      formats: status === 200 ? [{ ...A1, format: BOLD }] : [],
      columnWidths: status === 200 ? { 0: 200 } : {},
    });
  });

  it('accepts a format and rejects the content of the same cell, and the other way round', async () => {
    await change(olena, 0, { type: 'SET_CONTENT', cells: [{ ...A1, content: 'Olena' }] });
    await setFormats(olena, 1, [{ ...B1, format: BOLD }]);

    const result = await setFormats(
      taras,
      0,
      [
        { ...A1, format: RED },
        { ...B1, format: RED },
      ],
      [
        { ...A1, content: 'Taras' },
        { ...B1, content: 'Taras' },
      ],
    );

    expect(result).toEqual({
      version: 3,
      rejected: [{ ...A1, content: 'Olena', changedBy: 'Olena' }],
      rejectedFormats: [{ ...B1, format: BOLD, changedBy: 'Olena' }],
    });
    expect(await look()).toMatchObject({
      cells: [
        { ...A1, content: 'Olena' },
        { ...B1, content: 'Taras' },
      ],
      formats: [
        { ...A1, format: RED },
        { ...B1, format: BOLD },
      ],
    });
  });

  it('returns formats and the width with a deleted column', async () => {
    await setFormats(olena, 0, [{ ...B1, format: BOLD }], [{ ...B1, content: 'Rent' }]);
    await setWidth(olena, 1, 1, 200);
    await setWidth(olena, 2, 2, 300);
    const before = await look();

    await change(olena, 3, DELETE_B);
    expect(await look()).toEqual({ cells: [], formats: [], columnWidths: { 1: 300 } });
    await setFormats(taras, 4, [{ ...A1, format: RED }]);
    await undo(olena, 4);

    const formats = [{ ...A1, format: RED }, ...before.formats];
    expect(await look()).toEqual({ ...before, formats });
    const old = versionContentSchema.parse(await get('/versions/3'));
    expect(old.sheet).toMatchObject(before);
  });

  it('restores contents, formats and widths together, and undoes that', async () => {
    await setFormats(olena, 0, [{ ...A1, format: BOLD }], [{ ...A1, content: 'Rent' }]);
    await setWidth(olena, 1, 0, 200);
    const old = await look();
    await setFormats(taras, 2, [
      { ...A1, format: null },
      { ...C1, format: RED },
    ]);
    await setWidth(taras, 3, 0, null);
    const latest = await look();

    await request(olena, { change: { type: 'RESTORE', version: 2 } });
    expect(await look()).toEqual(old);
    await undo(olena, 5);
    expect(await look()).toEqual(latest);
  });

  it('carries edits and widths by column changes only, not by other width changes', async () => {
    await change(olena, 0, { type: 'INSERT_COLUMNS', at: 0, count: 1 });
    for (let column = 10; column < 16; column += 1) await setWidth(olena, 1, column, 50);
    await change(olena, 7, { type: 'DELETE_ROWS', at: 0, count: 1 });

    await setWidth(taras, 0, 1, 200);
    const result = await setFormats(taras, 0, [{ row: 1, column: 1, format: BOLD }]);

    expect(result.rejected).toEqual([]);
    const { formats, columnWidths } = await look();
    expect(formats).toEqual([{ ...C1, format: BOLD }]);
    expect(columnWidths[2]).toBe(200);

    await change(olena, 10, DELETE_B);
    expect(await setWidth(taras, 10, 1, 400)).toEqual({ version: 11, rejected: [] });
  });

  it('undoes only what nobody else has changed since', async () => {
    await setFormats(olena, 0, [
      { ...A1, format: BOLD },
      { ...B1, format: BOLD },
    ]);
    await setFormats(taras, 1, [{ ...B1, format: RED }]);
    await setWidth(olena, 2, 0, 200);
    await setWidth(olena, 3, 1, 200);
    await setWidth(taras, 4, 1, 300);

    const undone = await undo(olena, 1);
    expect(undone.rejectedFormats).toEqual([{ ...B1, format: RED, changedBy: 'Taras' }]);
    await undo(olena, 3);
    expect(await undo(olena, 4)).toEqual({ version: 7, rejected: [] });
    expect(await look()).toMatchObject({
      formats: [{ ...B1, format: RED }],
      columnWidths: { 1: 300 },
    });

    await undo(olena, 6);
    await undo(olena, 7);
    expect(await look()).toMatchObject({
      formats: [
        { ...A1, format: BOLD },
        { ...B1, format: RED },
      ],
      columnWidths: { 0: 200, 1: 300 },
    });
  });

  it('names formats and widths in the version list and highlights formatted cells', async () => {
    await setFormats(olena, 0, [{ ...B1, format: BOLD }]);
    await setWidth(olena, 1, 3, 200);

    const { versions } = versionsPageSchema.parse(await get('/versions'));
    expect(versions.map(({ summary }) => summary)).toEqual([
      { type: 'SET_COLUMN_WIDTH', column: 3 },
      { type: 'SET_FORMAT', cellCount: 1, first: B1 },
    ]);
    const { changedCells } = versionContentSchema.parse(await get('/versions/1'));
    expect(changedCells).toEqual([B1]);
  });
});
