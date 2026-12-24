import type { INestApplication } from '@nestjs/common';
import { sheetListSchema } from '@gridly/shared/contracts';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { startTestApp } from '#test/app.js';
import { readSignedIn, send } from '#test/http.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { seedSheets } from './seed-sheets.js';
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
  await seedUsers(prisma);
  await seedSheets(prisma);
  await seedSheets(prisma);

  const roles = [];
  for (const { email, password } of TEST_ACCOUNTS) {
    const { accessToken } = await readSignedIn(
      await send(`${url}/auth/login`, 'POST', { body: { email, password } }),
    );
    const response = await send(`${url}/sheets`, 'GET', { accessToken });
    roles.push(
      sheetListSchema
        .parse(await response.json())
        .map((sheet) => sheet.role)
        .sort(),
    );
  }
  expect(roles).toEqual([
    ['OWNER', 'VIEWER'],
    ['EDITOR', 'OWNER'],
  ]);
});
