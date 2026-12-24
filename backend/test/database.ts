export function requireTestDatabaseUrl(env: Record<string, string | undefined>): string {
  const testUrl = env.TEST_DATABASE_URL;
  if (!testUrl) throw new Error('TEST_DATABASE_URL is missing. Copy it from docker/.env.example.');
  if (databaseName(testUrl) === '') throw new Error('TEST_DATABASE_URL must name a database.');
  if (env.DATABASE_URL && databaseName(testUrl) === databaseName(env.DATABASE_URL)) {
    throw new Error('TEST_DATABASE_URL must name another database than DATABASE_URL.');
  }
  return testUrl;
}

function databaseName(url: string): string {
  return new URL(url).pathname.slice(1);
}
