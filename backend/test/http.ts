import { randomUUID } from 'node:crypto';
import {
  SHARE_TOKEN_HEADER,
  authResponseSchema,
  type AuthResponse,
  type RegisterRequest,
} from '@gridly/shared/contracts';

export interface RequestOptions {
  body?: unknown;
  accessToken?: string;
  refreshToken?: string;
  shareToken?: string;
}

export interface SignedIn extends AuthResponse {
  refreshToken: string;
}

export function send(url: string, method: string, options: RequestOptions = {}): Promise<Response> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (options.accessToken) headers.set('Authorization', `Bearer ${options.accessToken}`);
  if (options.refreshToken) headers.set('Cookie', `refreshToken=${options.refreshToken}`);
  if (options.shareToken) headers.set(SHARE_TOKEN_HEADER, options.shareToken);
  return fetch(url, {
    method,
    headers,
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
}

export function newAccount(overrides: Partial<RegisterRequest> = {}): RegisterRequest {
  return {
    email: `user-${randomUUID()}@example.com`,
    password: 'correct horse battery',
    name: 'Olena',
    locale: 'uk',
    ...overrides,
  };
}

export async function readSignedIn(response: Response): Promise<SignedIn> {
  return {
    ...authResponseSchema.parse(await response.json()),
    refreshToken: readRefreshCookie(response).value,
  };
}

export function readRefreshCookie(response: Response): { value: string; attributes: string[] } {
  const cookies = response.headers
    .getSetCookie()
    .filter((cookie) => cookie.startsWith('refreshToken='));
  const [cookie] = cookies;
  if (cookies.length !== 1 || cookie === undefined) {
    throw new Error(`Expected one refresh cookie, got ${cookies.length}`);
  }
  const [pair = '', ...attributes] = cookie.split('; ');
  return { value: pair.slice('refreshToken='.length), attributes };
}
