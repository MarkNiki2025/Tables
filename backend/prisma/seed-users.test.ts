import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { startTestApp } from '../test/app.js';
import { readSignedIn, send } from '../test/http.js';
import { PrismaService } from '../src/infra/prisma/prisma.service.js';
import { seedUsers, TEST_ACCOUNTS } from './seed-users.js';

let app: INestApplication;
let url: string;

beforeEach(async () => {
  ({ app, url } = await startTestApp());
});

afterEach(async () => {
  await app.close();
});

describe('seedUsers', () => {
  it('creates two accounts that can sign in, also when run again', async () => {
    const prisma = app.get(PrismaService);
    await seedUsers(prisma);
    await seedUsers(prisma);

    expect(TEST_ACCOUNTS).toHaveLength(2);
    for (const { password, ...profile } of TEST_ACCOUNTS) {
      const response = await send(`${url}/auth/login`, 'POST', {
        body: { email: profile.email, password },
      });
      expect((await readSignedIn(response)).user).toMatchObject(profile);
    }
  });
});
