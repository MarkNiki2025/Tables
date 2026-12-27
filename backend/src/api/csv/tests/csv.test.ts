import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import {
  CSV_FILE_BYTES_MAX,
  missedLogSchema,
  sheetContentSchema,
  sheetSummarySchema,
  versionContentSchema,
  versionsPageSchema,
  type CellContent,
  type SheetRole,
} from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { startTestApp } from '#test/app.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

type FileBody = Uint8Array<ArrayBuffer> | ReadableStream | string;

let app: INestApplication;
let prisma: PrismaService;
let url: string;
let olena: SignedIn;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
  prisma = app.get(PrismaService);
  olena = await register('Olena');
});

afterEach(async () => {
  await app.close();
});

async function register(name: string): Promise<SignedIn> {
  return readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount({ name }) }));
}

function postFile(body: FileBody, options = {}): Promise<Response> {
  const query = new URLSearchParams({
    name: 'Budget',
    fileName: 'budget.csv',
    encoding: 'utf-8',
    delimiter: 'semicolon',
    ...options,
  });
  return fetch(`${url}/sheets/import?${query.toString()}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${olena.accessToken}`, 'Content-Type': 'text/csv' },
    body,
    duplex: 'half',
  });
}

async function importFile(body: FileBody, options = {}): Promise<string> {
  const response = await postFile(body, options);
  expect(response.status).toBe(201);
  return sheetSummarySchema.parse(await response.json()).id;
}

async function get(path: string): Promise<unknown> {
  return (await send(`${url}/sheets${path}`, 'GET', { accessToken: olena.accessToken })).json();
}

async function cellsOf(sheetId: string): Promise<CellContent[]> {
  return sheetContentSchema.parse(await get(`/${sheetId}`)).cells;
}

function apply(sheetId: string, body: object): Promise<Response> {
  return send(`${url}/sheets/${sheetId}/operations`, 'POST', {
    accessToken: olena.accessToken,
    body: { operationId: randomUUID(), ...body },
  });
}

function exportFile(sheetId: string, user: SignedIn, locale = 'uk'): Promise<Response> {
  const { accessToken } = user;
  return send(`${url}/sheets/${sheetId}/export?locale=${locale}`, 'GET', { accessToken });
}

