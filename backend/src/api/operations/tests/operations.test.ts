import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  missedOperationsSchema,
  operationResultSchema,
  sheetContentSchema,
  sheetSummarySchema,
  type CellContent,
  type MissedOperations,
  type OperationRequest,
  type OperationResult,
  type SheetContent,
  type SheetRole,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { expectError } from '#test/auth.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let owner: SignedIn;
let sheetId: string;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  owner = await register('Olena');
  const response = await send(`${url}/sheets`, 'POST', {
    accessToken: owner.accessToken,
    body: { name: 'Budget' },
  });
  sheetId = sheetSummarySchema.parse(await response.json()).id;
});

afterEach(async () => {
  await app.close();
});

const a1 = (content: string): CellContent => ({ row: 0, column: 0, content });

async function register(name: string): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount({ name }) }));
}

async function join(role: SheetRole, name = 'Taras'): Promise<SignedIn> {
  const member = await register(name);
  await prisma.sheetMember.create({ data: { sheetId, userId: member.user.id, role } });
  return member;
}

function post(
  { accessToken }: SignedIn,
  baseVersion: number,
  cells: OperationRequest['change']['cells'],
  operationId: string = randomUUID(),
  options: Pick<OperationRequest, 'allOrNothing'> = {},
): Promise<Response> {
  return send(`${url}/sheets/${sheetId}/operations`, 'POST', {
    accessToken,
    body: {
      operationId,
      baseVersion,
      addressedAt: baseVersion,
      ...options,
      change: { type: 'SET_CONTENT', cells },
    },
  });
}

async function edit(...args: Parameters<typeof post>): Promise<OperationResult> {
  const response = await post(...args);
  expect(response.status).toBe(200);
  return operationResultSchema.parse(await response.json());
}

function get({ accessToken }: SignedIn): Promise<Response> {
  return send(`${url}/sheets/${sheetId}`, 'GET', { accessToken });
}

async function open(user = owner): Promise<SheetContent> {
  return sheetContentSchema.parse(await (await get(user)).json());
}

function loggedVersions(): Promise<number[]> {
  return prisma.operation
    .findMany({ where: { sheetId }, orderBy: { version: 'asc' } })
    .then((operations) => operations.map(({ version }) => version));
}

describe('GET /api/sheets/:id', () => {
  it('returns an empty new sheet', async () => {
    expect(await open()).toEqual({
      id: sheetId,
      name: 'Budget',
      role: 'OWNER',
      version: 0,
      rowCount: 1000,
      cells: [],
      formats: [],
      columnWidths: {},
    });
  });

  it.each(['OWNER', 'EDITOR', 'VIEWER'] as const)('shows the cells to %s', async (role) => {
    await edit(owner, 0, [a1('Rent')]);
    const member = role === 'OWNER' ? owner : await join(role);

    expect(await open(member)).toMatchObject({ role, version: 1, cells: [a1('Rent')] });
  });

  it('hides the sheet from someone who is not a member', async () => {
    await expectError(await get(await register('Ivan')), 404, 'NOT_FOUND');
  });

  it('always returns cells that match the version while others edit', async () => {
    const edits = (async () => {
      for (let version = 0; version < 15; version++) {
        await edit(owner, version, [a1(String(version + 1))]);
      }
    })();
    const seen = [];
    for (let i = 0; i < 30; i++) seen.push(await open());
    await edits;

    for (const { version, cells } of seen) {
      expect(cells).toEqual(version === 0 ? [] : [a1(String(version))]);
    }
  });
});

