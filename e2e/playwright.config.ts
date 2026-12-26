import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { readSettings } from './support/settings.ts';

const { databaseUrl, accessSecret, backendPort, frontendPort, serverLog } = readSettings();
const pathOf = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: `http://127.0.0.1:${frontendPort}`,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      name: 'backend',
      command: 'exec node dist/main.js > "$SERVER_LOG"',
      cwd: pathOf('../backend'),
      url: `http://127.0.0.1:${backendPort}/api/health`,
      env: {
        DATABASE_URL: databaseUrl,
        JWT_ACCESS_SECRET: accessSecret,
        PORT: String(backendPort),
        NODE_ENV: 'test',
        APP_URL: `http://127.0.0.1:${frontendPort}`,
        SMTP_USER: '',
        SMTP_PASS: '',
        SERVER_LOG: serverLog,
      },
    },
    {
      name: 'frontend',
      command: 'npx vite preview --config ../e2e/vite.config.ts',
      cwd: pathOf('../frontend'),
      url: `http://127.0.0.1:${frontendPort}`,
    },
  ],
});
