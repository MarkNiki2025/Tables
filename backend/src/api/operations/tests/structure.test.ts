import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import type { INestApplication } from '@nestjs/common';
import {
  errorResponseSchema,
  missedLogSchema,
  operationResultSchema,
  sheetContentSchema,
  sheetSummarySchema,
  type CellContent,
  type MissedLog,
  type OperationRequest,
  type OperationResult,
  type SheetContent,
  type SheetRole,
  type StructureChange,
} from '@gridly/shared/contracts';
import { CONTENT_MAX_LENGTH, MAX_ROW_COUNT } from '@gridly/shared/document';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { expectError } from '#test/auth.js';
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

const TYPES = ['INSERT_ROWS', 'DELETE_ROWS', 'INSERT_COLUMNS', 'DELETE_COLUMNS'] as const;

const cell = (name: string, content: string): CellContent => ({
  column: name.charCodeAt(0) - 'A'.charCodeAt(0),
  row: Number(name.slice(1)) - 1,
  content,
});

const change = (type: StructureChange['type'], at: number, count = 1): StructureChange => ({
  type,
  at,
  count,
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

function edit(
  user: SignedIn,
  baseVersion: number,
  cells: OperationRequest['change']['cells'],
  options: Partial<OperationRequest> = {},
): Promise<OperationResult> {
  return request(user, {
    baseVersion,
    addressedAt: baseVersion,
    ...options,
    change: { type: 'SET_CONTENT', cells },
  });
}

function restructure(
  user: SignedIn,
  baseVersion: number,
  requested: StructureChange,
  options: { operationId?: string; addressedAt?: number } = {},
): Promise<OperationResult> {
  return request(user, {
    baseVersion,
    addressedAt: baseVersion,
    ...options,
    change: requested,
  });
}

async function open(): Promise<SheetContent> {
  const response = await send(`${url}/sheets/${sheetId}`, 'GET', {
    accessToken: olena.accessToken,
  });
  return sheetContentSchema.parse(await response.json());
}

async function contents(): Promise<Record<string, string>> {
  const { cells } = await open();
  return Object.fromEntries(
    cells.map(({ row, column, content }) => [
      `${String.fromCharCode('A'.charCodeAt(0) + column)}${row + 1}`,
      content,
    ]),
  );
}

async function listMissed(after: number): Promise<MissedLog> {
  const response = await send(`${url}/sheets/${sheetId}/operations?after=${after}`, 'GET', {
    accessToken: olena.accessToken,
  });
  return missedLogSchema.parse(await response.json());
}

function savedOperation(version: number) {
  return prisma.operation.findUniqueOrThrow({
    where: { sheetId_version: { sheetId, version } },
    select: { authorId: true, change: true, previous: true },
  });
}

describe('permissions', () => {
  it.each(TYPES.flatMap((type) => [['OWNER', type] as const, ['EDITOR', type] as const]))(
    'lets %s send %s',
    async (role, type) => {
      const user = role === 'OWNER' ? olena : taras;

      expect(await restructure(user, 0, change(type, 2))).toEqual({ version: 1, rejected: [] });
    },
  );

  it.each(TYPES)('refuses %s from a viewer and a non-member', async (type) => {
    const body = { baseVersion: 0, addressedAt: 0, change: change(type, 2) };

    await expectError(await post(await join('VIEWER', 'Ivan'), body), 403, 'FORBIDDEN');
    await expectError(await post(await register('Petro'), body), 404, 'NOT_FOUND');
    expect(await open()).toMatchObject({ version: 0 });
  });
});

describe('shifting a sheet', () => {
  const CELLS = [
    cell('A1', '=SUM(B1:B4)+$C$3'),
    cell('B1', '1'),
    cell('B2', '=C3'),
    cell('C3', '3'),
    cell('B4', '=B2'),
    cell('D4', 'end'),
  ];

  it.each([
    [
      change('INSERT_ROWS', 1, 2),
      { A1: '=SUM(B1:B6)+$C$5', B1: '1', B4: '=C5', C5: '3', B6: '=B4', D6: 'end' },
      1002,
    ],
    [
      change('DELETE_ROWS', 1, 2),
      { A1: '=SUM(B1:B2)+#REF!', B1: '1', B2: '=#REF!', D2: 'end' },
      1000,
    ],
    [
      change('INSERT_COLUMNS', 1),
      { A1: '=SUM(C1:C4)+$D$3', C1: '1', C2: '=D3', D3: '3', C4: '=C2', E4: 'end' },
      1000,
    ],
    [change('DELETE_COLUMNS', 1), { A1: '=SUM(#REF!)+$B$3', B3: '3', C4: 'end' }, 1000],
  ])('applies %o to cells, formulas and the row count', async (applied, expected, rowCount) => {
    await edit(olena, 0, CELLS);

    expect(await restructure(taras, 1, applied)).toEqual({ version: 2, rejected: [] });

    expect(await contents()).toEqual(expected);
    expect(await open()).toMatchObject({ version: 2, rowCount });
    expect(await savedOperation(2)).toMatchObject({ authorId: taras.user.id, change: applied });
  });

  it('keeps what a delete destroys, with the addresses from before it', async () => {
    await edit(olena, 0, [...CELLS, cell('E1', '=SUM(C1:C4)')]);
    await restructure(taras, 1, change('DELETE_ROWS', 1, 2));

    const { previous } = await savedOperation(2);
    expect(previous).toEqual([
      cell('B2', '=C3'),
      cell('C3', '3'),
      cell('A1', '=SUM(B1:B4)+$C$3'),
      cell('B4', '=B2'),
    ]);
  });

  it('keeps formulas that reach the edge, because shifting back would shorten them', async () => {
    const toLastRow = cell('A1', `=SUM(B2:B${MAX_ROW_COUNT})`);
    const toLastColumn = cell('A2', '=SUM(B1:Z1)');
    await edit(olena, 0, [toLastRow, toLastColumn, cell('A3', '=B1')]);
    await restructure(taras, 1, change('INSERT_ROWS', 4));
    await restructure(taras, 2, change('INSERT_COLUMNS', 4));

    expect((await savedOperation(2)).previous).toEqual([toLastRow]);
    expect((await savedOperation(3)).previous).toEqual([toLastColumn]);
  });

  it('stores no empty row after its only column is deleted', async () => {
    await edit(olena, 0, [cell('B1', '1'), cell('A2', '2')]);
    await restructure(olena, 1, change('DELETE_COLUMNS', 1));

    expect(await prisma.sheetRow.count({ where: { sheetId } })).toBe(1);
  });

  it('follows formulas in more rows than one batch holds', async () => {
    const cells = Array.from({ length: 1_201 }, (_, row) => cell(`A${row + 1}`, `=B${row + 1}`));
    await edit(olena, 0, cells);
    await restructure(olena, 1, change('INSERT_ROWS', 0));

    const shifted = await contents();
    expect(Object.keys(shifted)).toHaveLength(1_201);
    expect([shifted.A2, shifted.A502, shifted.A1202]).toEqual(['=B2', '=B502', '=B1202']);
  });

  it('does not treat a shifted formula as an edit', async () => {
    await edit(olena, 0, [cell('A1', '=B5')]);
    await restructure(taras, 1, change('INSERT_ROWS', 2));

    expect(await edit(olena, 1, [cell('A1', '7')])).toEqual({ version: 3, rejected: [] });
  });

  it('leaves other sheets alone', async () => {
    const response = await send(`${url}/sheets`, 'POST', {
      accessToken: olena.accessToken,
      body: { name: 'Other' },
    });
    const other = sheetSummarySchema.parse(await response.json()).id;
    const cells = { 0: { content: '=A5', contentVersion: 1 } };
    await prisma.sheetRow.create({ data: { sheetId: other, position: 3, cells } });

    await restructure(olena, 0, change('INSERT_ROWS', 0));
    await restructure(olena, 1, change('DELETE_COLUMNS', 0));

    expect(await prisma.sheetRow.findMany({ where: { sheetId: other } })).toEqual([
      { sheetId: other, position: 3, cells },
    ]);
  });
});

describe('refusing a structure change', () => {
  it.each([
    ['column', cell('Z1', 'last'), change('INSERT_COLUMNS', 3)],
    ['row', cell(`A${MAX_ROW_COUNT}`, 'last'), change('INSERT_ROWS', 3)],
  ])('refuses to push a filled last %s out until it is cleared', async (_line, last, insert) => {
    await edit(olena, 0, [last]);

    expect(await restructure(olena, 1, insert)).toEqual({
      version: 1,
      rejected: [],
      refusal: { code: 'LAST_LINE_NOT_EMPTY' },
    });
    expect(await open()).toMatchObject({ version: 1, cells: [last] });

    await edit(olena, 1, [{ ...last, content: '' }]);
    expect(await restructure(olena, 2, insert)).toEqual({ version: 3, rejected: [] });
    expect(await prisma.sheetRow.count({ where: { sheetId } })).toBe(0);
  });

  it('refuses to delete an unseen edit, names its author and deletes it on a second request', async () => {
    await edit(olena, 0, [cell('A5', 'old')]);
    await edit(olena, 1, [cell('A5', 'new')]);
    const remove = change('DELETE_ROWS', 4);

    expect(await restructure(taras, 1, remove)).toEqual({
      version: 2,
      rejected: [],
      refusal: { code: 'CHANGED_MEANWHILE', changedBy: ['Olena'] },
    });
    expect(await contents()).toEqual({ A5: 'new' });

    expect(await restructure(taras, 2, remove)).toEqual({ version: 3, rejected: [] });
    expect(await contents()).toEqual({});
  });

  it('deletes the unseen edits of the person who asks, but names others who changed a cell', async () => {
    await edit(olena, 0, [cell('A5', 'mine')]);
    expect(await restructure(olena, 0, change('DELETE_ROWS', 4))).toEqual({
      version: 2,
      rejected: [],
    });

    await edit(olena, 2, [cell('A5', 'mine')]);
    await edit(taras, 3, [cell('B5', 'theirs')]);
    expect(await restructure(olena, 2, change('DELETE_ROWS', 4))).toMatchObject({
      refusal: { code: 'CHANGED_MEANWHILE', changedBy: ['Taras'] },
    });
  });

  it('refuses to delete lines when someone inserted one inside them', async () => {
    await restructure(taras, 0, change('INSERT_ROWS', 0));
    await restructure(olena, 1, change('INSERT_ROWS', 4));

    expect(await restructure(taras, 1, change('DELETE_ROWS', 3, 3))).toEqual({
      version: 2,
      rejected: [],
      refusal: { code: 'CHANGED_MEANWHILE', changedBy: ['Olena'] },
    });
  });

  it('changes nothing when a formula would become too long', async () => {
    const formula = '=A999'.padEnd(CONTENT_MAX_LENGTH);
    const many = Array.from({ length: 600 }, (_, row) => cell(`B${row + 1}`, '=A700'));
    await edit(olena, 0, [...many, cell('C650', formula)]);
    const before = await open();

    expect(await restructure(olena, 1, change('INSERT_ROWS', 0))).toEqual({
      version: 1,
      rejected: [],
      refusal: { code: 'FORMULA_TOO_LONG', row: 649, column: 2 },
    });
    expect(await open()).toEqual(before);
  });

  it.each([
    ['baseVersion', { baseVersion: 1, addressedAt: 0 }],
    ['addressedAt', { baseVersion: 0, addressedAt: 1 }],
  ])('rejects an unknown %s', async (path, versions) => {
    const response = await post(olena, { ...versions, change: change('INSERT_ROWS', 0) });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ params: { fields: [{ path }] } });
  });
});