describe('POST /api/sheets/:id/operations', () => {
  it.each(['OWNER', 'EDITOR'] as const)('lets %s change a cell', async (role) => {
    const member = role === 'OWNER' ? owner : await join(role);

    expect(await edit(member, 0, [a1('Rent')])).toEqual({ version: 1, rejected: [] });
    expect(await open()).toMatchObject({ version: 1, cells: [a1('Rent')] });
  });

  it('refuses a viewer and a non-member, and changes nothing', async () => {
    await expectError(await post(await join('VIEWER'), 0, [a1('x')]), 403, 'FORBIDDEN');
    await expectError(await post(await register('Ivan'), 0, [a1('x')]), 404, 'NOT_FOUND');

    expect(await open()).toMatchObject({ version: 0, cells: [] });
  });

  it.each([
    ['demoted to viewer', 403, 'FORBIDDEN'],
    ['removed', 404, 'NOT_FOUND'],
  ])('refuses an editor who was %s while the edit was waiting', async (change, status, code) => {
    const editor = await join('EDITOR');
    const where = { sheetId_userId: { sheetId, userId: editor.user.id } };
    let waiting: Promise<Response> | undefined;

    await prisma.$transaction(async (transaction) => {
      await transaction.$executeRaw`SELECT 1 FROM "Sheet" WHERE "id" = ${sheetId}::uuid FOR UPDATE`;
      waiting = post(editor, 0, [a1('x')]);
      await vi.waitFor(async () => {
        const blocked = await prisma.$queryRaw`
          SELECT 1 FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'`;
        expect(blocked).not.toEqual([]);
      });
      if (change === 'removed') await transaction.sheetMember.delete({ where });
      else await transaction.sheetMember.update({ where, data: { role: 'VIEWER' } });
    });

    await expectError(await waiting!, status, code);
    expect(await open()).toMatchObject({ version: 0, cells: [] });
  });

  it('logs the author, the change and the previous content', async () => {
    await edit(owner, 0, [a1('Rent')]);
    await edit(owner, 1, [a1('Loan')]);

    const last = await prisma.operation.findFirst({ where: { sheetId, version: 2 } });
    expect(last).toMatchObject({
      authorId: owner.user.id,
      change: { type: 'SET_CONTENT', cells: [a1('Loan')] },
      previous: [a1('Rent')],
    });
  });

  it('accepts one of two simultaneous edits of a cell and names its author to the other', async () => {
    const taras = await join('EDITOR');

    const [olenas, tarass] = await Promise.all([
      edit(owner, 0, [a1('500')]),
      edit(taras, 0, [a1('700')]),
    ]);

    const olenaWon = olenas.rejected.length === 0;
    const [winner, loser] = olenaWon ? [olenas, tarass] : [tarass, olenas];
    const content = olenaWon ? '500' : '700';
    expect(winner).toEqual({ version: 1, rejected: [] });
    expect(loser).toEqual({
      version: 1,
      rejected: [{ ...a1(content), changedBy: olenaWon ? 'Olena' : 'Taras' }],
    });
    expect(await open()).toMatchObject({ version: 1, cells: [a1(content)] });
    expect(await loggedVersions()).toEqual([1]);
  });

  it('gives simultaneous edits of different cells versions without gaps or duplicates', async () => {
    const taras = await join('EDITOR');
    const count = 20;

    const results = await Promise.all(
      Array.from({ length: count }, (_, row) =>
        edit(row % 2 ? owner : taras, 0, [{ row, column: 0, content: String(row) }]),
      ),
    );

    const expected = Array.from({ length: count }, (_, index) => index + 1);
    expect(results.map(({ version }) => version).sort((a, b) => a - b)).toEqual(expected);
    expect(await loggedVersions()).toEqual(expected);
    expect((await open()).cells).toHaveLength(count);
  });

  it('saves the cells without a conflict and logs only them', async () => {
    const taras = await join('EDITOR');
    const b1 = { row: 0, column: 1, content: 'B' };
    await edit(owner, 0, [a1('500')]);

    expect(await edit(taras, 0, [a1('700'), b1])).toEqual({
      version: 2,
      rejected: [{ ...a1('500'), changedBy: 'Olena' }],
    });

    expect((await open()).cells).toEqual([a1('500'), b1]);
    const last = await prisma.operation.findFirst({ where: { sheetId, version: 2 } });
    expect(last?.change).toEqual({ type: 'SET_CONTENT', cells: [b1] });
  });

  it('hides a cleared cell but still reports a late edit of it as a conflict', async () => {
    const taras = await join('EDITOR');
    await edit(owner, 0, [a1('500')]);
    await edit(owner, 1, [a1('')]);

    expect((await open()).cells).toEqual([]);
    expect((await edit(taras, 1, [a1('700')])).rejected).toEqual([
      { ...a1(''), changedBy: 'Olena' },
    ]);
  });

  it('applies an operation sent several times at once only once', async () => {
    const id = randomUUID();

    const results = await Promise.all([1, 2, 3].map(() => edit(owner, 0, [a1('Rent')], id)));

    expect(results).toEqual([1, 2, 3].map(() => ({ version: 1, rejected: [] })));
    expect(await loggedVersions()).toEqual([1]);
  });

  it('repeats the same outcome when a partly rejected operation is sent again', async () => {
    const taras = await join('EDITOR');
    const id = randomUUID();
    const cells = [a1('700'), { row: 0, column: 1, content: 'B' }];
    await edit(owner, 0, [a1('500')]);

    const first = await edit(taras, 0, cells, id);
    await edit(owner, 2, [{ row: 5, column: 5, content: 'later' }]);

    expect(await edit(taras, 0, cells, id)).toEqual(first);
    expect(await loggedVersions()).toEqual([1, 2, 3]);
  });

  it('refuses an operation id that its author already used for another change', async () => {
    const id = randomUUID();
    const b1 = { row: 0, column: 1, content: 'B' };
    await edit(owner, 0, [a1('Rent')], id);

    for (const cells of [[a1('Loan')], [b1], [a1('Rent'), b1]]) {
      const response = await post(owner, 0, cells, id);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(await open()).toMatchObject({ version: 1, cells: [a1('Rent')] });
  });

  it('refuses an operation id that another author already used', async () => {
    const id = randomUUID();
    await edit(owner, 0, [a1('Rent')], id);

    const response = await post(await join('EDITOR'), 0, [a1('Rent')], id);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it.each([
    ['a row past the 100,000 limit', 0, { row: 100_000, column: 0, content: 'x' }],
    ['a column outside the sheet', 0, { row: 0, column: 26, content: 'x' }],
    ['a base version that does not exist yet', 1, a1('x')],
  ])('rejects %s', async (_case, baseVersion, cell) => {
    const response = await post(owner, baseVersion, [cell]);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await loggedVersions()).toEqual([]);
  });

  it('grows the sheet to the next thousand rows when an edit lands below it', async () => {
    const below = { row: 1499, column: 1, content: '=A1' };

    expect(await edit(owner, 0, [a1('5'), below])).toEqual({ version: 1, rejected: [] });

    expect(await open()).toMatchObject({ version: 1, rowCount: 2000, cells: [a1('5'), below] });
  });

  it('grows the sheet up to the last of the 100,000 rows', async () => {
    const last = { row: 99_999, column: 25, content: 'end' };

    await edit(owner, 0, [last]);

    expect(await open()).toMatchObject({ rowCount: 100_000, cells: [last] });
  });

  it.each([
    ['a formula', '=SUM(1.5,A2)'],
    ['a cycle', '=A1'],
  ])('stores %s exactly as entered', async (_case, content) => {
    const editor = await join('EDITOR');

    expect(await edit(editor, 0, [a1(content)])).toEqual({ version: 1, rejected: [] });

    expect(await open()).toMatchObject({ version: 1, cells: [a1(content)] });
  });

  it.each([
    ['a syntax error', '=1+', { code: 'FORMULA_SYNTAX', params: { position: 3 } }],
    [
      'too many nested parentheses',
      `=${'('.repeat(65)}1${')'.repeat(65)}`,
      { code: 'FORMULA_TOO_DEEP' },
    ],
  ])('stores nothing when one formula has %s', async (_case, broken, error) => {
    const valid = { row: 0, column: 1, content: '=1+1' };

    const response = await post(owner, 0, [valid, a1(broken)]);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(error);
    expect(await open()).toMatchObject({ version: 0, cells: [] });
    expect(await loggedVersions()).toEqual([]);
  });

  it.each([
    ['valid', '=1+1'],
    ['broken', '=1+'],
  ])('refuses a %s formula from a viewer and a non-member', async (_case, content) => {
    await expectError(await post(await join('VIEWER'), 0, [a1(content)]), 403, 'FORBIDDEN');
    await expectError(await post(await register('Ivan'), 0, [a1(content)]), 404, 'NOT_FOUND');

    expect(await open()).toMatchObject({ version: 0, cells: [] });
  });

  it('applies a repeated formula operation once', async () => {
    const id = randomUUID();
    const first = await edit(owner, 0, [a1('=1+1')], id);

    expect(await edit(owner, 0, [a1('=1+1')], id)).toEqual(first);
    expect(await loggedVersions()).toEqual([1]);
  });

  it('returns the stored formula in a conflict', async () => {
    const taras = await join('EDITOR');
    await edit(owner, 0, [a1('=1+1')]);

    expect((await edit(taras, 0, [a1('=2+2')])).rejected).toEqual([
      { ...a1('=1+1'), changedBy: 'Olena' },
    ]);
    expect((await open()).cells).toEqual([a1('=1+1')]);
  });

  it('takes 100 cells of the largest allowed content', async () => {
    const cells = Array.from({ length: 100 }, (_, row) => ({
      row,
      column: 25,
      content: 'ї'.repeat(2000),
    }));

    expect(await edit(owner, 0, cells)).toEqual({ version: 1, rejected: [] });
  });

  it('leaves no partial change when saving fails in the middle', async () => {
    await prisma.operation.create({
      data: {
        sheetId,
        version: 1,
        operationId: randomUUID(),
        authorId: owner.user.id,
        change: {},
        previous: [],
      },
    });

    await expectError(await post(owner, 0, [a1('Rent')]), 500, 'INTERNAL_ERROR');

    expect(await open()).toMatchObject({ version: 0, cells: [] });
  });
});

describe('changing many cells at once', () => {
  const WHOLE = { allOrNothing: true };
  const b1 = (content: string): CellContent => ({ row: 0, column: 1, content });

  const cellsInRows = (count: number): CellContent[] =>
    Array.from({ length: count }, (_, index) => ({
      row: Math.floor(index / 26),
      column: index % 26,
      content: String(index),
    }));

  async function loggedChange(version: number): Promise<unknown> {
    const where = { sheetId_version: { sheetId, version } };
    return (await prisma.operation.findUniqueOrThrow({ where })).change;
  }

  it('saves 10,000 cells as one version and refuses 10,001', async () => {
    const response = await post(owner, 0, cellsInRows(10_001));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await open()).toMatchObject({ version: 0, cells: [] });

    expect(await edit(owner, 0, cellsInRows(10_000))).toEqual({ version: 1, rejected: [] });

    const { version, cells } = await open();
    expect(version).toBe(1);
    expect(cells).toHaveLength(10_000);
    expect(await loggedVersions()).toEqual([1]);
  });

  it('saves every large edit when several arrive at once', { timeout: 60_000 }, async () => {
    const largeEdits = Array.from({ length: 8 }, (_, column) =>
      Array.from({ length: 10_000 }, (_, row) => ({ row, column, content: String(column) })),
    );
    const smallEdit = [{ row: 0, column: 25, content: 'x' }];

    const responses = await Promise.all(
      [...largeEdits, smallEdit].map((cells) => post(owner, 0, cells)),
    );

    expect(responses.map(({ status }) => status)).toEqual(responses.map(() => 200));
    const results = await Promise.all(responses.map((response) => response.json()));
    const versions = results.map((result) => operationResultSchema.parse(result).version);
    const expected = responses.map((_, index) => index + 1);
    expect(versions.toSorted((a, b) => a - b)).toEqual(expected);
    expect(await loggedVersions()).toEqual(expected);
  });

  it('checks each cell against its own base version', async () => {
    const taras = await join('EDITOR');
    const id = randomUUID();
    await edit(taras, 0, [a1('own')]);
    await edit(owner, 1, [b1('foreign')]);
    const cells = [{ ...a1('A'), baseVersion: 1 }, b1('B')];

    const first = await edit(taras, 0, cells, id);

    expect(first).toEqual({ version: 3, rejected: [{ ...b1('foreign'), changedBy: 'Olena' }] });
    expect(await loggedChange(3)).toEqual({ type: 'SET_CONTENT', cells: [a1('A')] });

    await edit(owner, 3, [{ row: 5, column: 5, content: 'later' }]);
    expect(await edit(taras, 0, cells, id)).toEqual(first);
    expect(await loggedVersions()).toEqual([1, 2, 3, 4]);
  });

  it('rejects a base version of a cell that does not exist yet', async () => {
    const response = await post(owner, 0, [a1('A'), { ...b1('B'), baseVersion: 1 }]);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_FAILED',
      params: { fields: [{ path: 'change.cells.1.baseVersion', code: 'INVALID_VALUE' }] },
    });
    expect(await loggedVersions()).toEqual([]);
  });

  it('refuses a whole move when its target was changed, and keeps the source', async () => {
    const taras = await join('EDITOR');
    const id = randomUUID();
    await edit(owner, 0, [a1('Rent')]);
    await edit(owner, 1, [b1('taken')]);
    const move = [a1(''), b1('Rent')];
    const refused = { version: 2, rejected: [{ ...b1('taken'), changedBy: 'Olena' }] };

    expect(await edit(taras, 1, move, id, WHOLE)).toEqual(refused);
    expect(await edit(taras, 1, move, id, WHOLE)).toEqual(refused);

    expect(await open()).toMatchObject({ version: 2, cells: [a1('Rent'), b1('taken')] });
    expect(await loggedVersions()).toEqual([1, 2]);
  });

  it('saves a whole move once when it is repeated', async () => {
    const id = randomUUID();
    await edit(owner, 0, [a1('Rent')]);
    const move = [a1(''), { ...b1('Rent'), baseVersion: 0 }];

    expect(await edit(owner, 1, move, id, WHOLE)).toEqual({ version: 2, rejected: [] });
    await edit(await join('EDITOR'), 2, [b1('later')]);

    expect(await edit(owner, 1, move, id, WHOLE)).toEqual({ version: 2, rejected: [] });
    expect(await loggedChange(2)).toEqual({ type: 'SET_CONTENT', cells: [a1(''), b1('Rent')] });
    expect(await open()).toMatchObject({ version: 3, cells: [b1('later')] });
  });

  it('refuses the id of a partly saved operation for a whole one', async () => {
    const taras = await join('EDITOR');
    const id = randomUUID();
    const c1 = { row: 0, column: 2, content: 'C' };
    await edit(owner, 0, [b1('taken')]);
    await edit(taras, 0, [a1('A'), b1('B')], id);

    for (const cells of [
      [a1('A'), b1('B')],
      [a1('A'), b1('B'), c1],
    ]) {
      const response = await post(taras, 0, cells, id, WHOLE);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    }
    expect(await loggedVersions()).toEqual([1, 2]);
  });

  it.each(['OWNER', 'EDITOR'] as const)('lets %s use both conditions', async (role) => {
    const member = role === 'OWNER' ? owner : await join(role);
    const cells = [{ ...a1('A'), baseVersion: 0 }, b1('B')];

    const result = await edit(member, 0, cells, randomUUID(), WHOLE);

    expect(result).toEqual({ version: 1, rejected: [] });
  });

  it('refuses both conditions from a viewer and a non-member', async () => {
    const cells = [{ ...a1('A'), baseVersion: 0 }];
    const attempt = (member: SignedIn) => post(member, 0, cells, randomUUID(), WHOLE);

    await expectError(await attempt(await join('VIEWER')), 403, 'FORBIDDEN');
    await expectError(await attempt(await register('Ivan')), 404, 'NOT_FOUND');
    expect(await loggedVersions()).toEqual([]);
  });
});

