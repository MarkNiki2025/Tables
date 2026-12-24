import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const COST = { N: 2 ** 15, r: 8, p: 3 };
const UNUSABLE_SALT = Buffer.alloc(SALT_LENGTH);

const storedHashSchema = z.tuple([
  z.literal('scrypt'),
  z.coerce.number().int().positive(),
  z.coerce.number().int().positive(),
  z.coerce.number().int().positive(),
  z.string().min(1),
  z.string().min(1),
]);

@Injectable()
export class PasswordService {
  async hash(password: string): Promise<string> {
    const salt = randomBytes(SALT_LENGTH);
    const key = await deriveKey(password, salt, COST);
    return [
      'scrypt',
      COST.N,
      COST.r,
      COST.p,
      salt.toString('base64url'),
      key.toString('base64url'),
    ].join('$');
  }

  async verify(password: string, storedHash: string | null): Promise<boolean> {
    if (storedHash === null) {
      await deriveKey(password, UNUSABLE_SALT, COST);
      return false;
    }
    const [, N, r, p, salt, key] = storedHashSchema.parse(storedHash.split('$'));
    const expected = Buffer.from(key, 'base64url');
    const actual = await deriveKey(password, Buffer.from(salt, 'base64url'), { N, r, p });
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}

function deriveKey(
  password: string,
  salt: Buffer,
  cost: Required<Pick<ScryptOptions, 'N' | 'r' | 'p'>>,
): Promise<Buffer> {
  const maxmem = 256 * cost.N * cost.r;
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, { ...cost, maxmem }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
