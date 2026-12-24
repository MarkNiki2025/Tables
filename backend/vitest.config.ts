import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import { requireTestDatabaseUrl } from './test/database.js';

const envFile = new URL('../.env', import.meta.url);
if (existsSync(envFile)) process.loadEnvFile(envFile);

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'prisma/**/*.test.ts', 'test/**/*.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    env: { DATABASE_URL: requireTestDatabaseUrl(process.env) },
  },
});
