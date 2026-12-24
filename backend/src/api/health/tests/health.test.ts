import { createServer, type AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { healthResponseSchema } from '@gridly/shared/contracts';
import { afterEach, describe, expect, it } from 'vitest';
import { startTestApp } from '../../../../test/app.js';

let app: INestApplication | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function requestHealth(env: Record<string, string> = {}): Promise<Response> {
  const started = await startTestApp({ env });
  app = started.app;
  return fetch(`${started.url}/health`);
}

async function findClosedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

describe('GET /api/health', () => {
  it('returns 200 when PostgreSQL answers', async () => {
    const response = await requestHealth();

    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({
      server: 'up',
      database: 'up',
    });
  });

  it('returns 503 in the same shape, without error details, when PostgreSQL is unreachable', async () => {
    const port = await findClosedPort();
    const response = await requestHealth({
      DATABASE_URL: `postgresql://user:secret@127.0.0.1:${port}/db`,
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ server: 'up', database: 'down' });
  });
});
