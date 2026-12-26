import { describe, expect, it } from 'vitest';
import { parseEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://user:secret@127.0.0.1:5432/db',
  PORT: '3000',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
};

describe('parseEnv', () => {
  it('converts the port to a number and drops unrelated variables', () => {
    expect(parseEnv({ ...valid, HOME: '/home/user' })).toEqual({
      ...valid,
      PORT: 3000,
      TRUSTED_PROXY_HOPS: 0,
      NODE_ENV: 'development',
      APP_URL: 'http://localhost:5173',
    });
  });

  it('treats empty mail settings and an empty address as not set', () => {
    const empty = { APP_URL: '', SMTP_USER: '', SMTP_PASS: '', MAIL_FROM: '' };
    expect(parseEnv({ ...valid, ...empty })).toEqual(parseEnv(valid));
  });

  it('names every invalid variable without printing its value', () => {
    const parse = () =>
      parseEnv({
        DATABASE_URL: 'mysql://user:secret@host/db',
        PORT: '70000',
        JWT_ACCESS_SECRET: 'short-secret',
      });

    expect(parse).toThrow(/DATABASE_URL[\s\S]*PORT[\s\S]*JWT_ACCESS_SECRET/);
    expect(parse).not.toThrow(/user:secret|short-secret/);
  });

  it('rejects an empty port instead of reading it as 0', () => {
    expect(() => parseEnv({ ...valid, PORT: '' })).toThrow(/PORT/);
  });

  it('requires an access token secret of at least 32 characters', () => {
    expect(() => parseEnv({ ...valid, JWT_ACCESS_SECRET: undefined })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => parseEnv({ ...valid, JWT_ACCESS_SECRET: 'a'.repeat(31) })).toThrow(
      /JWT_ACCESS_SECRET/,
    );
  });

  it('rejects an unknown NODE_ENV instead of silently treating it as development', () => {
    expect(parseEnv({ ...valid, NODE_ENV: 'production' }).NODE_ENV).toBe('production');
    expect(() => parseEnv({ ...valid, NODE_ENV: 'prod' })).toThrow(/NODE_ENV/);
  });
});
