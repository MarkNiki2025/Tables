import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase, dropDatabase, newDatabaseUrl } from './support/database.ts';
import { findFreePorts } from './support/ports.ts';
import { settingsToEnv, type Settings } from './support/settings.ts';

const envFile = fileURLToPath(new URL('../docker/.env', import.meta.url));

async function newSettings(): Promise<Settings> {
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  const serverUrl = process.env.TEST_DATABASE_URL;
  if (!serverUrl)
    throw new Error('TEST_DATABASE_URL is missing. Copy it from docker/.env.example.');
  const [backendPort = 0, frontendPort = 0] = await findFreePorts(2);
  return {
    databaseUrl: newDatabaseUrl(serverUrl),
    accessSecret: randomBytes(48).toString('base64'),
    backendPort,
    frontendPort,
    serverLog: join(tmpdir(), `gridly-e2e-${backendPort}.log`),
  };
}

async function runPlaywright(settings: Settings): Promise<number> {
  const config = fileURLToPath(new URL('./playwright.config.ts', import.meta.url));
  const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
  const args = [cli, 'test', '--config', config, ...process.argv.slice(2)];
  const playwright = spawn(process.execPath, args, {
    env: { ...process.env, ...settingsToEnv(settings) },
    stdio: 'inherit',
  });
  process.on('SIGTERM', () => playwright.kill('SIGINT'));
  const [exitCode] = (await once(playwright, 'exit')) as [number | null];
  return exitCode ?? 1;
}

function keepRunningUntilCleanup(): void {
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => undefined);
}

const settings = await newSettings();
keepRunningUntilCleanup();
try {
  createDatabase(settings.databaseUrl);
  process.exitCode = await runPlaywright(settings);
} finally {
  dropDatabase(settings.databaseUrl);
  rmSync(settings.serverLog, { force: true });
}
