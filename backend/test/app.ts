import type { INestApplication, LoggerService } from '@nestjs/common';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/infra/config/env.js';

export interface TestApp {
  app: INestApplication;
  url: string;
}

export interface TestAppOptions {
  env?: Record<string, string>;
  logger?: LoggerService;
}

export async function startTestApp(options: TestAppOptions = {}): Promise<TestApp> {
  const env = parseEnv({
    DATABASE_URL: process.env.DATABASE_URL,
    PORT: '3000',
    JWT_ACCESS_SECRET: 'test-secret-that-is-long-enough-for-hs256',
    ...options.env,
  });
  const app = await createApp(env, { logger: options.logger ?? false });
  await app.listen(0, '127.0.0.1');
  return { app, url: `${await app.getUrl()}/api` };
}