describe('CSV import', () => {
  it('reads Ukrainian letters in Windows-1251', async () => {
    const letters = Uint8Array.from([0xaf, 0xe6, 0xe0, 0x3b, 0xb2, 0xbf, 0xba, 0xb4]);
    const sheetId = await importFile(letters, { encoding: 'windows-1251' });

    expect(await cellsOf(sheetId)).toEqual([
      { row: 0, column: 0, content: 'Їжа' },
      { row: 0, column: 1, content: 'Іїєґ' },
    ]);
  });

  it.each([
    ['bytes of another encoding', Uint8Array.from([0x41, 0x0a, 0xff]), { code: 'CSV_NOT_TEXT' }],
    ['an open quote', 'a\n"b', { code: 'CSV_BROKEN_QUOTES', params: { line: 2 } }],
  ])('leaves no sheet after %s', async (_name, file, error) => {
    const response = await postFile(file);

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(error);
    expect(await get('')).toEqual([]);
  });

  it('refuses a name that the database cannot store', async () => {
    const response = await postFile('a', { fileName: 'budget\0.csv' });

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('refuses a file over the size limit, announced or not', async () => {
    const line = `${'a'.repeat(1_999)}\n`;
    const file = line.repeat(Math.ceil((CSV_FILE_BYTES_MAX + 1) / line.length));
    const announced = await postFile(file);
    const streamed = await postFile(new Blob([file]).stream());

    expect([announced.status, streamed.status]).toEqual([413, 413]);
    expect(await streamed.json()).toEqual({ code: 'CSV_TOO_LARGE' });
    expect(await get('')).toEqual([]);
  });

  it('keeps the import as version 1 through edits, old versions and a restore', async () => {
    const sheetId = await importFile('a;12,5\n\n=1+1');
    const imported = await cellsOf(sheetId);
    expect(imported).toEqual([
      { row: 0, column: 0, content: 'a' },
      { row: 0, column: 1, content: '12.5' },
      { row: 2, column: 0, content: "'=1+1" },
    ]);

    const edit = { type: 'SET_CONTENT', cells: [{ row: 2, column: 1, content: 'b' }] };
    await apply(sheetId, {
      baseVersion: 1,
      addressedAt: 1,
      change: { type: 'INSERT_ROWS', at: 0, count: 1 },
    });
    const edited = await apply(sheetId, { baseVersion: 0, addressedAt: 0, change: edit });
    expect(await edited.json()).toMatchObject({ version: 3, rejected: [] });

    const undone = await apply(sheetId, { change: { type: 'UNDO', version: 1 } });
    expect(undone.status).toBe(400);

    const old = versionContentSchema.parse(await get(`/${sheetId}/versions/1`));
    expect(old).toMatchObject({ sheet: { cells: imported }, changedCells: [] });
    const { versions } = versionsPageSchema.parse(await get(`/${sheetId}/versions`));
    expect(versions.at(-1)?.summary).toEqual({ type: 'IMPORT', fileName: 'budget.csv' });
    const missed = missedLogSchema.parse(await get(`/${sheetId}/operations?after=0`));
    expect(missed).toMatchObject({ version: 3, operations: [] });

    await apply(sheetId, { change: { type: 'RESTORE', version: 1 } });
    expect(await cellsOf(sheetId)).toEqual(imported);
  });
});

describe('CSV export', () => {
  it.each<[SheetRole | null, number]>([
    ['OWNER', 200],
    ['EDITOR', 200],
    ['VIEWER', 200],
    [null, 404],
  ])('answers an export by %s with %i', async (role, status) => {
    const sheetId = await importFile('a');
    const user = role === 'OWNER' ? olena : await register('Ivan');
    if (role && role !== 'OWNER') {
      await prisma.sheetMember.create({ data: { sheetId, userId: user.user.id, role } });
    }

    expect((await exportFile(sheetId, user)).status).toBe(status);
  });

  it('gives the same values after an export and a new import', async () => {
    const file = '=1+1;-5;12,5\r\n\r\n;"a;""b""\nc";\'=x\r\n-a;+380;@me';
    const sheetId = await importFile(file, { name: 'Їжа "1"/2' });
    await apply(sheetId, {
      baseVersion: 1,
      addressedAt: 1,
      change: {
        type: 'SET_CONTENT',
        cells: [
          { row: 0, column: 3, content: '=C1*2' },
          { row: 0, column: 4, content: '=1/0' },
          { row: 9, column: 9, content: '=IF(1=1,"","")' },
        ],
      },
    });

    const first = await exportFile(sheetId, olena);
    const disposition = first.headers.get('content-disposition');
    expect(disposition).toContain("filename*=UTF-8''%D0%87%D0%B6%D0%B0%20%221%22%2F2.csv");
    const bytes = new Uint8Array(await first.arrayBuffer());
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe(
      '\uFEFF\'=1+1;-5;12,5;25;#DIV/0!\r\n;;;;\r\n;"a;""b""\nc";\'=x;;\r\n\'-a;\'+380;\'@me;;\r\n',
    );

    const second = await exportFile(await importFile(bytes), olena);
    expect(new Uint8Array(await second.arrayBuffer())).toEqual(bytes);
  });

  it('ignores what Node reports from the worker in watch mode', async () => {
    const sheetId = await importFile('a');
    vi.stubEnv('WATCH_REPORT_DEPENDENCIES', '1');
    try {
      expect((await exportFile(sheetId, olena)).status).toBe(200);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('stops a slow sheet while other requests are answered', async () => {
    const sheetId = await importFile('1\n'.repeat(100_000));
    await prisma.$executeRaw`
      UPDATE "SheetRow" SET "cells" = "cells" || jsonb_build_object('1', jsonb_build_object(
        'content', '=SUM(A1:A' || (100000 - "position") || ')', 'contentVersion', 1))
      WHERE "sheetId" = ${sheetId}::uuid AND "position" < 5000`;

    let isExporting = true;
    const exported = exportFile(sheetId, olena).finally(() => (isExporting = false));
    let slowestMs = 0;
    while (isExporting) {
      const start = performance.now();
      await get('');
      slowestMs = Math.max(slowestMs, performance.now() - start);
    }

    const response = await exported;
    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({ code: 'EXPORT_TOO_SLOW' });
    expect(slowestMs).toBeLessThan(1_000);
  }, 30_000);
});
