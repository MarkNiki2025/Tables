import { healthResponseSchema, userSchema, type ErrorResponse } from '@gridly/shared/contracts';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, type RouteObject } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@entities/http';
import { applyTheme } from '@features/theme/services/theme';
import { i18n } from '@i18n';
import { deferred, olena, reply, replyWithError, replyWithSession, stubServer } from '@/testServer';
import { AppProviders } from './AppProviders';
import { RouteError } from './routes/components/RouteError';
import { routes } from './routes/components/routes';

const signedOut = { 'POST /api/auth/refresh': () => replyWithError({ code: 'REFRESH_INVALID' }) };
const signedIn = { 'POST /api/auth/refresh': () => replyWithSession() };

function openApp(path: string, appRoutes: RouteObject[] = routes) {
  render(
    <AppProviders>
      <RouterProvider router={createMemoryRouter(appRoutes, { initialEntries: [path] })} />
    </AppProviders>,
  );
  return userEvent.setup();
}

const heading = (name: string) => screen.findByRole('heading', { name });
const button = (name: string) => screen.getByRole('button', { name });
const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);

function describedBy(input: HTMLElement) {
  const id = input.getAttribute('aria-describedby');
  return id === null ? null : document.getElementById(id)?.textContent;
}

afterEach(async () => {
  setSession(null);
  await i18n.changeLanguage('uk');
});

describe('route guard', () => {
  it('sends a guest from the sheet list to the login page', async () => {
    stubServer(signedOut);
    openApp('/');

    await heading('Вхід');
    expect(screen.queryByRole('heading', { name: 'Мої таблиці' })).toBeNull();
  });

  it('restores the session and opens the sheet list', async () => {
    stubServer(signedIn);
    openApp('/');

    await heading('Мої таблиці');
    expect(document.title).toBe('Мої таблиці – Gridly');
  });

  it('shows neither page while the session is being restored', async () => {
    const answer = deferred<Response>();
    stubServer({ 'POST /api/auth/refresh': () => answer.promise });
    openApp('/');

    expect(screen.getByRole('status').textContent).toBe('Завантаження…');
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();

    answer.resolve(replyWithSession());
    await heading('Мої таблиці');
  });

  it.each(['/login', '/register'])('sends a signed-in user from %s to the sheets', async (path) => {
    stubServer(signedIn);
    openApp(path);

    await heading('Мої таблиці');
  });

  it('sends an unknown address to the sheet list', async () => {
    stubServer(signedIn);
    openApp('/missing');

    await heading('Мої таблиці');
  });

  it('offers a retry when the session cannot be checked', async () => {
    const answers = [replyWithError({ code: 'INTERNAL_ERROR' }), replyWithSession()];
    const server = stubServer({
      'POST /api/auth/refresh': () => answers.shift() ?? Promise.reject(new Error('Too many')),
    });
    const user = openApp('/');

    expect((await screen.findByRole('alert')).textContent).toContain('Помилка сервера');
    expect(server.count('POST /api/auth/refresh')).toBe(1);

    await user.click(button('Спробувати ще раз'));
    await heading('Мої таблиці');
  });
});

describe('page that fails to render', () => {
  it('shows a translated message instead of the router default', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('secret detail');
    };
    openApp('/', [{ path: '/', Component: Broken, ErrorBoundary: RouteError }]);

    expect((await screen.findByRole('alert')).textContent).toBe('Не вдалося показати сторінку');
    expect(button('Спробувати ще раз')).toBeDefined();
    expect(document.body.textContent).not.toContain('secret detail');
    vi.restoreAllMocks();
  });
});

