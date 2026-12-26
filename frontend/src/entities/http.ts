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
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  file?: Blob;
  statusErrors?: Partial<Record<number, ErrorResponse>>;
  acceptedStatuses?: readonly number[];
}

type SessionListener = (user: User | null) => void;

export const noContentSchema = { parse: () => undefined };

const SESSION_LOCK = 'gridly-session';

let current: AuthResponse | null = null;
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

export function errorParamsOf(error: unknown): { line?: number } {
  if (!(error instanceof ApiError) || !('params' in error.response)) return {};
  const { params } = error.response;
  return 'line' in params ? { line: params.line } : {};
}

export function onSessionChange(listener: SessionListener): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function setSession(session: AuthResponse | null): void {
  current = session;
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
  return send(path, parsedBy(schema), options, null);
}

export function request<T>(
  path: string,
  schema: Schema<T>,
  options: RequestOptions = {},
): Promise<T> {
  return authorized(path, parsedBy(schema), options);
}

export function requestFile(path: string): Promise<Blob> {
  return authorized(path, (response) => response.blob(), {});
}

async function authorized<T>(
  path: string,
  read: (response: Response) => Promise<T>,
  options: RequestOptions,
): Promise<T> {
  const used = current;
  try {
    return await send(path, read, options, used?.accessToken ?? null);
  } catch (error) {
    if (errorCodeOf(error) !== 'UNAUTHENTICATED') throw error;
    if (current === used) await refreshSession();
    if (used && current?.user.id !== used.user.id) throw error;
    return send(path, read, options, current?.accessToken ?? null);
  }
}

function parsedBy<T>(schema: Schema<T>) {
  return async (response: Response): Promise<T> =>
    schema.parse(response.status === 204 ? undefined : await response.json());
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
  read: (response: Response) => Promise<T>,
  {
    method = 'GET',
    body,
    file,
    headers: given,
    statusErrors = {},
    acceptedStatuses = [],
  }: RequestOptions,
  token: string | null,
): Promise<T> {
  const headers = new Headers(given);
  if (token !== null) headers.set('Authorization', `Bearer ${token}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (file !== undefined) headers.set('Content-Type', 'text/csv');

  const response = await fetch(`/api${path}`, {
    method,
    headers,
    body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
  });

  if (!response.ok && !acceptedStatuses.includes(response.status)) {
    throw new ApiError(
      statusErrors[response.status] ?? errorResponseSchema.parse(await response.json()),
    );
  }
  return read(response);
}

export function currentAccessToken(): string | null {
  return current?.accessToken ?? null;
}
