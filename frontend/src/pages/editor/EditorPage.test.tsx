import {
  missedOperationsSchema,
  operationResultSchema,
  sheetContentSchema,
  type SheetContent,
} from '@gridly/shared/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setSession } from '@entities/http';
import { i18n } from '@i18n';
import { openApp, signedIn } from '@/testApp';
import { latestFakeLive } from '@/testLive';
import { deferred, reply, stubServer, type RecordedRequest } from '@/testServer';

const sheetId = '0b7f3a52-1c1d-4f0e-9d55-7a1f0c2e4b01';
const loadRoute = `GET /api/sheets/${sheetId}`;
const operationsRoute = `POST /api/sheets/${sheetId}/operations`;
const missedRoute = (after: number) => `GET /api/sheets/${sheetId}/operations?after=${after}`;
const editorPath = `/sheets/${sheetId}`;
const anyOperationId: unknown = expect.any(String);

type Handler = (request: RecordedRequest) => Response | Promise<Response>;

function sheet(overrides: Partial<SheetContent> = {}): SheetContent {
  return {
    id: sheetId,
    name: 'Бюджет',
    role: 'OWNER',
    version: 3,
    rowCount: 1000,
    cells: [{ row: 0, column: 0, content: 'Дохід' }],
    ...overrides,
  };
}

function editorServer(load: () => SheetContent, operate: Handler) {
  return stubServer({
    ...signedIn,
    [loadRoute]: () => reply(sheetContentSchema, load()),
    [operationsRoute]: operate,
  });
}

function nextVersions(first = 4) {
  let version = first;
  return () => reply(operationResultSchema, { version: version++, rejected: [] });
}

function othersEdit(version: number, row: number, column: number, content: string) {
  return {
    version,
    operationId: crypto.randomUUID(),
    change: { type: 'SET_CONTENT' as const, cells: [{ row, column, content }] },
  };
}

function cellName(address: string) {
  return new RegExp(`^Комірка ${address}(: |$)`);
}

function cellButton(address: string) {
  return screen.getByRole('button', { name: cellName(address) });
}

async function editCell(user: ReturnType<typeof openApp>, address: string, text: string) {
  await user.click(await screen.findByRole('button', { name: cellName(address) }));
  const input = screen.getByRole('textbox', { name: `Комірка ${address}` });
  await user.clear(input);
  await user.type(input, text);
}

function cellOf(address: string) {
  const cell = screen.getByRole('button', { name: cellName(address) }).closest('td');
  if (!cell) throw new Error(`no cell ${address}`);
  return cell;
}

function taras(position: { row: number; column: number }) {
  return {
    id: '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    name: 'Тарас',
    color: 4,
    selection: { from: position, to: position },
  };
}

function scrollGridTo(row: number) {
  const viewport = screen.getByRole('table').closest('[data-grid-viewport]');
  if (!(viewport instanceof HTMLElement)) throw new Error('no grid viewport');
  viewport.scrollTop = row * 36;
  fireEvent.scroll(viewport);
}

afterEach(async () => {
  setSession(null);
  await i18n.changeLanguage('uk');
});

