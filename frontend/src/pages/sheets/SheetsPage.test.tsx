import {
  sheetListSchema,
  sheetSummarySchema,
  type ErrorResponse,
  type SheetSummary,
} from '@gridly/shared/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setSession } from '@entities/http';
import { i18n } from '@i18n';
import { openApp, signedIn } from '@/tests/testApp';
import { reply, replyWithError, replyWithSession, stubServer, taras } from '@/tests/testServer';

const budget: SheetSummary = {
  id: '0b7f3a52-1c1d-4f0e-9d55-7a1f0c2e4b01',
  name: 'Бюджет',
  role: 'OWNER',
  updatedAt: '2026-12-24T09:00:00.000Z',
};
const stock: SheetSummary = {
  ...budget,
  id: '0b7f3a52-1c1d-4f0e-9d55-7a1f0c2e4b02',
  name: 'Склад',
  role: 'EDITOR',
};
const budgetPath = `/api/sheets/${budget.id}`;

function serverWithSheets(...initial: SheetSummary[]) {
  let sheets = initial;
  return {
    ...signedIn,
    'GET /api/sheets': () => reply(sheetListSchema, sheets),
    'POST /api/sheets': () => {
      const created = { ...budget, id: '0b7f3a52-1c1d-4f0e-9d55-7a1f0c2e4b03', name: 'Плани' };
      sheets = [created, ...sheets];
      return reply(sheetSummarySchema, created, 201);
    },
    [`PATCH ${budgetPath}`]: () => {
      const renamed = { ...budget, name: 'Бюджет 2027' };
      sheets = sheets.map((sheet) => (sheet.id === budget.id ? renamed : sheet));
      return reply(sheetSummarySchema, renamed);
    },
    [`DELETE ${budgetPath}`]: () => {
      sheets = sheets.filter(({ id }) => id !== budget.id);
      return new Response(null, { status: 204 });
    },
  };
}

const sheet = (name: string) => screen.findByRole('heading', { level: 2, name });
const button = (name: string) => screen.getByRole('button', { name });
const dialog = () => screen.getByRole('dialog');
const inDialog = (name: string) => within(dialog()).getByRole('button', { name });
const nameField = () => screen.getByLabelText<HTMLInputElement>('Назва');
const dialogIsClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

async function chooseAction(user: ReturnType<typeof openApp>, action: string) {
  await sheet('Бюджет');
  await user.click(button('Дії з таблицею «Бюджет»'));
  await user.click(screen.getByRole('menuitem', { name: action }));
}

afterEach(async () => {
  setSession(null);
  await i18n.changeLanguage('uk');
});

