import {
  authResponseSchema,
  userSchema,
  type LoginRequest,
  type RegisterRequest,
  type UpdateProfileRequest,
  type User,
} from '@gridly/shared/contracts';
import {
  errorCodeOf,
  publicRequest,
  refreshSession,
  request,
  setSession,
  withSessionLock,
} from '@entities/http';

const noContentSchema = { parse: () => undefined };

export async function restoreSession(): Promise<User | null> {
  try {
    return await refreshSession();
  } catch (error) {
    if (errorCodeOf(error) === 'REFRESH_INVALID') return null;
    throw error;
  }
}

export function login(credentials: LoginRequest): Promise<User> {
  return openSession('/auth/login', credentials);
}

export function register(registration: RegisterRequest): Promise<User> {
  return openSession('/auth/register', registration);
}

export function logout(): Promise<void> {
  return withSessionLock(async () => {
    await publicRequest('/auth/logout', noContentSchema, { method: 'POST' });
    setSession(null);
  });
}

export function updateProfile(changes: UpdateProfileRequest): Promise<User> {
  return request('/auth/me', userSchema, { method: 'PATCH', body: changes });
}

function openSession(path: string, body: LoginRequest | RegisterRequest): Promise<User> {
  return withSessionLock(async () => {
    const session = await publicRequest(path, authResponseSchema, { method: 'POST', body });
    setSession(session);
    return session.user;
  });
}
