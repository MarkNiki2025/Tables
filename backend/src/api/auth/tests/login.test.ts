import { describe, expect, it, vi } from 'vitest';
import {
  expectError,
  refresh,
  register,
  request,
  startAppForEachTest,
} from '../../../../test/auth.js';
import { newAccount, readSignedIn } from '../../../../test/http.js';
import { verifyPassword } from '../utils/password.js';

vi.mock('../utils/password.js', { spy: true });

startAppForEachTest();

describe('POST /api/auth/login', () => {
  it('signs in and starts a separate token family', async () => {
    const account = newAccount();
    const registered = await register(account);
    const response = await request('POST', 'login', {
      body: { email: ` ${account.email.toUpperCase()} `, password: account.password },
    });
    const signedIn = await readSignedIn(response);

    expect(response.status).toBe(200);
    expect(signedIn.user).toEqual(registered.user);

    await request('POST', 'logout', { refreshToken: signedIn.refreshToken });
    expect((await refresh(registered.refreshToken)).status).toBe(200);
  });

  it('answers the same for an unknown email and a wrong password, and hashes in both cases', async () => {
    const account = newAccount();
    await register(account);
    const verify = vi.mocked(verifyPassword).mockClear();

    await expectError(
      await request('POST', 'login', { body: { email: account.email, password: 'wrong' } }),
      401,
      'INVALID_CREDENTIALS',
    );
    await expectError(
      await request('POST', 'login', { body: { email: newAccount().email, password: 'wrong' } }),
      401,
      'INVALID_CREDENTIALS',
    );
    expect(verify).toHaveBeenCalledTimes(2);
  });

  it('rejects a missing password as a field error', async () => {
    const response = await request('POST', 'login', { body: { email: 'user@example.com' } });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      code: 'VALIDATION_FAILED',
      params: { fields: [{ path: 'password', code: 'REQUIRED' }] },
    });
  });

  it('allows 10 requests a minute from one address', async () => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await request('POST', 'login', { body: {} })).status).toBe(400);
    }

    await expectError(await request('POST', 'login', { body: {} }), 429, 'RATE_LIMITED');
  });
});
