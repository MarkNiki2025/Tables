import { setTimeout } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import {
  app,
  expectError,
  refresh,
  register,
  request,
  sha256,
  startAppForEachTest,
} from '../../../../test/auth.js';
import { readRefreshCookie, readSignedIn } from '../../../../test/http.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

const LOGOUT_REACHES_LOCK_MS = 300;

startAppForEachTest();

describe('POST /api/auth/logout', () => {
  it('revokes the family and clears the cookie', async () => {
    const registered = await register();
    const refreshed = await readSignedIn(await refresh(registered.refreshToken));
    const response = await request('POST', 'logout', { refreshToken: refreshed.refreshToken });
    const cookie = readRefreshCookie(response);

    expect(response.status).toBe(204);
    expect(cookie.value).toBe('');
    expect(cookie.attributes).toEqual(
      expect.arrayContaining(['Path=/api/auth', 'Expires=Thu, 01 Jan 1970 00:00:00 GMT']),
    );
    await expectError(await refresh(refreshed.refreshToken), 401, 'REFRESH_INVALID');
  });

  it('leaves no usable token when it runs at the same time as a refresh', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { user, refreshToken } = await register();
      await Promise.all([refresh(refreshToken), request('POST', 'logout', { refreshToken })]);

      const usable = await app.get(PrismaService).refreshToken.count({
        where: { userId: user.id, revokedAt: null },
      });
      expect(usable).toBe(0);
    }
  });

  it('revokes a token that an unfinished refresh adds to the family', async () => {
    const { user, refreshToken } = await register();
    const prisma = app.get(PrismaService);
    let logout: Promise<Response> | undefined;

    await prisma.$transaction(async (transaction) => {
      const current = await transaction.refreshToken.update({
        where: { tokenHash: sha256(refreshToken) },
        data: { replacedAt: new Date() },
      });
      logout = request('POST', 'logout', { refreshToken });
      await setTimeout(LOGOUT_REACHES_LOCK_MS);
      await transaction.refreshToken.create({
        data: {
          userId: user.id,
          familyId: current.familyId,
          tokenHash: sha256(`next-${refreshToken}`),
          expiresAt: current.expiresAt,
        },
      });
    });

    expect((await logout)?.status).toBe(204);
    expect(await prisma.refreshToken.count({ where: { userId: user.id, revokedAt: null } })).toBe(
      0,
    );
  });

  it('succeeds without a cookie', async () => {
    expect((await request('POST', 'logout')).status).toBe(204);
  });
});