describe('sheet editor', () => {
  it('shows the saved cells of the sheet', async () => {
    editorServer(sheet, () => reply(operationResultSchema, { version: 4, rejected: [] }));
    openApp(editorPath);

    await screen.findByRole('heading', { level: 1, name: 'Бюджет' });
    expect(cellButton('A1').getAttribute('aria-label')).toBe('Комірка A1: Дохід');
  });

  it('renders a window of the 1000 rows and reaches the last one by scrolling', async () => {
    editorServer(
      () => sheet({ cells: [{ row: 999, column: 1, content: 'Підсумок' }] }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    const table = await screen.findByRole('table', { name: 'Бюджет' });
    expect(table.getAttribute('aria-rowcount')).toBe('1001');
    expect(screen.getAllByRole('rowheader').length).toBeLessThan(60);
    expect(screen.queryByRole('button', { name: cellName('B1000') })).toBeNull();

    const viewport = table.closest('[data-grid-viewport]');
    if (!(viewport instanceof HTMLElement)) throw new Error('no grid viewport');
    viewport.scrollTop = 999 * 36;
    fireEvent.scroll(viewport);

    expect((await screen.findByRole('button', { name: cellName('B1000') })).textContent).toBe(
      'Підсумок',
    );
    expect(screen.queryByRole('button', { name: cellName('A1') })).toBeNull();
  });

  it('keeps a cell being edited when its row scrolls out of view', async () => {
    editorServer(sheet, () => reply(operationResultSchema, { version: 4, rejected: [] }));
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Чернетка');
    const viewport = screen.getByRole('table').closest('[data-grid-viewport]');
    if (!(viewport instanceof HTMLElement)) throw new Error('no grid viewport');
    viewport.scrollTop = 500 * 36;
    fireEvent.scroll(viewport);

    await screen.findByRole('rowheader', { name: '501' });
    expect(screen.getByRole('textbox', { name: 'Комірка A1' })).toHaveProperty('value', 'Чернетка');
  });

  it('adds the next 1000 rows near the bottom without saving anything', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    const table = await screen.findByRole('table', { name: 'Бюджет' });
    scrollGridTo(999);

    await waitFor(() => expect(table.getAttribute('aria-rowcount')).toBe('2001'));
    scrollGridTo(1499);
    await screen.findByRole('rowheader', { name: '1500' });
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('saves an edit below the first 1000 rows and lets formulas read it', async () => {
    const server = editorServer(sheet, nextVersions());
    const user = openApp(editorPath);

    await editCell(user, 'B1', '=A1500+1');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(cellButton('B1').textContent).toBe('1'));

    scrollGridTo(999);
    await waitFor(() =>
      expect(screen.getByRole('table').getAttribute('aria-rowcount')).toBe('2001'),
    );
    scrollGridTo(1490);
    await editCell(user, 'A1500', '4');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { type: 'SET_CONTENT', cells: [{ row: 1499, column: 0, content: '4' }] },
    });
    scrollGridTo(0);
    await waitFor(() => expect(cellButton('B1').textContent).toBe('5'));
  });

  it('opens a grown sheet with its rows and stops growing at 100,000 rows', async () => {
    editorServer(
      () => sheet({ rowCount: 100_000, cells: [{ row: 99_999, column: 0, content: 'Кінець' }] }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    const table = await screen.findByRole('table', { name: 'Бюджет' });
    scrollGridTo(99_999);

    expect((await screen.findByRole('button', { name: cellName('A100000') })).textContent).toBe(
      'Кінець',
    );
    expect(table.getAttribute('aria-rowcount')).toBe('100001');
  });

  it('saves an edited cell as one operation', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Витрати');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toEqual({
      operationId: anyOperationId,
      baseVersion: 3,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Витрати' }] },
    });
    await waitFor(() => expect(cellButton('A1').textContent).toBe('Витрати'));
  });

  it('shows the saving notice only when a save is slow', async () => {
    const answer = deferred();
    const server = editorServer(sheet, async () => {
      await answer.promise;
      return reply(operationResultSchema, { version: 4, rejected: [] });
    });
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Витрати');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));

    expect(screen.getByRole('status').textContent).toBe('');
    await screen.findByText('Зберігаємо…', {}, { timeout: 3000 });
    answer.resolve();
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(''));
  });

  it('leaves the cell unchanged when editing is cancelled', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Зайве');
    await user.keyboard('{Escape}');

    expect(cellButton('A1').textContent).toBe('Дохід');
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('shows a viewer the table without editing', async () => {
    editorServer(
      () => sheet({ role: 'VIEWER' }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    await screen.findByText('Дохід');
    expect(screen.queryByRole('button', { name: /^Комірка/ })).toBeNull();
  });

  it('sends a lost operation again with the same id', async () => {
    let attempts = 0;
    const server = editorServer(sheet, () => {
      attempts += 1;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return reply(operationResultSchema, { version: 4, rejected: [] });
    });
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Витрати');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2), { timeout: 4000 });
    const [first, second] = server.requests
      .filter(({ route }) => route === operationsRoute)
      .map(({ body }) => body);
    expect(second).toEqual(first);
  });

  it('shows who changed a conflicting cell and restores my value', async () => {
    let operations = 0;
    const server = stubServer({
      ...signedIn,
      [loadRoute]: () => reply(sheetContentSchema, sheet()),
      [missedRoute(3)]: () =>
        reply(missedOperationsSchema, {
          version: 4,
          operations: [othersEdit(4, 0, 0, 'Чужий дохід')],
        }),
      [operationsRoute]: () => {
        operations += 1;
        if (operations > 1) return reply(operationResultSchema, { version: 5, rejected: [] });
        return reply(operationResultSchema, {
          version: 4,
          rejected: [{ row: 0, column: 0, content: 'Чужий дохід', changedBy: 'Taras' }],
        });
      },
    });
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Мій дохід');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(cellButton('A1').textContent).toBe('Чужий дохід'));
    await user.click(await screen.findByRole('button', { name: 'Відновити моє значення' }));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.count(loadRoute)).toBe(1);
    expect(server.last(operationsRoute)?.body).toEqual({
      operationId: anyOperationId,
      baseVersion: 4,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Мій дохід' }] },
    });
    await waitFor(() => expect(cellButton('A1').textContent).toBe('Мій дохід'));
  });

  it('fetches the edits it missed and uses their version for the next edit', async () => {
    const server = stubServer({
      ...signedIn,
      [loadRoute]: () => reply(sheetContentSchema, sheet()),
      [missedRoute(3)]: () =>
        reply(missedOperationsSchema, {
          version: 6,
          operations: [
            othersEdit(4, 1, 0, 'Оренда'),
            othersEdit(5, 1, 1, '1200'),
            othersEdit(6, 0, 0, 'Витрати'),
          ],
        }),
      [operationsRoute]: nextVersions(6),
    });
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Витрати');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(cellButton('B2').textContent).toBe('1200'));

    await editCell(user, 'B1', 'Курс');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.count(loadRoute)).toBe(1);
    expect(server.last(operationsRoute)?.body).toEqual({
      operationId: anyOperationId,
      baseVersion: 6,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 1, content: 'Курс' }] },
    });
  });

  it('shows an edit by another user at once and recalculates formulas that use it', async () => {
    editorServer(() => sheet({ cells: [{ row: 0, column: 1, content: '=A1*2' }] }), nextVersions());
    openApp(editorPath);
    await screen.findByRole('table', { name: 'Бюджет' });

    latestFakeLive().push(othersEdit(4, 0, 0, '21'));

    await waitFor(() => expect(cellButton('A1').textContent).toBe('21'));
    await waitFor(() => expect(cellButton('B1').textContent).toBe('42'));
  });

  it('keeps the typed text when somebody changes the cell and reports the conflict on save', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, {
        version: 4,
        rejected: [{ row: 0, column: 0, content: 'Чуже', changedBy: 'Taras' }],
      }),
    );
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Моє');
    latestFakeLive().push(othersEdit(4, 0, 0, 'Чуже'));
    await waitFor(() => expect(server.count(loadRoute)).toBe(1));
    expect(screen.getByRole('textbox', { name: 'Комірка A1' })).toHaveProperty('value', 'Моє');
    await user.keyboard('{Enter}');

    await screen.findByText('Цю комірку щойно змінив Taras. Ваше значення не збережено.');
    expect(server.last(operationsRoute)?.body).toMatchObject({ baseVersion: 3 });
    expect(cellButton('A1').textContent).toBe('Чуже');
  });

  it('sends nothing when Enter is pressed without typing', async () => {
    const server = editorServer(sheet, nextVersions());
    const user = openApp(editorPath);

    await user.click(await screen.findByRole('button', { name: cellName('A1') }));
    latestFakeLive().push(othersEdit(4, 0, 0, 'Новий'));
    await user.keyboard('{Enter}');

    await waitFor(() => expect(cellButton('A1').textContent).toBe('Новий'));
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('lengthens the grid for an edit below its rows without moving the scroll position', async () => {
    const server = editorServer(sheet, nextVersions());
    openApp(editorPath);
    const table = await screen.findByRole('table', { name: 'Бюджет' });
    scrollGridTo(400);
    await screen.findByRole('rowheader', { name: '401' });
    const viewport = table.closest('[data-grid-viewport]');
    if (!(viewport instanceof HTMLElement)) throw new Error('no grid viewport');

    latestFakeLive().push(othersEdit(4, 2499, 0, 'Далеко'));

    await waitFor(() => expect(table.getAttribute('aria-rowcount')).toBe('3001'));
    expect(viewport.scrollTop).toBe(400 * 36);
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('marks the cell of another person with their name and follows them', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('table', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    act(() => live.showPresence([taras({ row: 2, column: 1 })]));

    const people = screen.getByRole('region', { name: 'Також у таблиці' });
    expect(within(people).getByText('Тарас')).toBeTruthy();
    expect(within(people).getByText('у B3')).toBeTruthy();
    expect(cellOf('B3').textContent).toContain('Тарас');

    act(() => live.showPresence([taras({ row: 3, column: 2 })]));

    expect(cellOf('B3').textContent).not.toContain('Тарас');
    expect(cellOf('C4').textContent).toContain('Тарас');

    act(() => live.showPresence([]));

    expect(screen.queryByRole('region', { name: 'Також у таблиці' })).toBeNull();
    expect(cellOf('C4').textContent).not.toContain('Тарас');
  });

  it('shows a cursor in a row below the shown ones after scrolling there', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('table', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    act(() => live.showPresence([taras({ row: 899, column: 0 })]));
    expect(screen.getByText('у A900')).toBeTruthy();
    scrollGridTo(890);
    await screen.findByRole('rowheader', { name: '900' });

    expect(cellOf('A900').textContent).toContain('Тарас');
  });

  it('tells the others which cell is focused and that focus left the grid', async () => {
    editorServer(sheet, nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('table', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    await user.click(cellButton('B2'));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('link', { name: 'До списку таблиць' }));

    expect(live.selections).toEqual([
      { from: { row: 1, column: 1 }, to: { row: 1, column: 1 } },
      null,
    ]);
  });

  it('tells that the sheet was deleted by someone else', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('table', { name: 'Бюджет' });

    latestFakeLive().closeSheet();

    expect(
      await screen.findByText('Цю таблицю видалили. Зміни в ній більше не зберігаються.'),
    ).toBeTruthy();
  });

  it('recalculates a dependent formula before the server answers', async () => {
    const answer = deferred();
    editorServer(
      () =>
        sheet({
          cells: [
            { row: 0, column: 0, content: '2' },
            { row: 0, column: 1, content: '=A1*2' },
          ],
        }),
      async () => {
        await answer.promise;
        return reply(operationResultSchema, { version: 4, rejected: [] });
      },
    );
    const user = openApp(editorPath);

    await waitFor(() => expect(cellButton('B1').textContent).toBe('4'));
    await editCell(user, 'A1', '2,5');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(cellButton('B1').textContent).toBe('5'));
    expect(cellButton('A1').textContent).toBe('2,5');
    answer.resolve();
  });

  it('stores a formula typed in Ukrainian in the canonical form and opens it back', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    const user = openApp(editorPath);

    await editCell(user, 'B1', '=SUM(1,5;A2)');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 0, column: 1, content: '=SUM(1.5,A2)' }] },
    });
    await waitFor(() => expect(cellButton('B1').textContent).toBe('1,5'));
    await user.click(cellButton('B1'));
    expect(screen.getByRole('textbox', { name: 'Комірка B1' })).toHaveProperty(
      'value',
      '=SUM(1,5;A2)',
    );
  });

  it('keeps a broken formula open with the caret at the mistake', async () => {
    const server = editorServer(sheet, () =>
      reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    const user = openApp(editorPath);

    await editCell(user, 'B1', '=1+*2');
    await user.keyboard('{Enter}');

    const input = screen.getByRole('textbox', { name: 'Комірка B1' });
    expect(screen.getByRole('alert').textContent).toBe('У формулі помилка. Перевірте її запис');
    expect(input).toHaveProperty('selectionStart', 3);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(server.count(operationsRoute)).toBe(0);

    await user.keyboard('{Escape}');
    expect(cellButton('B1').textContent).toBe('');
    expect(server.count(operationsRoute)).toBe(0);
  });
});
