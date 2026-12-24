import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { requireTestDatabaseUrl } from './database.js';

export default function migrateTestDatabase(): void {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    env: { ...process.env, DATABASE_URL: requireTestDatabaseUrl(process.env) },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
}
