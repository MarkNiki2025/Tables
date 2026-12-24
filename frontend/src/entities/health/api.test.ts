import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchHealth } from './api';

function respondWith(body: string, status: number) {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(body, { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchHealth', () => {
  it('treats 503 with a valid body as an answer, not as a failure', async () => {
    respondWith('{"server":"up","database":"down"}', 503);

    await expect(fetchHealth()).resolves.toEqual({ server: 'up', database: 'down' });
  });

  it('fails when the proxy answers because the server is unreachable', async () => {
    respondWith('', 500);

    await expect(fetchHealth()).rejects.toThrow();
  });
});
