import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { RegisterRequest } from '@gridly/shared/contracts';
import { afterEach, beforeEach, expect } from 'vitest';
import { startTestApp } from './app.js';
import { newAccount, readSignedIn, send, type RequestOptions, type SignedIn } from './http.js';

export let app: INestApplication;

let url: string;

export function startAppForEachTest(): void {
  beforeEach(async () => {
    ({ app, url } = await startTestApp());
  });

  afterEach(async () => {
    await app.close();
  });
}

export function request(method: string, path: string, options?: RequestOptions): Promise<Response> {
  return send(`${url}/auth/${path}`, method, options);
}

export async function register(account: RegisterRequest = newAccount()): Promise<SignedIn> {
  return readSignedIn(await request('POST', 'register', { body: account }));
}

export function refresh(refreshToken?: string): Promise<Response> {
  return request('POST', 'refresh', refreshToken === undefined ? {} : { refreshToken });
}

export async function expectError(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ code });
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}