describe('a request of a wrong shape', () => {
  const cells = [cell('A1', 'x')];
  const insert = change('INSERT_ROWS', 0);

  it.each([
    [
      'a text baseVersion',
      { baseVersion: '0', addressedAt: 0, change: { type: 'SET_CONTENT', cells } },
      ['baseVersion'],
    ],
    ['no addressedAt', { baseVersion: 0, change: insert }, ['addressedAt']],
    [
      'two wrong fields',
      { baseVersion: '0', addressedAt: 0, change: { ...insert, count: 'x' } },
      ['baseVersion', 'change.count'],
    ],
    [
      'an unknown type',
      { baseVersion: 0, addressedAt: 0, change: { ...insert, type: 'SORT' } },
      ['change.type'],
    ],
    ['an unknown field', { baseVersion: 0, addressedAt: 0, change: insert, extra: 1 }, ['']],
  ])('names the wrong fields of %s', async (_name, body, paths) => {
    const response = await post(olena, body);

    expect(response.status).toBe(400);
    const { params } = errorResponseSchema.parse(await response.json()) as {
      params: { fields: { path: string }[] };
    };
    expect(params.fields.map(({ path }) => path)).toEqual(paths);
  });
});

describe('simultaneous changes', () => {
  it('carries an edit and its formula over an insert', async () => {
    await restructure(taras, 0, change('INSERT_ROWS', 1));

    expect(await edit(olena, 0, [cell('A5', '=A4')])).toEqual({ version: 2, rejected: [] });
    expect(await contents()).toEqual({ A6: '=A5' });
    expect(await savedOperation(2)).toMatchObject({ change: { cells: [cell('A6', '=A5')] } });
  });

  it('uses addressedAt for the address and baseVersion for the conflict', async () => {
    await edit(olena, 0, [cell('A5', 'one')]);
    await edit(taras, 1, [cell('A5', 'two')]);
    await restructure(taras, 2, change('INSERT_ROWS', 1));

    expect(await edit(olena, 1, [cell('A6', 'mine')], { addressedAt: 3 })).toEqual({
      version: 3,
      rejected: [{ ...cell('A6', 'two'), changedBy: 'Taras' }],
    });
  });

  it('reports a conflict under the address that was sent', async () => {
    await edit(taras, 0, [cell('A5', 'theirs')]);
    await restructure(taras, 1, change('INSERT_ROWS', 0));

    expect(await edit(olena, 0, [cell('A5', 'mine'), cell('A6', 'free')])).toEqual({
      version: 3,
      rejected: [{ ...cell('A5', 'theirs'), changedBy: 'Taras' }],
    });
    expect(await contents()).toEqual({ A6: 'theirs', A7: 'free' });
  });

  it('rejects only the edits of deleted cells and names who deleted them', async () => {
    await restructure(taras, 0, change('DELETE_ROWS', 4));

    expect(await edit(olena, 0, [cell('A5', 'lost'), cell('A6', 'kept')])).toEqual({
      version: 2,
      rejected: [{ ...cell('A5', ''), changedBy: 'Taras', reason: 'DELETED' }],
    });
    expect(await contents()).toEqual({ A5: 'kept' });
  });

  it('refuses a whole move when one of its cells was deleted', async () => {
    await edit(olena, 0, [cell('A5', 'moved')]);
    await restructure(taras, 1, change('DELETE_COLUMNS', 1));
    const move = [cell('A5', ''), cell('B5', 'moved')];

    expect(await edit(olena, 1, move, { allOrNothing: true })).toEqual({
      version: 2,
      rejected: [{ ...cell('B5', ''), changedBy: 'Taras', reason: 'DELETED' }],
    });
    expect(await contents()).toEqual({ A5: 'moved' });
  });

  it('rejects an edit whose carried formula is too long, with the present content', async () => {
    const formula = '=A999'.padEnd(CONTENT_MAX_LENGTH);
    await edit(olena, 0, [cell('B1', 'present')]);
    await restructure(taras, 1, change('INSERT_ROWS', 5));

    expect(await edit(olena, 1, [cell('B1', formula)])).toEqual({
      version: 2,
      rejected: [{ ...cell('B1', 'present'), changedBy: 'Taras' }],
    });
  });

  it('keeps both lines when two people insert at the same place at once', async () => {
    await edit(olena, 0, [cell('A3', 'below')]);

    const results = await Promise.all(
      [olena, taras].map((user) => restructure(user, 1, change('INSERT_ROWS', 2))),
    );

    expect(results.map(({ version }) => version).sort()).toEqual([2, 3]);
    expect(await contents()).toEqual({ A5: 'below' });
  });

  it('deletes a row once when two people delete it at once', async () => {
    await edit(olena, 0, [cell('A3', 'gone'), cell('A4', 'stays')]);

    const results = await Promise.all(
      [olena, taras].map((user) => restructure(user, 1, change('DELETE_ROWS', 2))),
    );

    expect(results).toEqual([
      { version: 2, rejected: [] },
      { version: 2, rejected: [] },
    ]);
    expect(await contents()).toEqual({ A3: 'stays' });
  });
});

