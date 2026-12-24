import { JwtService } from '@nestjs/jwt';
import { userSchema } from '@gridly/shared/contracts';
import { describe, expect, it } from 'vitest';
import { app, expectError, register, request, startAppForEachTest } from '../../../../test/auth.js';
import { PrismaService } from '../../../infra/prisma/prisma.service.js';

startAppForEachTest();

describe('GET /api/auth/me', () => {
  it('returns the signed-in user', async () => {
    const { accessToken, user } = await register();
    const response = await request('GET', 'me', { accessToken });

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json())).toEqual(user);
  });

  it('rejects a missing, malformed, expired or foreign access token', async () => {
    const { user } = await register();
    const jwt = app.get(JwtService, { strict: false });
    const tokens = [
      undefined,
      'not-a-token',
      await jwt.signAsync({}, { subject: user.id, expiresIn: -1 }),
      await jwt.signAsync({}, { subject: user.id, secret: 'another-secret-of-enough-length-32' }),
      await jwt.signAsync({}, { subject: user.id, algorithm: 'HS512' }),
      await jwt.signAsync({}, { subject: 'not-a-uuid' }),
    ];

    for (const accessToken of tokens) {
      await expectError(
        await request('GET', 'me', accessToken === undefined ? {} : { accessToken }),
        401,
        'UNAUTHENTICATED',
      );
    }
  });

  it('rejects a valid token of a deleted user', async () => {
    const { accessToken, user } = await register();
    await app.get(PrismaService).user.delete({ where: { id: user.id } });

    await expectError(await request('GET', 'me', { accessToken }), 401, 'UNAUTHENTICATED');
    await expectError(
      await request('PATCH', 'me', { accessToken, body: { locale: 'en' } }),
      401,
      'UNAUTHENTICATED',
    );
  });
});

describe('PATCH /api/auth/me', () => {
  it('saves the language of the signed-in user only', async () => {
    const { accessToken, user } = await register();
    const other = await register();
    const response = await request('PATCH', 'me', { accessToken, body: { locale: 'en' } });

    expect(response.status).toBe(200);
    expect(userSchema.parse(await response.json())).toEqual({ ...user, locale: 'en' });
    expect(await (await request('GET', 'me', { accessToken })).json()).toEqual({
      ...user,
      locale: 'en',
    });
    expect(await (await request('GET', 'me', { accessToken: other.accessToken })).json()).toEqual(
      other.user,
    );
  });

  it('rejects an unknown language and fields that cannot be changed', async () => {
    const { accessToken } = await register();
    const response = await request('PATCH', 'me', { accessToken, body: { locale: 'fr' } });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_FAILED',
      params: { fields: [{ path: 'locale', code: 'INVALID_VALUE' }] },
    });
    expect(
      (
        await request('PATCH', 'me', {
          accessToken,
          body: { locale: 'en', email: 'other@example.com' },
        })
      ).status,
    ).toBe(400);
  });

  it('requires an access token', async () => {
    await expectError(
      await request('PATCH', 'me', { body: { locale: 'en' } }),
      401,
      'UNAUTHENTICATED',
    );
  });
});
