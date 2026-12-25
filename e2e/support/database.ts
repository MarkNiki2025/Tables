import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const BACKEND = fileURLToPath(new URL('../../backend', import.meta.url));
const NAME_PREFIX = 'gridly_e2e_';

export function newDatabaseUrl(serverUrl: string): string {
  return withDatabase(serverUrl, NAME_PREFIX + randomBytes(6).toString('hex'));
}

export function createDatabase(databaseUrl: string): void {
  runPrisma(databaseUrl, ['migrate', 'deploy']);
}

export function dropDatabase(databaseUrl: string): void {
  const name = new URL(databaseUrl).pathname.slice(1);
  if (!name.startsWith(NAME_PREFIX)) throw new Error(`${name} is not a browser test database.`);
  executeSql(
    withDatabase(databaseUrl, 'postgres'),
    `DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`,
  );
}

export function addEditor(databaseUrl: string, sheetId: string, userId: string): void {
  executeSql(
    databaseUrl,
    `INSERT INTO "SheetMember" ("sheetId", "userId", "role") VALUES ('${sheetId}', '${userId}', 'EDITOR')`,
  );
}

function withDatabase(serverUrl: string, name: string): string {
  const url = new URL(serverUrl);
  url.pathname = `/${name}`;
  return url.href;
}

function executeSql(databaseUrl: string, sql: string): void {
  runPrisma(databaseUrl, ['db', 'execute', '--stdin'], sql);
}

function runPrisma(databaseUrl: string, args: string[], input = ''): void {
  execFileSync('npx', ['prisma', ...args], {
    cwd: BACKEND,
    env: { ...process.env, DATABASE_URL: databaseUrl },
    input,
    stdio: ['pipe', 'ignore', 'inherit'],
  });
}