describe('repeated requests', () => {
  it('applies a structure change once, also after someone else changed the lines', async () => {
    await edit(olena, 0, [cell('A3', 'x')]);
    const operationId = randomUUID();
    const send = () => restructure(olena, 1, change('INSERT_ROWS', 2), { operationId });

    const sent = await Promise.all([send(), send()]);
    await restructure(taras, 2, change('INSERT_ROWS', 0));

    expect([...sent, await send()]).toEqual(Array(3).fill({ version: 2, rejected: [] }));
    expect(await contents()).toEqual({ A5: 'x' });
  });

  it('recognises a structure change that was carried before it was saved', async () => {
    await restructure(taras, 0, change('INSERT_ROWS', 0));
    const operationId = randomUUID();
    const send = () => restructure(olena, 0, change('DELETE_ROWS', 4), { operationId });

    expect([await send(), await send()]).toEqual(Array(2).fill({ version: 2, rejected: [] }));
  });

  it('recognises a cell edit saved between two inserts', async () => {
    await restructure(taras, 0, change('INSERT_ROWS', 0));
    const operationId = randomUUID();
    const send = () => edit(olena, 0, [cell('A5', '=A9')], { operationId });
    expect(await send()).toEqual({ version: 2, rejected: [] });
    await restructure(taras, 2, change('INSERT_ROWS', 0));

    expect(await send()).toEqual({ version: 2, rejected: [] });
    expect(await contents()).toEqual({ A7: '=A11' });
  });

  it('recognises a partly rejected edit after its cells moved or were deleted', async () => {
    await edit(taras, 0, [cell('A5', 'theirs'), cell('A6', 'theirs')]);
    const operationId = randomUUID();
    const cells = [cell('A4', 'mine'), cell('A5', 'mine'), cell('A6', 'mine')];
    const send = () => edit(olena, 0, cells, { operationId });
    await send();
    await restructure(taras, 2, change('INSERT_ROWS', 0));
    await restructure(taras, 3, change('DELETE_ROWS', 6));

    expect(await send()).toEqual({
      version: 2,
      rejected: [
        { ...cell('A6', ''), changedBy: 'Taras', reason: 'DELETED' },
        { ...cell('A5', 'theirs'), changedBy: 'Taras' },
      ],
    });
  });

  it('refuses an operation id used for another change', async () => {
    const operationId = randomUUID();
    await restructure(olena, 0, change('INSERT_ROWS', 2), { operationId });
    const reused = [
      { baseVersion: 0, addressedAt: 0, change: change('INSERT_ROWS', 3) },
      { baseVersion: 0, addressedAt: 0, change: change('DELETE_ROWS', 2) },
      { baseVersion: 0, addressedAt: 0, change: { type: 'SET_CONTENT', cells: [cell('A1', 'x')] } },
    ];

    const body = { baseVersion: 0, addressedAt: 0, change: change('INSERT_ROWS', 2) };
    const responses = [await post(taras, { operationId, ...body })];
    for (const each of reused) responses.push(await post(olena, { operationId, ...each }));

    for (const response of responses) {
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        params: { fields: [{ path: 'operationId' }] },
      });
    }
    expect(await open()).toMatchObject({ version: 1 });
  });
});

