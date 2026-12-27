import { Controller, Get, Module, type DynamicModule, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { SheetRole } from '@gridly/shared/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AccessModule } from '#internal/access/access.module.js';
import { CurrentSheetRole, RequireRole } from '#internal/access/utils/require-role.js';
import { AppModule } from '#app.module.js';
import { ErrorFilter } from '#common/filters/error.filter.js';
import { parseEnv } from '#infra/config/env.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import { newAccount, readSignedIn, send, type SignedIn } from '#test/http.js';

@Controller('probe/:id')
class ProbeController {
  @Get('viewer')
  @RequireRole('VIEWER')
  viewer(@CurrentSheetRole() role: SheetRole) {
    return { role };
  }

  @Get('editor')
  @RequireRole('EDITOR')
  editor(@CurrentSheetRole() role: SheetRole) {
    return { role };
  }

  @Get('owner')
  @RequireRole('OWNER')
  owner(@CurrentSheetRole() role: SheetRole) {
    return { role };
  }
}

@Module({})
class ProbeModule {
  static forRoot(): DynamicModule {
    const env = parseEnv({
      DATABASE_URL: process.env.DATABASE_URL,
      PORT: '3000',
      JWT_ACCESS_SECRET: 'test-secret-that-is-long-enough-for-hs256',
    });
    return {
      module: ProbeModule,
      imports: [AppModule.forRoot(env), AccessModule],
      controllers: [ProbeController],
    };
  }
}

let app: INestApplication;
let url: string;
let visitor: SignedIn;

beforeEach(async () => {
  app = await NestFactory.create(ProbeModule.forRoot(), { logger: false });
  app.useGlobalFilters(new ErrorFilter());
  await app.listen(0, '127.0.0.1');
  url = await app.getUrl();
  visitor = await readSignedIn(await send(`${url}/auth/register`, 'POST', { body: newAccount() }));
});

afterEach(async () => {
  await app.close();
});

async function sheetWith(role: SheetRole | null): Promise<string> {
  const members = role === null ? {} : { create: { userId: visitor.user.id, role } };
  const sheet = await app.get(PrismaService).sheet.create({ data: { name: 'Budget', members } });
  return sheet.id;
}

async function open(sheetId: string, lowest: string): Promise<unknown[]> {
  const { accessToken } = visitor;
  const response = await send(`${url}/probe/${sheetId}/${lowest}`, 'GET', { accessToken });
  return [response.status, await response.json()];
}

describe('sheet role check', () => {
  it.each([
    ['OWNER', ['viewer', 'editor', 'owner'], []],
    ['EDITOR', ['viewer', 'editor'], ['owner']],
    ['VIEWER', ['viewer'], ['editor', 'owner']],
  ] as const)('%s may use %j and not %j', async (role, allowed, denied) => {
    const sheetId = await sheetWith(role);

    for (const lowest of allowed) expect(await open(sheetId, lowest)).toEqual([200, { role }]);
    for (const lowest of denied) {
      expect(await open(sheetId, lowest)).toEqual([403, { code: 'FORBIDDEN' }]);
    }
  });

  it('answers a non-member as if the sheet did not exist', async () => {
    const notFound = [404, { code: 'NOT_FOUND' }];

    expect(await open(await sheetWith(null), 'viewer')).toEqual(notFound);
    expect(await open(crypto.randomUUID(), 'viewer')).toEqual(notFound);
    expect(await open('not-an-id', 'viewer')).toEqual(notFound);
  });

  it('requires a signed-in user', async () => {
    const response = await send(`${url}/probe/${await sheetWith('OWNER')}/viewer`, 'GET');

    expect(response.status).toBe(401);
  });
});
