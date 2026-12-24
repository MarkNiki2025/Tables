import {
  authResponseSchema,
  errorResponseSchema,
  type AuthResponse,
  type ErrorCode,
  type ErrorResponse,
  type User,
} from '@gridly/shared/contracts';

interface Schema<T> {
  parse(value: unknown): T;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH';
  body?: unknown;
  acceptedStatuses?: readonly number[];
}

type SessionListener = (user: User | null) => void;

const SESSION_LOCK = 'gridly-session';

let accessToken: string | null = null;
let pendingRefresh: Promise<User> | null = null;
const sessionListeners = new Set<SessionListener>();

export class ApiError extends Error {
  constructor(readonly response: ErrorResponse) {
    super(response.code);
  }
}

export function errorCodeOf(error: unknown): ErrorCode | 'SERVER_UNAVAILABLE' {
  return error instanceof ApiError ? error.response.code : 'SERVER_UNAVAILABLE';
}

export function onSessionChange(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function setSession(session: AuthResponse | null): void {
  accessToken = session?.accessToken ?? null;
  for (const listener of sessionListeners) listener(session?.user ?? null);
}

export function withSessionLock<T>(action: () => Promise<T>): Promise<T> {
  return navigator.locks.request(SESSION_LOCK, action);
}

export function refreshSession(): Promise<User> {
  pendingRefresh ??= withSessionLock(replaceTokens).finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

export function publicRequest<T>(
  path: string,
  schema: Schema<T>,
  options: RequestOptions = {},
): Promise<T> {
  return send(path, schema, options, null);
}

export async function request<T>(
  path: string,
  schema: Schema<T>,
  options: RequestOptions = {},
): Promise<T> {
  const usedToken = accessToken;
  try {
    return await send(path, schema, options, usedToken);
  } catch (error) {
    if (errorCodeOf(error) !== 'UNAUTHENTICATED') throw error;
    if (accessToken === usedToken) await refreshSession();
    return send(path, schema, options, accessToken);
  }
}

async function replaceTokens(): Promise<User> {
  try {
    const session = await publicRequest('/auth/refresh', authResponseSchema, { method: 'POST' });
    setSession(session);
    return session.user;
  } catch (error) {
    if (errorCodeOf(error) === 'REFRESH_INVALID') setSession(null);
    throw error;
  }
}

async function send<T>(
  path: string,
  schema: Schema<T>,
  { method = 'GET', body, acceptedStatuses = [] }: RequestOptions,
  token: string | null,
): Promise<T> {
  const headers = new Headers();
  if (token !== null) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new ApiError(errorResponseSchema.parse(await response.json()));
  }
  return schema.parse(response.status === 204 ? undefined : await response.json());
}
