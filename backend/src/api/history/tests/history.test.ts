import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  operationResultSchema,
  sheetContentSchema,
  sheetSummarySchema,
  versionContentSchema,
  versionsPageSchema,
  type CellContent,
  type OperationResult,
  type SheetRole,
  type StructureChange,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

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

const cell = (name: string, content: string): CellContent => ({
  column: name.charCodeAt(0) - 'A'.charCodeAt(0),
  row: Number(name.slice(1)) - 1,
  content,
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

function get({ accessToken }: SignedIn, path: string): Promise<Response> {
  return send(`${url}/sheets/${sheetId}${path}`, 'GET', { accessToken });
}

async function request(user: SignedIn, body: object): Promise<OperationResult> {
  const response = await post(user, body);
  expect(response.status).toBe(200);
  return operationResultSchema.parse(await response.json());
}

function edit(user: SignedIn, baseVersion: number, cells: CellContent[]) {
  const change = { type: 'SET_CONTENT', cells };
  return request(user, { baseVersion, addressedAt: baseVersion, change });
}

function restructure(user: SignedIn, baseVersion: number, change: StructureChange) {
  return request(user, { baseVersion, addressedAt: baseVersion, change });
}

function undo(user: SignedIn, version: number, options: object = {}) {
  return request(user, { ...options, change: { type: 'UNDO', version } });
}

function restore(user: SignedIn, version: number) {
  return request(user, { change: { type: 'RESTORE', version } });
}

function named(cells: CellContent[]): Record<string, string> {
  return Object.fromEntries(
    cells.map(({ row, column, content }) => [
      `${String.fromCharCode('A'.charCodeAt(0) + column)}${row + 1}`,
      content,
    ]),
  );
}

async function contents(): Promise<Record<string, string>> {
  return named(sheetContentSchema.parse(await (await get(olena, '')).json()).cells);
}

async function contentsAt(version: number): Promise<Record<string, string>> {
  const response = await get(olena, `/versions/${version}`);
  expect(response.status).toBe(200);
  return named(versionContentSchema.parse(await response.json()).sheet.cells);
}

describe('permissions', () => {
  it.each([
    ['OWNER', 200, 200],
    ['EDITOR', 200, 200],
    ['VIEWER', 200, 403],
    [null, 404, 404],
  ] as const)('%s reads the history with %i and changes the sheet with %i', async (...expected) => {
    const [role, reading, writing] = expected;
    const user =
      role === 'OWNER' ? olena : role ? await join(role, 'Petro') : await register('Petro');
    await edit(olena, 0, [cell('A1', '1')]);
    await edit(olena, 1, [cell('A1', '2')]);
    if (writing === 200) await edit(user, 2, [cell('B1', '3')]);
    const last = writing === 200 ? 3 : 2;

    expect((await get(user, '/versions')).status).toBe(reading);
    expect((await get(user, '/versions/1')).status).toBe(reading);
    expect((await post(user, { change: { type: 'UNDO', version: last } })).status).toBe(writing);
    expect((await post(user, { change: { type: 'RESTORE', version: 1 } })).status).toBe(writing);
  });

  it("refuses to undo someone else's operation", async () => {
    await edit(olena, 0, [cell('A1', '1')]);
    const response = await post(taras, { change: { type: 'UNDO', version: 1 } });
    expect(response.status).toBe(400);
    expect(await contents()).toEqual({ A1: '1' });
  });
});

describe('undo', () => {
  it('skips a cell that another user has changed since', async () => {
    await edit(olena, 0, [cell('A1', 'old'), cell('B1', 'old')]);
    await edit(olena, 1, [cell('A1', 'new'), cell('B1', 'new')]);
    await edit(taras, 2, [cell('B1', 'his')]);
    const skipped = { ...cell('B1', 'his'), changedBy: 'Taras' };

    expect(await undo(olena, 2, { allOrNothing: true })).toEqual({
      version: 3,
      rejected: [skipped],
    });
    expect(await undo(olena, 2)).toEqual({ version: 4, rejected: [skipped] });
    expect(await contents()).toEqual({ A1: 'old', B1: 'his' });
  });

  it('returns deleted rows after another structure change', async () => {
    await edit(olena, 0, [cell('A1', '=SUM(B3:B5)+B4'), cell('B4', '4'), cell('C4', '=B4')]);
    await restructure(olena, 1, { type: 'DELETE_ROWS', at: 3, count: 1 });
    await restructure(taras, 2, { type: 'INSERT_ROWS', at: 0, count: 2 });

    expect(await undo(olena, 2)).toEqual({ version: 4, rejected: [] });
    const returned = { A3: '=SUM(B5:B7)+B6', B6: '4', C6: '=B6' };
    expect(await contents()).toEqual(returned);

    await undo(olena, 4);
    expect(await contents()).toEqual({ A3: '=SUM(B5:B6)+#REF!' });
    await undo(olena, 5);
    expect(await contents()).toEqual(returned);
    expect(await contentsAt(1)).toEqual({ A1: '=SUM(B3:B5)+B4', B4: '4', C4: '=B4' });
    expect(await contentsAt(4)).toEqual(returned);
  });

  it('goes back step by step through an edit, a deleted row and a restore', async () => {
    await edit(olena, 0, [cell('A2', 'old')]);
    await edit(olena, 1, [cell('A2', 'new')]);
    await restructure(olena, 2, { type: 'DELETE_ROWS', at: 1, count: 1 });
    await restore(olena, 2);

    for (const version of [4, 3, 2]) expect((await undo(olena, version)).rejected).toEqual([]);
    expect(await contents()).toEqual({ A2: 'old' });

    await restore(olena, 2);
    expect((await undo(olena, 2)).rejected).toEqual([]);
    expect(await contents()).toEqual({ A2: 'old' });
  });

  it('is applied once when it is sent twice', async () => {
    await edit(olena, 0, [cell('A2', 'x')]);
    await restructure(olena, 1, { type: 'DELETE_ROWS', at: 1, count: 1 });
    const operationId = randomUUID();

    const first = await undo(olena, 2, { operationId });
    expect(await undo(olena, 2, { operationId })).toEqual(first);
    expect(await undo(olena, 2)).toEqual(first);
    expect(await contents()).toEqual({ A2: 'x' });
  });
});

describe('restore', () => {
  it('refuses a waiting edit once lines have moved, and keeps every version', async () => {
    await edit(olena, 0, [cell('A1', 'one'), cell('A2', 'two')]);
    await restructure(olena, 1, { type: 'DELETE_ROWS', at: 0, count: 1 });

    expect(await restore(olena, 1)).toEqual({ version: 3, rejected: [] });
    expect(await edit(taras, 2, [cell('A1', 'late')])).toEqual({
      version: 3,
      rejected: [{ ...cell('A1', ''), changedBy: 'Olena', reason: 'RESTORED' }],
    });

    expect(await contents()).toEqual({ A1: 'one', A2: 'two' });
    expect(await contentsAt(2)).toEqual({ A1: 'two' });
    const { versions } = versionsPageSchema.parse(await (await get(taras, '/versions')).json());
    expect(versions.map(({ summary }) => summary)).toEqual([
      { type: 'RESTORE', version: 1 },
      { type: 'DELETE_ROWS', at: 0, count: 1 },
      { type: 'SET_CONTENT', cellCount: 2, first: { row: 0, column: 0 } },
    ]);
  });
});
