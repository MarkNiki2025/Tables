import type { INestApplication } from '@nestjs/common';
import { afterEach, describe, expect, it } from 'vitest';
import { startTestApp, type TestAppOptions } from '../../../test/app.js';
import { createLogRecorder } from '../../../test/log-recorder.js';
import { newAccount, send } from '../../../test/http.js';

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(options?: TestAppOptions): Promise<string> {
  const started = await startTestApp(options);
  app = started.app;
  return started.url;
}

describe('error responses', () => {
  it('returns NOT_FOUND for an unknown path', async () => {
    const response = await send(`${await start()}/missing`, 'GET');

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ code: 'NOT_FOUND' });
  });

  it('returns VALIDATION_FAILED without fields for a body that is not JSON', async () => {
    const response = await fetch(`${await start()}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email":',
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: 'VALIDATION_FAILED', params: { fields: [] } });
  });

  it('returns VALIDATION_FAILED for a body that is too large', async () => {
    const response = await send(`${await start()}/auth/login`, 'POST', {
      body: { email: 'user@example.com', password: 'a'.repeat(200_000) },
    });

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ code: 'VALIDATION_FAILED', params: { fields: [] } });
  });

  it('hides an unexpected failure behind INTERNAL_ERROR and logs it without the request data', async () => {
    const logs = createLogRecorder();
    const url = await start({
      env: { DATABASE_URL: 'postgresql://user:db-secret@127.0.0.1:1/db' },
      logger: logs.logger,
    });
    const account = newAccount();
    const response = await send(`${url}/auth/register`, 'POST', { body: account });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ code: 'INTERNAL_ERROR' });
    expect(logs.errors()).not.toHaveLength(0);
    expect(logs.text()).not.toContain(account.password);
    expect(logs.text()).not.toContain(account.email);
    expect(logs.text()).not.toContain('db-secret');
  });
});