describe('login form', () => {
  it('signs in with the keyboard only', async () => {
    const server = stubServer({
      ...signedOut,
      'POST /api/auth/login': () => replyWithSession(),
    });
    const user = openApp('/login');
    await heading('Вхід');

    await user.click(field('Електронна пошта'));
    await user.keyboard(' Olena@Example.com{Tab}secret password{Enter}');

    await heading('Мої таблиці');
    expect(server.requests.at(-1)?.body).toEqual({
      email: 'olena@example.com',
      password: 'secret password',
    });
  });

  it('explains invalid fields without calling the server', async () => {
    const server = stubServer(signedOut);
    const user = openApp('/login');
    await heading('Вхід');

    await user.click(button('Увійти'));

    expect(describedBy(field('Електронна пошта'))).toBe('Введіть правильну електронну адресу');
    expect(describedBy(field('Пароль'))).toBe('Заповніть це поле');
    expect(field('Пароль').getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(field('Електронна пошта'));
    expect(server.count('POST /api/auth/login')).toBe(0);
  });

  it.each<[ErrorResponse, string]>([
    [{ code: 'INVALID_CREDENTIALS' }, 'Неправильна пошта або пароль'],
    [{ code: 'RATE_LIMITED' }, 'Забагато спроб. Зачекайте хвилину і спробуйте ще раз'],
  ])('announces the server error %o', async (error, message) => {
    stubServer({ ...signedOut, 'POST /api/auth/login': () => replyWithError(error) });
    const user = openApp('/login');
    await heading('Вхід');

    await user.type(field('Електронна пошта'), olena.email);
    await user.type(field('Пароль'), 'wrong{Enter}');

    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(field('Електронна пошта').value).toBe(olena.email);
  });

  it('sends one request when submitted twice', async () => {
    const answer = deferred<Response>();
    const server = stubServer({ ...signedOut, 'POST /api/auth/login': () => answer.promise });
    const user = openApp('/login');
    await heading('Вхід');

    await user.type(field('Електронна пошта'), olena.email);
    await user.type(field('Пароль'), 'secret{Enter}{Enter}');
    answer.resolve(replyWithSession());

    await heading('Мої таблиці');
    expect(server.count('POST /api/auth/login')).toBe(1);
  });
});

describe('register form', () => {
  async function fillIn(user: ReturnType<typeof userEvent.setup>, password: string) {
    await user.type(field('Ім’я'), 'Олена');
    await user.type(field('Електронна пошта'), olena.email);
    await user.type(field('Пароль'), password);
    await user.click(button('Створити обліковий запис'));
  }

  it('creates an account with the current language', async () => {
    const server = stubServer({
      ...signedOut,
      'POST /api/auth/register': () => replyWithSession({}, 201),
    });
    const user = openApp('/login');
    await heading('Вхід');
    await user.click(screen.getByRole('link', { name: 'Створити обліковий запис' }));
    await heading('Реєстрація');

    await fillIn(user, 'long enough');

    await heading('Мої таблиці');
    expect(server.requests.at(-1)?.body).toEqual({
      name: 'Олена',
      email: olena.email,
      password: 'long enough',
      locale: 'uk',
    });
  });

  it('shows the password limit before and after a mistake', async () => {
    stubServer(signedOut);
    const user = openApp('/register');
    await heading('Реєстрація');
    expect(describedBy(field('Пароль'))).toBe('Мінімальна кількість символів: 8');

    await fillIn(user, 'short');

    expect(field('Пароль').getAttribute('aria-invalid')).toBe('true');
    expect(describedBy(field('Пароль'))).toBe('Мінімальна кількість символів: 8');
    expect(document.activeElement).toBe(field('Пароль'));
  });

  it('shows field errors found by the server', async () => {
    stubServer({
      ...signedOut,
      'POST /api/auth/register': () =>
        replyWithError({
          code: 'VALIDATION_FAILED',
          params: { fields: [{ path: 'name', code: 'TOO_LONG' }] },
        }),
    });
    const user = openApp('/register');
    await heading('Реєстрація');

    await fillIn(user, 'long enough');

    await waitFor(() =>
      expect(describedBy(field('Ім’я'))).toBe('Максимальна кількість символів: 80'),
    );
    expect(document.activeElement).toBe(field('Ім’я'));
  });

  it('announces that the email is taken', async () => {
    stubServer({
      ...signedOut,
      'POST /api/auth/register': () => replyWithError({ code: 'EMAIL_TAKEN' }),
    });
    const user = openApp('/register');
    await heading('Реєстрація');

    await fillIn(user, 'long enough');

    expect((await screen.findByRole('alert')).textContent).toBe('Ця пошта вже зареєстрована');
  });
});

describe('sign-out', () => {
  it('returns to the login page', async () => {
    stubServer({
      ...signedIn,
      'POST /api/auth/logout': () => new Response(null, { status: 204 }),
    });
    const user = openApp('/');
    await heading('Мої таблиці');

    await user.click(button('Вийти'));

    await heading('Вхід');
  });

  it('reports a failure and stays signed in', async () => {
    stubServer({
      ...signedIn,
      'POST /api/auth/logout': () => Promise.reject(new TypeError('Failed to fetch')),
    });
    const user = openApp('/');
    await heading('Мої таблиці');

    await user.click(button('Вийти'));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Сервер недоступний. Спробуйте ще раз',
    );
    await heading('Мої таблиці');
  });
});

