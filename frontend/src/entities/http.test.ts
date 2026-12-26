import { userSchema, type AuthResponse } from '@gridly/shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import {
  errorCodeOf,
  onSessionChange,
  publicRequest,
  refreshSession,
  request,
  setSession,
} from './http';
import {
  deferred,
  olena,
  reply,
  replyWithError,
  replyWithSession,
  stubServer,
  taras,
  type RecordedRequest,
} from '@/tests/testServer';

const expiredSession: AuthResponse = { accessToken: 'expired', expiresIn: 900, user: olena };

function profileFor(validToken: string) {
  return ({ authorization }: RecordedRequest) =>
    authorization === `Bearer ${validToken}`
      ? reply(userSchema, olena)
      : replyWithError({ code: 'UNAUTHENTICATED' });
}

function loadProfile() {
  return request('/auth/me', userSchema);
}

afterEach(() => {
  setSession(null);
});

describe('request', () => {
  it('sends the access token and a JSON body', async () => {
    setSession({ ...expiredSession, accessToken: 'valid' });
    const server = stubServer({ 'PATCH /api/auth/me': () => reply(userSchema, olena) });

    await request('/auth/me', userSchema, { method: 'PATCH', body: { locale: 'uk' } });

    expect(server.requests).toEqual([
      { route: 'PATCH /api/auth/me', body: { locale: 'uk' }, authorization: 'Bearer valid' },
    ]);
  });

  it('refreshes once and repeats the request once when the token expired', async () => {
    setSession(expiredSession);
    const server = stubServer({
      'GET /api/auth/me': profileFor('fresh'),
      'POST /api/auth/refresh': () => replyWithSession({ accessToken: 'fresh' }),
    });

    await expect(loadProfile()).resolves.toEqual(olena);

    expect(server.requests.map(({ route }) => route)).toEqual([
      'GET /api/auth/me',
      'POST /api/auth/refresh',
      'GET /api/auth/me',
    ]);
  });

  it('gives up when the repeated request is rejected too', async () => {
    setSession(expiredSession);
    const server = stubServer({
      'GET /api/auth/me': () => replyWithError({ code: 'UNAUTHENTICATED' }),
      'POST /api/auth/refresh': () => replyWithSession(),
    });

    await expect(loadProfile()).rejects.toMatchObject({ response: { code: 'UNAUTHENTICATED' } });

    expect(server.count('POST /api/auth/refresh')).toBe(1);
    expect(server.count('GET /api/auth/me')).toBe(2);
  });

  it('refreshes once for several requests rejected at the same time', async () => {
    setSession(expiredSession);
    const server = stubServer({
      'GET /api/auth/me': profileFor('fresh'),
      'POST /api/auth/refresh': () => replyWithSession({ accessToken: 'fresh' }),
    });

    await Promise.all([loadProfile(), loadProfile(), loadProfile()]);

    expect(server.count('POST /api/auth/refresh')).toBe(1);
  });

  it('reuses a token refreshed while the request was on its way', async () => {
    setSession(expiredSession);
    const late = deferred<Response>();
    const answers = [late.promise, Promise.resolve(reply(userSchema, olena))];
    const server = stubServer({
      'GET /api/auth/me': () => answers.shift() ?? Promise.reject(new Error('Too many requests')),
    });

    const profile = loadProfile();
    setSession({ ...expiredSession, accessToken: 'fresh' });
    late.resolve(replyWithError({ code: 'UNAUTHENTICATED' }));
    await profile;

    expect(server.count('POST /api/auth/refresh')).toBe(0);
    expect(server.requests.at(-1)?.authorization).toBe('Bearer fresh');
  });

  it('never repeats a request as another user who signed in from a second tab', async () => {
    setSession(expiredSession);
    const server = stubServer({
      'PATCH /api/auth/me': () => replyWithError({ code: 'UNAUTHENTICATED' }),
      'POST /api/auth/refresh': () => replyWithSession({ accessToken: 'taras-token', user: taras }),
    });

    await expect(
      request('/auth/me', userSchema, { method: 'PATCH', body: { locale: 'uk' } }),
    ).rejects.toMatchObject({ response: { code: 'UNAUTHENTICATED' } });

    expect(server.count('PATCH /api/auth/me')).toBe(1);
  });

  it('ends the session when the refresh token is invalid', async () => {
    setSession(expiredSession);
    const users: unknown[] = [];
    const stopListening = onSessionChange((user) => users.push(user));
    stubServer({
      'GET /api/auth/me': profileFor('fresh'),
      'POST /api/auth/refresh': () => replyWithError({ code: 'REFRESH_INVALID' }),
    });

    await expect(loadProfile()).rejects.toMatchObject({ response: { code: 'REFRESH_INVALID' } });

    expect(users).toEqual([null]);
    stopListening();
  });

  it('keeps the session when the refresh fails for another reason', async () => {
    setSession(expiredSession);
    const users: unknown[] = [];
    const stopListening = onSessionChange((user) => users.push(user));
    stubServer({
      'GET /api/auth/me': profileFor('fresh'),
      'POST /api/auth/refresh': () => replyWithError({ code: 'INTERNAL_ERROR' }),
    });

    await expect(loadProfile()).rejects.toMatchObject({ response: { code: 'INTERNAL_ERROR' } });

    expect(users).toEqual([]);
    stopListening();
  });
});

describe('refreshSession', () => {
  it('waits until another tab releases the session lock', async () => {
    const otherTab = deferred<void>();
    void navigator.locks.request('gridly-session', () => otherTab.promise);
    const server = stubServer({ 'POST /api/auth/refresh': () => replyWithSession() });

    const refresh = refreshSession();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.requests).toHaveLength(0);

    otherTab.resolve();
    await expect(refresh).resolves.toEqual(olena);
  });

  it('never writes the access token to browser storage', async () => {
    stubServer({ 'POST /api/auth/refresh': () => replyWithSession({ accessToken: 'secret' }) });

    await refreshSession();

    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain('secret');
    expect(document.cookie).not.toContain('secret');
  });
});

describe('publicRequest', () => {
  it('sends no access token and never refreshes', async () => {
    setSession(expiredSession);
    const server = stubServer({
      'GET /api/auth/me': () => replyWithError({ code: 'UNAUTHENTICATED' }),
    });

    await expect(publicRequest('/auth/me', userSchema)).rejects.toThrow();

    expect(server.requests).toEqual([
      { route: 'GET /api/auth/me', body: undefined, authorization: null },
    ]);
  });
});

describe('errorCodeOf', () => {
  it('returns the code sent by the server', async () => {
    stubServer({ 'GET /api/auth/me': () => replyWithError({ code: 'RATE_LIMITED' }) });

    const error: unknown = await publicRequest('/auth/me', userSchema).catch((e: unknown) => e);

    expect(errorCodeOf(error)).toBe('RATE_LIMITED');
  });

  it.each([
    ['the proxy answers without a JSON body', () => new Response('', { status: 500 })],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('reports an unavailable server when %s', async (_case, handler) => {
    stubServer({ 'GET /api/auth/me': handler });

    const error: unknown = await publicRequest('/auth/me', userSchema).catch((e: unknown) => e);

    expect(errorCodeOf(error)).toBe('SERVER_UNAVAILABLE');
  });
});
