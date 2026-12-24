import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = { DATABASE_URL: 'postgresql://user:secret@127.0.0.1:5432/db', PORT: '3000' };

describe('parseEnv', () => {
  it('converts the port to a number and drops unrelated variables', () => {
    expect(parseEnv({ ...valid, HOME: '/home/user' })).toEqual({
      DATABASE_URL: valid.DATABASE_URL,
      PORT: 3000,
    });
  });

  it('names every invalid variable without printing its value', () => {
    const parse = () => parseEnv({ DATABASE_URL: 'mysql://user:secret@host/db', PORT: '70000' });

    expect(parse).toThrow(/DATABASE_URL[\s\S]*PORT/);
    expect(parse).not.toThrow(/secret/);
  });

  it('rejects an empty port instead of reading it as 0', () => {
    expect(() => parseEnv({ ...valid, PORT: '' })).toThrow(/PORT/);
  });
});
