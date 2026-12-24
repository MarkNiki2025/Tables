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
import { readSignedIn } from '../../../../test/http.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

startAppForEachTest();

describe('POST /api/auth/refresh', () => {
  it('replaces the refresh token and returns a working access token', async () => {
    const registered = await register();
    const response = await refresh(registered.refreshToken);
    const refreshed = await readSignedIn(response);

    expect(response.status).toBe(200);
    expect(refreshed.user).toEqual(registered.user);
    expect(refreshed.refreshToken).not.toBe(registered.refreshToken);
    expect((await request('GET', 'me', { accessToken: refreshed.accessToken })).status).toBe(200);
    expect((await refresh(refreshed.refreshToken)).status).toBe(200);
  });

  it('revokes the whole family when a replaced token is used again', async () => {
    const registered = await register();
    const refreshed = await readSignedIn(await refresh(registered.refreshToken));

    await expectError(await refresh(registered.refreshToken), 401, 'REFRESH_INVALID');
    await expectError(await refresh(refreshed.refreshToken), 401, 'REFRESH_INVALID');
  });

  it('lets at most one of two simultaneous refreshes succeed and then revokes the family', async () => {
    for (let round = 0; round < 5; round += 1) {
      const registered = await register();
      const responses = await Promise.all([
        refresh(registered.refreshToken),
        refresh(registered.refreshToken),
      ]);
      const succeeded = responses.filter((response) => response.status === 200);

      expect(succeeded.length).toBeLessThanOrEqual(1);
      for (const response of succeeded) {
        const { refreshToken } = await readSignedIn(response);
        await expectError(await refresh(refreshToken), 401, 'REFRESH_INVALID');
      }
    }
  });

  it('rejects an expired token', async () => {
    const { refreshToken } = await register();
    await app.get(PrismaService).refreshToken.update({
      where: { tokenHash: sha256(refreshToken) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    await expectError(await refresh(refreshToken), 401, 'REFRESH_INVALID');
  });

  it('rejects a missing and an unknown token', async () => {
    await expectError(await refresh(), 401, 'REFRESH_INVALID');
    await expectError(await refresh('unknown'), 401, 'REFRESH_INVALID');
  });
});