describe('a sheet that grows', () => {
  it('grows with an accepted edit only', async () => {
    const taras = await join('EDITOR');
    const id = randomUUID();
    const below = (row: number, content: string) => ({ row, column: 0, content });

    await edit(owner, 0, [below(2499, 'x')], id);
    expect(await open()).toMatchObject({ version: 1, rowCount: 3000 });

    await edit(owner, 0, [below(2499, 'x')], id);
    expect((await edit(taras, 0, [below(2499, 'y')])).rejected).toHaveLength(1);
    expect(await open()).toMatchObject({ version: 1, rowCount: 3000 });
  });
});

describe('GET /api/sheets/:id/operations', () => {
  function getMissed({ accessToken }: SignedIn, after: string | number): Promise<Response> {
    return send(`${url}/sheets/${sheetId}/operations?after=${after}`, 'GET', { accessToken });
  }

  async function listMissed(after: number, user = owner): Promise<MissedOperations> {
    const response = await getMissed(user, after);
    expect(response.status).toBe(200);
    return missedOperationsSchema.parse(await response.json());
  }

  async function logOperations(
    count: number,
    cellsOf = (index: number): CellContent[] => [a1(String(index))],
  ): Promise<void> {
    await prisma.operation.createMany({
      data: Array.from({ length: count }, (_, index) => ({
        sheetId,
        version: index + 1,
        operationId: randomUUID(),
        authorId: owner.user.id,
        change: { type: 'SET_CONTENT', cells: cellsOf(index) },
        previous: [],
      })),
    });
    await prisma.sheet.update({ where: { id: sheetId }, data: { version: count } });
  }

  it.each(['OWNER', 'EDITOR', 'VIEWER'] as const)('lists missed operations to %s', async (role) => {
    const [second, third] = [randomUUID(), randomUUID()];
    await edit(owner, 0, [a1('1')]);
    await edit(owner, 1, [a1('2')], second);
    await edit(owner, 2, [a1('3')], third);
    const member = role === 'OWNER' ? owner : await join(role);

    expect(await listMissed(1, member)).toEqual({
      version: 3,
      operations: [
        { version: 2, operationId: second, change: { type: 'SET_CONTENT', cells: [a1('2')] } },
        { version: 3, operationId: third, change: { type: 'SET_CONTENT', cells: [a1('3')] } },
      ],
      structureChanges: [],
    });
    expect(await listMissed(3, member)).toEqual({
      version: 3,
      operations: [],
      structureChanges: [],
    });
  });

  it('hides the operations from someone who is not a member', async () => {
    await expectError(await getMissed(await register('Ivan'), 0), 404, 'NOT_FOUND');
  });

  it('lists up to 200 operations and none when more were missed', async () => {
    await logOperations(201);

    const listed = await listMissed(1);
    expect(listed.operations.map(({ version }) => version)).toEqual(
      Array.from({ length: 200 }, (_, index) => index + 2),
    );
    expect(await listMissed(0)).toEqual({ version: 201, operations: [], structureChanges: [] });
  });

  it('lists up to 20,000 changed cells and none when more were missed', async () => {
    const cellsInColumn = (count: number) =>
      Array.from({ length: count }, (_, row) => ({ row, column: 0, content: 'x' }));
    await logOperations(21, (index) => cellsInColumn(index === 0 ? 1 : 1000));

    expect((await listMissed(1)).operations.map(({ version }) => version)).toEqual(
      Array.from({ length: 20 }, (_, index) => index + 2),
    );
    expect(await listMissed(0)).toEqual({ version: 21, operations: [], structureChanges: [] });
  });

  it.each([1, -1, 'x', ''])('rejects after=%s in an empty sheet', async (after) => {
    const response = await getMissed(owner, after);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: 'VALIDATION_FAILED',
      params: { fields: [{ path: 'after' }] },
    });
  });
});
