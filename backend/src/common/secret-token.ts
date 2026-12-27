import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
const HASH_ALGORITHM = 'sha256';

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashToken(token: string): string {
  return createHash(HASH_ALGORITHM).update(token).digest('hex');
}
