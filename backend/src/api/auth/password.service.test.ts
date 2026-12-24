import { describe, expect, it } from 'vitest';
import { PasswordService } from './password.service.js';

const passwords = new PasswordService();

async function fastestOf(attempts: number, run: () => Promise<unknown>): Promise<number> {
  let fastest = Infinity;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const start = performance.now();
    await run();
    fastest = Math.min(fastest, performance.now() - start);
  }
  return fastest;
}

describe('PasswordService', () => {
  it('accepts the original password and rejects another one', async () => {
    const hash = await passwords.hash('correct horse');

    expect(await passwords.verify('correct horse', hash)).toBe(true);
    expect(await passwords.verify('Correct horse', hash)).toBe(false);
  });

  it('salts every hash and keeps the password out of it', async () => {
    const [first, second] = await Promise.all([
      passwords.hash('correct horse'),
      passwords.hash('correct horse'),
    ]);

    expect(first).not.toBe(second);
    expect(first).not.toContain('correct horse');
  });

  it('rejects a missing hash after doing the same work as for a real one', async () => {
    const hash = await passwords.hash('correct horse');
    const real = await fastestOf(3, () => passwords.verify('wrong', hash));
    const missing = await fastestOf(3, () => passwords.verify('wrong', null));

    expect(await passwords.verify('wrong', null)).toBe(false);
    expect(missing).toBeGreaterThan(real / 4);
  });
});