describe('a request that missed many structure changes', () => {
  async function logInserts(count: number): Promise<void> {
    const { version } = await open();
    await prisma.operation.createMany({
      data: Array.from({ length: count }, (_, index) => ({
        sheetId,
        version: version + index + 1,
        operationId: randomUUID(),
        authorId: taras.user.id,
        change: change('INSERT_ROWS', 0),
        previous: [],
      })),
    });
    await prisma.sheet.update({
      where: { id: sheetId },
      data: { version: version + count },
    });
  }

  it.each([
    ['a cell edit', { type: 'SET_CONTENT', cells: [cell('A1', 'x')] }],
    ['a structure change', change('INSERT_ROWS', 0)],
  ])('carries %s through five and refuses it after six', async (_name, requested) => {
    await logInserts(6);
    const body = { operationId: randomUUID(), baseVersion: 0, change: requested };

    await expectError(await post(olena, { ...body, addressedAt: 0 }), 409, 'SHEET_OUTDATED');
    expect(await open()).toMatchObject({ version: 6, cells: [] });
    expect(await request(olena, { ...body, addressedAt: 1 })).toEqual({ version: 7, rejected: [] });
  });

  it('refuses a large outdated edit quickly and lets others go on', async () => {
    await logInserts(1_000);
    const cells = Array.from({ length: 10_000 }, (_, row) => cell(`A${row + 1}`, `=B${row + 1}*2`));
    const started = performance.now();

    const [outdated, other] = await Promise.all([
      post(olena, { baseVersion: 0, addressedAt: 0, change: { type: 'SET_CONTENT', cells } }),
      edit(taras, 1_000, [cell('A1', 'x')]),
    ]);

    expect(performance.now() - started).toBeLessThan(3_000);
    await expectError(outdated, 409, 'SHEET_OUTDATED');
    expect(other).toEqual({ version: 1_001, rejected: [] });
  });

  it('still recognises a request saved before the changes, and answers quickly', async () => {
    const theirs = Array.from({ length: 5_000 }, (_, row) => cell(`A${row + 1}`, 'theirs'));
    await edit(taras, 0, theirs);
    const mine = [...theirs, cell('B1', '')].map((each) => ({ ...each, content: '=C1*2' }));
    const operationId = randomUUID();
    await edit(olena, 0, mine, { operationId });
    await logInserts(200);
    await prisma.$executeRaw`
      UPDATE "SheetRow" SET "position" = "position" + 200000 WHERE "sheetId" = ${sheetId}::uuid`;
    await prisma.$executeRaw`
      UPDATE "SheetRow" SET "position" = "position" - 199800 WHERE "sheetId" = ${sheetId}::uuid`;
    const started = performance.now();

    const repeated = await edit(olena, 0, mine, { operationId });

    expect(performance.now() - started).toBeLessThan(3_000);
    expect(repeated.version).toBe(2);
    expect(repeated.rejected).toHaveLength(5_000);
    expect(repeated.rejected[0]).toEqual({ ...cell('A1', 'theirs'), changedBy: 'Taras' });
  });
});