describe('sheet list', () => {
  it('opens a sheet from its name', async () => {
    stubServer(serverWithSheets(budget));
    openApp('/');

    await sheet('Бюджет');
    expect(screen.getByRole('link', { name: 'Бюджет' }).getAttribute('href')).toBe(
      `/sheets/${budget.id}`,
    );
  });

  it('shows every sheet with its role and offers actions to the owner only', async () => {
    stubServer(serverWithSheets(budget, stock));
    openApp('/');

    await sheet('Бюджет');
    await sheet('Склад');
    screen.getByText('Власник');
    screen.getByText('Редактор');
    button('Дії з таблицею «Бюджет»');
    expect(screen.queryByRole('button', { name: 'Дії з таблицею «Склад»' })).toBeNull();
  });

  it('filters by name ignoring case and clears the search with Escape', async () => {
    stubServer(serverWithSheets(budget, stock));
    const user = openApp('/sheets');
    await sheet('Бюджет');
    const search = screen.getByRole('searchbox', { name: 'Пошук таблиць' });

    await user.type(search, 'СКЛ');
    expect(screen.queryByRole('heading', { name: 'Бюджет' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Склад' })).toBeTruthy();
    await user.type(search, 'х');
    expect(screen.getByText('Нічого не знайдено за запитом «СКЛх».')).toBeTruthy();
    await user.keyboard('{Escape}');

    expect(screen.getByRole('heading', { name: 'Бюджет' })).toBeTruthy();
    expect(search).toHaveProperty('value', '');
  });

  it('offers a retry when it cannot be loaded', async () => {
    const answers = [replyWithError({ code: 'INTERNAL_ERROR' })];
    stubServer({
      ...signedIn,
      'GET /api/sheets': () => answers.shift() ?? reply(sheetListSchema, [budget]),
    });
    const user = openApp('/');

    expect((await screen.findByRole('alert')).textContent).toContain('Помилка сервера');
    await user.click(button('Спробувати ще раз'));

    await sheet('Бюджет');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('of one user is never shown to the next one', async () => {
    let signedInUser = 'olena';
    const server = stubServer({
      ...signedIn,
      'GET /api/sheets': () =>
        reply(sheetListSchema, [signedInUser === 'olena' ? budget : { ...stock, role: 'OWNER' }]),
      'POST /api/auth/logout': () => new Response(null, { status: 204 }),
      'POST /api/auth/login': () => {
        signedInUser = 'taras';
        return replyWithSession({ user: { ...taras, locale: 'uk' } });
      },
    });
    const user = openApp('/');
    await sheet('Бюджет');

    await user.click(button('Вийти'));
    await screen.findByRole('heading', { name: 'Вхід' });
    expect(server.count('GET /api/sheets')).toBe(1);
    expect(server.count('POST /api/auth/refresh')).toBe(1);

    await user.type(screen.getByLabelText('Електронна пошта'), taras.email);
    await user.type(screen.getByLabelText('Пароль'), 'secret{Enter}');

    await screen.findByRole('heading', { name: 'Мої таблиці' });
    expect(screen.queryByText('Бюджет')).toBeNull();
    await sheet('Склад');
  });
});

describe('creating a sheet', () => {
  it('adds it to the list', async () => {
    const server = stubServer(serverWithSheets());
    const user = openApp('/');
    await screen.findByText('Тут поки немає таблиць.');

    await user.click(button('Нова таблиця'));
    await user.type(nameField(), '  Плани {Enter}');

    await sheet('Плани');
    await dialogIsClosed();
    expect(server.last('POST /api/sheets')?.body).toEqual({ name: 'Плани' });
    screen.getByText('Таблицю «Плани» створено');
  });

  it('explains an empty name without calling the server', async () => {
    const server = stubServer(serverWithSheets());
    const user = openApp('/');
    await screen.findByText('Тут поки немає таблиць.');

    await user.click(button('Нова таблиця'));
    await user.type(nameField(), '   {Enter}');

    within(dialog()).getByText('Заповніть це поле');
    expect(nameField().getAttribute('aria-invalid')).toBe('true');
    expect(server.count('POST /api/sheets')).toBe(0);
  });

  it('keeps the typed name when the server fails', async () => {
    stubServer({
      ...serverWithSheets(),
      'POST /api/sheets': () => replyWithError({ code: 'INTERNAL_ERROR' }),
    });
    const user = openApp('/');
    await screen.findByText('Тут поки немає таблиць.');

    await user.click(button('Нова таблиця'));
    await user.type(nameField(), 'Плани{Enter}');

    expect((await within(dialog()).findByRole('alert')).textContent).toContain('Помилка сервера');
    expect(nameField().value).toBe('Плани');
  });
});

describe('renaming a sheet', () => {
  it('starts from the current name and updates the list', async () => {
    const server = stubServer(serverWithSheets(budget));
    const user = openApp('/');

    await chooseAction(user, 'Перейменувати');
    expect(nameField().value).toBe('Бюджет');
    await user.clear(nameField());
    await user.type(nameField(), 'Бюджет 2027{Enter}');

    await sheet('Бюджет 2027');
    await dialogIsClosed();
    expect(server.last(`PATCH ${budgetPath}`)?.body).toEqual({ name: 'Бюджет 2027' });
  });

  it('sends nothing when the name did not change', async () => {
    const server = stubServer(serverWithSheets(budget));
    const user = openApp('/');

    await chooseAction(user, 'Перейменувати');
    await user.click(inDialog('Перейменувати'));

    await dialogIsClosed();
    expect(server.count(`PATCH ${budgetPath}`)).toBe(0);
  });
});

describe('deleting a sheet', () => {
  it('happens only after a confirmation', async () => {
    const server = stubServer(serverWithSheets(budget, stock));
    const user = openApp('/');

    await chooseAction(user, 'Видалити');
    await user.click(inDialog('Скасувати'));
    await dialogIsClosed();
    expect(server.count(`DELETE ${budgetPath}`)).toBe(0);

    await chooseAction(user, 'Видалити');
    await user.click(inDialog('Видалити'));

    await dialogIsClosed();
    expect(screen.queryByRole('heading', { name: 'Бюджет' })).toBeNull();
    await sheet('Склад');
    screen.getByText('Таблицю «Бюджет» видалено');
    expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Мої таблиці' }));
  });

  it.each<[ErrorResponse, string]>([
    [{ code: 'FORBIDDEN' }, 'У вас немає прав на цю дію'],
    [{ code: 'NOT_FOUND' }, 'Нічого не знайдено'],
  ])('that is no longer possible (%o) refreshes the list', async (error, message) => {
    let sheets = [budget, stock];
    stubServer({
      ...signedIn,
      'GET /api/sheets': () => reply(sheetListSchema, sheets),
      [`DELETE ${budgetPath}`]: () => {
        sheets = [stock];
        return replyWithError(error);
      },
    });
    const user = openApp('/');

    await chooseAction(user, 'Видалити');
    await user.click(inDialog('Видалити'));

    await screen.findByText(message);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Бюджет' })).toBeNull());
  });
});