describe('language', () => {
  it('chosen by a guest is applied and remembered in the browser', async () => {
    const server = stubServer(signedOut);
    const user = openApp('/login');
    await heading('Вхід');

    await user.click(button('English'));

    await heading('Sign in');
    expect(document.documentElement.lang).toBe('en');
    expect(localStorage.getItem('gridly.locale')).toBe('en');
    expect(button('English').getAttribute('aria-pressed')).toBe('true');
    expect(server.count('PATCH /api/auth/me')).toBe(0);
  });

  it('remembered for a guest is used on the next visit', async () => {
    localStorage.setItem('gridly.locale', 'en');
    stubServer(signedOut);
    openApp('/login');

    await heading('Sign in');
  });

  it('falls back to Ukrainian when the remembered value is unknown', async () => {
    localStorage.setItem('gridly.locale', 'xx');
    stubServer(signedOut);
    openApp('/login');

    await heading('Вхід');
  });

  it('from the profile is applied after sign-in', async () => {
    stubServer({
      ...signedOut,
      'POST /api/auth/login': () => replyWithSession({ user: { ...olena, locale: 'en' } }),
    });
    const user = openApp('/login');
    await heading('Вхід');

    await user.type(field('Електронна пошта'), olena.email);
    await user.type(field('Пароль'), 'secret{Enter}');

    await heading('My sheets');
  });

  it('chosen by a signed-in user is saved in the profile only', async () => {
    const server = stubServer({
      ...signedIn,
      'PATCH /api/auth/me': () => reply(userSchema, { ...olena, locale: 'en' }),
    });
    const user = openApp('/');
    await heading('Мої таблиці');

    await user.click(button('English'));

    await heading('My sheets');
    expect(server.requests.at(-1)?.body).toEqual({ locale: 'en' });
    expect(localStorage.getItem('gridly.locale')).toBeNull();
  });

  it('stays unchanged when the profile cannot be saved', async () => {
    stubServer({
      ...signedIn,
      'PATCH /api/auth/me': () => replyWithError({ code: 'INTERNAL_ERROR' }),
    });
    const user = openApp('/');
    await heading('Мої таблиці');

    await user.click(button('English'));

    expect((await screen.findByRole('alert')).textContent).toContain('Помилка сервера');
    await heading('Мої таблиці');
  });
});

describe('theme', () => {
  const colorScheme = () => document.documentElement.style.colorScheme;

  it('chosen with the button is applied and kept for the next visit', async () => {
    stubServer(signedOut);
    applyTheme();
    const user = openApp('/login');
    await heading('Вхід');

    await user.click(button('Увімкнути темну тему'));
    expect(colorScheme()).toBe('dark');

    document.documentElement.style.colorScheme = '';
    applyTheme();
    expect(colorScheme()).toBe('dark');

    await user.click(button('Увімкнути світлу тему'));
    expect(colorScheme()).toBe('light');
  });

  it('follows the system until a theme is chosen', async () => {
    const system = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal('matchMedia', () => system);
    stubServer(signedOut);
    applyTheme();
    const user = openApp('/login');
    await heading('Вхід');
    button('Увімкнути світлу тему');

    system.matches = false;
    act(() => void system.dispatchEvent(new Event('change')));
    await user.click(button('Увімкнути темну тему'));
    act(() => void system.dispatchEvent(new Event('change')));

    expect(colorScheme()).toBe('dark');
    button('Увімкнути світлу тему');
  });
});

describe('status page', () => {
  it('is open to guests and shows an unavailable database', async () => {
    stubServer({
      ...signedOut,
      'GET /api/health': () => reply(healthResponseSchema, { server: 'up', database: 'down' }, 503),
    });
    openApp('/status');

    await screen.findByText('База даних недоступна');
    await screen.findByText('Сервер працює');
  });
});
