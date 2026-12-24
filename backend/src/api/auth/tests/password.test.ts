import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '#api/auth/utils/password.js';

async function fastestOf(attempts: number, run: () => Promise<unknown>): Promise<number> {
  let fastest = Infinity;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const start = performance.now();
    await run();
    fastest = Math.min(fastest, performance.now() - start);
  }
  return fastest;
}

describe('password hashing', () => {
  it('accepts the original password and rejects another one', async () => {
    const hash = await hashPassword('correct horse');

    expect(await verifyPassword('correct horse', hash)).toBe(true);
    expect(await verifyPassword('Correct horse', hash)).toBe(false);
  });

  it('salts every hash and keeps the password out of it', async () => {
    const [first, second] = await Promise.all([
      hashPassword('correct horse'),
      hashPassword('correct horse'),
    ]);

    expect(first).not.toBe(second);
    expect(first).not.toContain('correct horse');
  });

  it('rejects a missing hash after doing the same work as for a real one', async () => {
    const hash = await hashPassword('correct horse');
    const real = await fastestOf(3, () => verifyPassword('wrong', hash));
    const missing = await fastestOf(3, () => verifyPassword('wrong', null));

    expect(await verifyPassword('wrong', null)).toBe(false);
    expect(missing).toBeGreaterThan(real / 4);
  });
});
