import { userSchema } from '@gridly/shared/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deferred,
  olena,
  reply,
  replyWithError,
  replyWithSession,
  stubServer,
  taras,
} from '@/tests/testServer';
import { request, setSession } from '@entities/http';
import {
  connectSession,
  useLogin,
  useLogout,
  useRegister,
  useSession,
  useUpdateProfile,
} from './hooks/useUser';

let disconnect = () => {};

function renderUser() {
  const queryClient = new QueryClient();
  disconnect = connectSession(queryClient);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return renderHook(
    () => ({
      session: useSession(),
      login: useLogin(),
      register: useRegister(),
      logout: useLogout(),
      updateProfile: useUpdateProfile(),
    }),
    { wrapper },
  );
}

const signedOut = () => replyWithError({ code: 'REFRESH_INVALID' });
const signedIn = () => replyWithSession();

afterEach(() => {
  disconnect();
  setSession(null);
});

describe('session', () => {
  it('is restored from the refresh cookie', async () => {
    stubServer({ 'POST /api/auth/refresh': signedIn });
    const { result } = renderUser();

    await waitFor(() => expect(result.current.session.data).toEqual(olena));
  });

  it('is empty when there is nothing to restore', async () => {
    stubServer({ 'POST /api/auth/refresh': signedOut });
    const { result } = renderUser();

    await waitFor(() => expect(result.current.session.data).toBeNull());
  });

  it('reports a failure when the server cannot answer', async () => {
    stubServer({ 'POST /api/auth/refresh': () => replyWithError({ code: 'INTERNAL_ERROR' }) });
    const { result } = renderUser();

    await waitFor(() => expect(result.current.session.isError).toBe(true));
  });

  it('ends when a later refresh is rejected', async () => {
    const answers = [signedIn(), signedOut()];
    stubServer({
      'POST /api/auth/refresh': () => answers.shift() ?? signedOut(),
      'GET /api/auth/me': () => replyWithError({ code: 'UNAUTHENTICATED' }),
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toEqual(olena));

    await act(() => request('/auth/me', userSchema).catch(() => undefined));

    await waitFor(() => expect(result.current.session.data).toBeNull());
  });
});

describe('data loaded for a user', () => {
  function loadDataAsOlena() {
    const queryClient = new QueryClient();
    disconnect = connectSession(queryClient);
    setSession({ accessToken: 'olena-token', expiresIn: 900, user: olena });
    queryClient.setQueryData(['private'], 'for Olena');
    return () => queryClient.getQueryData(['private']);
  }

  it('is forgotten after sign-out', () => {
    const readData = loadDataAsOlena();
    setSession(null);

    expect(readData()).toBeUndefined();
  });

  it('is forgotten when another user takes over the session', () => {
    const readData = loadDataAsOlena();
    setSession({ accessToken: 'taras-token', expiresIn: 900, user: taras });

    expect(readData()).toBeUndefined();
  });

  it('is kept when the same user gets a new token', () => {
    const readData = loadDataAsOlena();
    setSession({ accessToken: 'new-token', expiresIn: 900, user: olena });

    expect(readData()).toBe('for Olena');
  });
});

describe('sign-in and sign-out', () => {
  it('login opens the session', async () => {
    const server = stubServer({
      'POST /api/auth/refresh': signedOut,
      'POST /api/auth/login': signedIn,
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toBeNull());

    const credentials = { email: olena.email, password: 'long enough' };
    await act(() => result.current.login.mutateAsync(credentials));

    await waitFor(() => expect(result.current.session.data).toEqual(olena));
    expect(server.requests.at(-1)?.body).toEqual(credentials);
  });

  it('register opens the session', async () => {
    stubServer({
      'POST /api/auth/refresh': signedOut,
      'POST /api/auth/register': () => replyWithSession({}, 201),
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toBeNull());

    await act(() =>
      result.current.register.mutateAsync({
        email: olena.email,
        password: 'long enough',
        name: olena.name,
        locale: 'uk',
      }),
    );

    await waitFor(() => expect(result.current.session.data).toEqual(olena));
  });

  it('logout closes the session and forgets the access token', async () => {
    const server = stubServer({
      'POST /api/auth/refresh': signedIn,
      'POST /api/auth/logout': () => new Response(null, { status: 204 }),
      'GET /api/auth/me': () => reply(userSchema, olena),
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toEqual(olena));

    await act(() => result.current.logout.mutateAsync());
    await waitFor(() => expect(result.current.session.data).toBeNull());

    await request('/auth/me', userSchema);
    expect(server.requests.at(-1)?.authorization).toBeNull();
  });

  it('a failed logout keeps the session', async () => {
    stubServer({
      'POST /api/auth/refresh': signedIn,
      'POST /api/auth/logout': () => replyWithError({ code: 'INTERNAL_ERROR' }),
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toEqual(olena));

    await act(() => result.current.logout.mutateAsync().catch(() => undefined));

    expect(result.current.session.data).toEqual(olena);
  });
});

describe('profile', () => {
  it('update changes the current user', async () => {
    stubServer({
      'POST /api/auth/refresh': signedIn,
      'PATCH /api/auth/me': () => reply(userSchema, { ...olena, locale: 'en' }),
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toEqual(olena));

    await act(() => result.current.updateProfile.mutateAsync({ locale: 'en' }));

    await waitFor(() => expect(result.current.session.data?.locale).toBe('en'));
  });

  it('an answer that arrives after sign-out does not reopen the session', async () => {
    const late = deferred<Response>();
    stubServer({
      'POST /api/auth/refresh': signedIn,
      'PATCH /api/auth/me': () => late.promise,
    });
    const { result } = renderUser();
    await waitFor(() => expect(result.current.session.data).toEqual(olena));

    await act(async () => {
      const update = result.current.updateProfile.mutateAsync({ locale: 'en' });
      setSession(null);
      late.resolve(reply(userSchema, { ...olena, locale: 'en' }));
      await update;
    });

    await waitFor(() => expect(result.current.session.data).toBeNull());
  });
});
