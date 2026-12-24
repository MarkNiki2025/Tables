import { describe, expect, it } from 'vitest';
import { requireTestDatabaseUrl } from './database.js';

const development = 'postgresql://user:secret@127.0.0.1:5432/gridly';

describe('requireTestDatabaseUrl', () => {
  it('returns the test database address', () => {
    const test = 'postgresql://user:secret@127.0.0.1:5432/gridly_test';
    expect(requireTestDatabaseUrl({ DATABASE_URL: development, TEST_DATABASE_URL: test })).toBe(
      test,
    );
  });

  it('refuses the development database, also when its address is written differently', () => {
    const sameDatabase = 'postgresql://user:secret@localhost:5432/gridly?schema=public';
    expect(() =>
      requireTestDatabaseUrl({ DATABASE_URL: development, TEST_DATABASE_URL: sameDatabase }),
    ).toThrow(/another database/);
  });

  it('refuses a missing address and an address without a database', () => {
    expect(() => requireTestDatabaseUrl({ DATABASE_URL: development })).toThrow(/missing/);
    expect(() =>
      requireTestDatabaseUrl({ TEST_DATABASE_URL: 'postgresql://user:secret@127.0.0.1:5432' }),
    ).toThrow(/must name a database/);
  });
});
