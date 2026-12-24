import type { INestApplication } from '@nestjs/common';
import {
  SHEET_NAME_MAX_LENGTH,
  sheetListSchema,
  sheetSummarySchema,
  type SheetRole,
  type SheetSummary,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { expectError } from '#test/auth.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

let app: INestApplication;
let url: string;
let owner: SignedIn;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  owner = await register();
});

afterEach(async () => {
  await app.close();
});

async function register(): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount() }));
}

function call(user: SignedIn, method: string, path = '', body?: unknown): Promise<Response> {
  const { accessToken } = user;
  return send(`${url}/sheets${path}`, method, { accessToken, body });
}

async function create(user: SignedIn, name: string): Promise<SheetSummary> {
  return sheetSummarySchema.parse(await (await call(user, 'POST', '', { name })).json());
}

async function list(user: SignedIn): Promise<SheetSummary[]> {
  return sheetListSchema.parse(await (await call(user, 'GET')).json());
}

async function join(sheet: SheetSummary, role: SheetRole): Promise<SignedIn> {
  const member = await register();
  await app
    .get(PrismaService)
    .sheetMember.create({ data: { sheetId: sheet.id, userId: member.user.id, role } });
  return member;
}

describe('POST /api/sheets', () => {
  it('creates a sheet with a trimmed name and makes the caller its owner', async () => {
    const response = await call(owner, 'POST', '', { name: '  Budget  ' });

    expect(response.status).toBe(201);
    const sheet = sheetSummarySchema.parse(await response.json());
    expect(sheet).toMatchObject({ name: 'Budget', role: 'OWNER' });
    expect(await list(owner)).toEqual([sheet]);
  });

  it.each([
    ['an empty name', { name: '   ' }],
    ['a name that is too long', { name: 'a'.repeat(SHEET_NAME_MAX_LENGTH + 1) }],
    ['an unknown field', { name: 'Budget', role: 'OWNER' }],
  ])('rejects %s', async (_case, body) => {
    const response = await call(owner, 'POST', '', body);

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await list(owner)).toEqual([]);
  });
});

describe('GET /api/sheets', () => {
  it("lists only the caller's sheets, each with the caller's own role", async () => {
    const stranger = await register();
    const shared = await create(owner, 'Shared');
    await create(owner, 'Private');
    const strangerSheet = await create(stranger, 'Other');
    const viewer = await join(shared, 'VIEWER');

    expect(await list(viewer)).toEqual([{ ...shared, role: 'VIEWER' }]);
    expect(await list(stranger)).toEqual([strangerSheet]);
    expect((await list(owner)).map((sheet) => sheet.name)).toEqual(['Private', 'Shared']);
  });

  it('puts the most recently changed sheet first', async () => {
    const first = await create(owner, 'First');
    await create(owner, 'Second');
    await call(owner, 'PATCH', `/${first.id}`, { name: 'First again' });

    expect((await list(owner)).map((sheet) => sheet.name)).toEqual(['First again', 'Second']);
  });
});

describe('PATCH /api/sheets/:id', () => {
  it('lets the owner rename the sheet for every member', async () => {
    const sheet = await create(owner, 'Budget');
    const viewer = await join(sheet, 'VIEWER');
    const response = await call(owner, 'PATCH', `/${sheet.id}`, { name: ' Plan ' });

    expect(response.status).toBe(200);
    const renamed = sheetSummarySchema.parse(await response.json());
    expect(renamed).toMatchObject({ id: sheet.id, name: 'Plan', role: 'OWNER' });
    expect(Date.parse(renamed.updatedAt)).toBeGreaterThan(Date.parse(sheet.updatedAt));
    expect(await list(viewer)).toEqual([{ ...renamed, role: 'VIEWER' }]);
  });

  it('rejects an empty name', async () => {
    const sheet = await create(owner, 'Budget');
    const response = await call(owner, 'PATCH', `/${sheet.id}`, { name: '' });

    expect(response.status).toBe(400);
    expect(await list(owner)).toEqual([sheet]);
  });
});

describe('DELETE /api/sheets/:id', () => {
  it('lets the owner delete the sheet for every member and keeps other sheets', async () => {
    const sheet = await create(owner, 'Budget');
    const other = await create(owner, 'Other');
    const editor = await join(sheet, 'EDITOR');
    const response = await call(owner, 'DELETE', `/${sheet.id}`);

    expect(response.status).toBe(204);
    expect(await list(owner)).toEqual([other]);
    expect(await list(editor)).toEqual([]);
    await expectError(await call(owner, 'DELETE', `/${sheet.id}`), 404, 'NOT_FOUND');
  });
});

describe('sheet permissions', () => {
  it.each(['EDITOR', 'VIEWER'] as const)('%s may not rename or delete', async (role) => {
    const sheet = await create(owner, 'Budget');
    const member = await join(sheet, role);

    await expectError(
      await call(member, 'PATCH', `/${sheet.id}`, { name: 'Mine' }),
      403,
      'FORBIDDEN',
    );
    await expectError(await call(member, 'DELETE', `/${sheet.id}`), 403, 'FORBIDDEN');
    expect(await list(owner)).toEqual([sheet]);
  });

  it('answers a non-member as if the sheet did not exist', async () => {
    const sheet = await create(owner, 'Budget');
    const stranger = await register();

    await expectError(
      await call(stranger, 'PATCH', `/${sheet.id}`, { name: 'Mine' }),
      404,
      'NOT_FOUND',
    );
    await expectError(await call(stranger, 'DELETE', `/${sheet.id}`), 404, 'NOT_FOUND');
    expect(await list(owner)).toEqual([sheet]);
  });

  it('requires an access token on every route', async () => {
    const sheet = await create(owner, 'Budget');
    const body = { name: 'Mine' };

    for (const response of [
      await send(`${url}/sheets`, 'GET'),
      await send(`${url}/sheets`, 'POST', { body }),
      await send(`${url}/sheets/${sheet.id}`, 'PATCH', { body }),
      await send(`${url}/sheets/${sheet.id}`, 'DELETE'),
    ]) {
      await expectError(response, 401, 'UNAUTHENTICATED');
    }
    expect(await list(owner)).toEqual([sheet]);
  });
});
