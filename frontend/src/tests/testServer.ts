import {
  authResponseSchema,
  errorResponseSchema,
  type AuthResponse,
  type ErrorResponse,
  type User,
} from '@gridly/shared/contracts';
import { vi } from 'vitest';

export interface RecordedRequest {
  route: string;
  body: unknown;
  authorization: string | null;
}

type Handler = (request: RecordedRequest) => Response | Promise<Response>;

interface Schema {
  parse(value: unknown): unknown;
}

export const ERROR_STATUS: Record<ErrorResponse['code'], number> = {
  VALIDATION_FAILED: 400,
  INVALID_CREDENTIALS: 401,
  UNAUTHENTICATED: 401,
  REFRESH_INVALID: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  EMAIL_TAKEN: 409,
  FORMULA_SYNTAX: 400,
  FORMULA_TOO_LONG: 400,
  FORMULA_TOO_DEEP: 400,
  SHEET_OUTDATED: 409,
  SHEET_FULL: 422,
  CSV_NOT_TEXT: 400,
  CSV_TOO_LARGE: 413,
  CSV_TOO_MANY_ROWS: 400,
  CSV_TOO_MANY_COLUMNS: 400,
  CSV_TOO_MANY_CELLS: 400,
  CSV_CELL_TOO_LONG: 400,
  CSV_BROKEN_QUOTES: 400,
  EXPORT_TOO_SLOW: 422,
  VERSION_TOO_FAR: 409,
  INVITATION_INVALID: 404,
  INVITATION_OTHER_EMAIL: 403,
  ALREADY_MEMBER: 409,
  LINK_INVALID: 404,
  RATE_LIMITED: 429,
  INTERNAL_ERROR: 500,
};

export const olena: User = {
  id: '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11',
  email: 'olena@example.com',
  name: 'Олена',
  locale: 'uk',
};

export const taras: User = {
  id: '9c1f7d52-6f0e-4b0b-8a64-2f5f3b1f0c22',
  email: 'taras@example.com',
  name: 'Taras',
  locale: 'en',
};

export function reply(schema: Schema, body: unknown, status = 200): Response {
  return Response.json(schema.parse(body), { status });
}

export function replyWithError(error: ErrorResponse): Response {
  return reply(errorResponseSchema, error, ERROR_STATUS[error.code]);
}

export function replyWithSession(overrides: Partial<AuthResponse> = {}, status = 200): Response {
  const session = { accessToken: 'access-1', expiresIn: 900, user: olena, ...overrides };
  return reply(authResponseSchema, session, status);
}

export function stubServer(handlers: Record<string, Handler>) {
  const requests: RecordedRequest[] = [];

  vi.stubGlobal('fetch', async (path: string, init: RequestInit = {}) => {
    const request: RecordedRequest = {
      route: `${init.method ?? 'GET'} ${path}`,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
      authorization: new Headers(init.headers).get('Authorization'),
    };
    requests.push(request);

    const handler = handlers[request.route];
    if (!handler) throw new Error(`Unexpected request: ${request.route}`);
    return handler(request);
  });

  return {
    requests,
    last: (route: string) => requests.findLast((request) => request.route === route),
    count: (route: string) => requests.filter((request) => request.route === route).length,
  };
}

export function deferred<T = void>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}
