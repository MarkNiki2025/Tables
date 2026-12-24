import type { INestApplication } from '@nestjs/common';
import { sheetContentSchema, sheetListSchema } from '@gridly/shared/contracts';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { startTestApp } from '#test/app.js';
import { readSignedIn, send } from '#test/http.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { seedSheets, TEST_SHEETS } from './seed-sheets.js';
import { seedUsers, TEST_ACCOUNTS } from './seed-users.js';

let app: INestApplication;
let url: string;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
});

afterEach(async () => {
  await app.close();
});

it('gives each account its own sheet and a role in the other one, also when run again', async () => {
  const prisma = app.get(PrismaService);
  await prisma.sheet.deleteMany({ where: { id: { in: TEST_SHEETS.map(({ id }) => id) } } });
  await seedUsers(prisma);
  await seedSheets(prisma);
  await seedSheets(prisma);

  const roles = [];
  const contents = [];
  for (const { email, password } of TEST_ACCOUNTS) {
    const { accessToken } = await readSignedIn(
      await send(`${url}/auth/login`, 'POST', { body: { email, password } }),
    );
    const response = await send(`${url}/sheets`, 'GET', { accessToken });
    const sheets = sheetListSchema.parse(await response.json());
    roles.push(sheets.map((sheet) => sheet.role).sort());
    for (const { id } of sheets) {
      const content = await send(`${url}/sheets/${id}`, 'GET', { accessToken });
      contents.push(sheetContentSchema.parse(await content.json()));
    }
  }
  expect(roles).toEqual([
    ['OWNER', 'VIEWER'],
    ['EDITOR', 'OWNER'],
  ]);
  expect(contents).toHaveLength(4);
  for (const { version, cells } of contents) {
    expect(version).toBe(1);
    expect(cells).not.toEqual([]);
  }
});
