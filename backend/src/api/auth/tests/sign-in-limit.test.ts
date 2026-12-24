import type { INestApplication } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { startTestApp } from '#test/app.js';

const ATTEMPTS_PER_MINUTE = 10;

let app: INestApplication;

async function start(env: Record<string, string>): Promise<(address: string) => Promise<number>> {
  const started = await startTestApp({ env });
  app = started.app;
  return async (address) => {
    const response = await fetch(`${started.url}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
      body: '{}',
    });
    return response.status;
  };
}

afterEach(async () => {
  await app.close();
});

describe('sign-in attempt limit', () => {
  it('counts visitors behind a trusted proxy separately', async () => {
    const signInFrom = await start({ TRUSTED_PROXY_HOPS: '1' });

    for (let attempt = 0; attempt < ATTEMPTS_PER_MINUTE; attempt += 1) {
      expect(await signInFrom('203.0.113.1')).toBe(400);
    }

    expect(await signInFrom('203.0.113.1')).toBe(429);
    expect(await signInFrom('198.51.100.7, 203.0.113.1')).toBe(429);
    expect(await signInFrom('203.0.113.2')).toBe(400);
  });

  it('ignores a forwarded address when no proxy is trusted', async () => {
    const signInFrom = await start({});

    for (let attempt = 0; attempt < ATTEMPTS_PER_MINUTE; attempt += 1) {
      expect(await signInFrom(`203.0.113.${attempt}`)).toBe(400);
    }

    expect(await signInFrom('203.0.113.99')).toBe(429);
  });
});