describe('requests that wait for a busy sheet', () => {
  it('leaves connections for other sheets and applies every request in turn', async () => {
    const created = await send(`${url}/sheets`, 'POST', {
      accessToken: olena.accessToken,
      body: { name: 'Other' },
    });
    const other = sheetSummarySchema.parse(await created.json()).id;
    const body = { baseVersion: 0, addressedAt: 0 };
    const waiting: Promise<Response>[] = [];

    await prisma.$transaction(
      async (transaction) => {
        await transaction.$queryRaw`SELECT 1 FROM "Sheet" WHERE "id" = ${sheetId}::uuid FOR UPDATE`;
        for (let row = 0; row < 15; row++) {
          const cells = [cell(`A${row + 1}`, String(row))];
          waiting.push(post(olena, { ...body, change: { type: 'SET_CONTENT', cells } }));
        }
        waiting.push(post(olena, { ...body, baseVersion: 99, change: change('INSERT_ROWS', 0) }));
        waiting.push(post(taras, { ...body, change: change('INSERT_ROWS', 50) }));
        await pause(500);

        const elsewhere = await send(`${url}/sheets/${other}/operations`, 'POST', {
          accessToken: olena.accessToken,
          body: { operationId: randomUUID(), ...body, change: change('INSERT_ROWS', 0) },
        });
        expect(elsewhere.status).toBe(200);
        expect((await send(`${url}/health`, 'GET')).status).toBe(200);
      },
      { timeout: 15_000 },
    );

    const statuses = (await Promise.all(waiting)).map(({ status }) => status);
    expect(statuses).toEqual([...Array<number>(15).fill(200), 400, 200]);
    expect((await open()).version).toBe(16);
  });
});

describe('catching up', () => {
  it('lists structure changes among the operations and separately', async () => {
    await edit(olena, 0, [cell('A1', 'x')]);
    await restructure(taras, 1, change('INSERT_ROWS', 0));

    const { operations, ...rest } = await listMissed(0);
    expect(operations.map((operation) => operation.change.type)).toEqual([
      'SET_CONTENT',
      'INSERT_ROWS',
    ]);
    expect(rest).toEqual({
      version: 2,
      structureChanges: [{ version: 2, change: change('INSERT_ROWS', 0) }],
    });
  });

  it('asks for a reload after more than five, but still lists all of them', async () => {
    for (let version = 0; version < 6; version++) {
      await restructure(olena, version, change('INSERT_ROWS', version));
    }

    expect((await listMissed(1)).operations).toHaveLength(5);
    const missed = await listMissed(0);
    expect(missed.operations).toEqual([]);
    expect(missed.structureChanges?.map(({ version }) => version)).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
