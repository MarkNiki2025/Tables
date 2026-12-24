import { describe, expect, it } from 'vitest';
import { startTestApp } from '../../../../test/app.js';
import {
  app,
  expectError,
  register,
  request,
  sha256,
  startAppForEachTest,
} from '../../../../test/auth.js';
import { newAccount, readRefreshCookie, readSignedIn, send } from '../../../../test/http.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

const THIRTY_DAYS_IN_SECONDS = 30 * 24 * 60 * 60;

startAppForEachTest();

describe('POST /api/auth/register', () => {
  it('creates the account and signs the person in', async () => {
    const account = newAccount();
    const response = await request('POST', 'register', { body: account });
    const cookie = readRefreshCookie(response);
    const signedIn = await readSignedIn(response);

    expect(response.status).toBe(201);
    expect(signedIn).toMatchObject({
      expiresIn: 900,
      user: { email: account.email, name: 'Olena', locale: 'uk' },
    });
    expect(cookie.attributes).toEqual(
      expect.arrayContaining([
        `Max-Age=${THIRTY_DAYS_IN_SECONDS}`,
        'Path=/api/auth',
        'HttpOnly',
        'SameSite=Strict',
      ]),
    );
    expect(cookie.attributes).not.toContain('Secure');
  });

  it('marks the cookie Secure in production', async () => {
    const production = await startTestApp({ env: { NODE_ENV: 'production' } });
    try {
      const response = await send(`${production.url}/auth/register`, 'POST', {
        body: newAccount(),
      });
      expect(readRefreshCookie(response).attributes).toContain('Secure');
    } finally {
      await production.app.close();
    }
  });

  it('stores only hashes of the password and the refresh token', async () => {
    const account = newAccount();
    const { user, refreshToken } = await register(account);
    const stored = await app.get(PrismaService).user.findUniqueOrThrow({
      where: { id: user.id },
      include: { refreshTokens: true },
    });

    expect(stored.passwordHash).not.toContain(account.password);
    expect(stored.refreshTokens.map((token) => token.tokenHash)).toEqual([sha256(refreshToken)]);
    expect(Buffer.from(refreshToken, 'base64url')).toHaveLength(32);
  });

  it('lists every invalid field', async () => {
    const response = await request('POST', 'register', {
      body: { email: 'nobody', password: 'short', name: ' ', locale: 'fr' },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_FAILED',
      params: {
        fields: [
          { path: 'email', code: 'INVALID_EMAIL' },
          { path: 'password', code: 'TOO_SHORT' },
          { path: 'name', code: 'REQUIRED' },
          { path: 'locale', code: 'INVALID_VALUE' },
        ],
      },
    });
  });

  it('rejects a taken email in any letter case', async () => {
    const account = newAccount();
    await register(account);
    const response = await request('POST', 'register', {
      body: { ...account, email: account.email.toUpperCase() },
    });

    await expectError(response, 409, 'EMAIL_TAKEN');
  });

  it('accepts only one of two simultaneous registrations with one email', async () => {
    const account = newAccount();
    const responses = await Promise.all([
      request('POST', 'register', { body: account }),
      request('POST', 'register', { body: account }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it('allows 10 requests a minute from one address', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await request('POST', 'register', { body: {} })).status).toBe(400);
    }

    await expectError(await request('POST', 'register', { body: {} }), 429, 'RATE_LIMITED');
  });
});
