import {
  missedOperationsSchema,
  operationResultSchema,
  sheetContentSchema,
  type SheetContent,
} from '@gridly/shared/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setSession } from '@entities/http';
import { i18n } from '@i18n';
import { openApp, signedIn } from '@/tests/testApp';
import { displayCell } from '@entities/sheet/cell/displayValue';
import { latestFakeLive } from '@/tests/testLive';
import { deferred, reply, stubServer, type RecordedRequest } from '@/tests/testServer';

vi.mock('@entities/sheet/cell/displayValue', async (importOriginal) => {
  const original = await importOriginal<typeof import('@entities/sheet/cell/displayValue')>();
  return { ...original, displayCell: vi.fn(original.displayCell) };
});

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
    formats: [],
    columnWidths: {},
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
  return new RegExp(`^Комірка ${address}(:|$)`);
}

function cellOf(address: string) {
  return screen.getByRole('gridcell', { name: cellName(address) });
}

function shownIn(address: string) {
  return cellOf(address).querySelector('[data-cell-content]')?.textContent ?? '';
}

async function openEditor(user: ReturnType<typeof openApp>, address: string) {
  await user.click(await screen.findByRole('gridcell', { name: cellName(address) }));
  await user.keyboard('{Enter}');
  return screen.getByRole('textbox', { name: `Комірка ${address}` });
}

async function editCell(user: ReturnType<typeof openApp>, address: string, text: string) {
  const input = await openEditor(user, address);
  await user.clear(input);
  await user.type(input, text);
}

function taras(position: { row: number; column: number }) {
  return {
    id: '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    name: 'Тарас',
    color: 4,
    selection: { from: position, to: position },
  };
}

function nameBox() {
  return document.querySelector('[data-cell-name]')?.textContent?.replace('Назва комірки: ', '');
}

function rows(count: number, column = 0) {
  return Array.from({ length: count }, (_, row) => ({ row, column, content: `${row + 1}` }));
}

function scrollGridTo(row: number) {
  const viewport = screen.getByRole('grid').closest('[data-grid-viewport]');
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
    expect(screen.getByRole('gridcell', { name: 'Комірка A1: Дохід' })).toBeTruthy();
  });

  it('renders a window of the 1000 rows and reaches the last one by scrolling', async () => {
    editorServer(
      () => sheet({ cells: [{ row: 999, column: 1, content: 'Підсумок' }] }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    const table = await screen.findByRole('grid', { name: 'Бюджет' });
    expect(table.getAttribute('aria-rowcount')).toBe('1001');
    expect(screen.getAllByRole('rowheader').length).toBeLessThan(60);
    expect(screen.queryByRole('gridcell', { name: cellName('B1000') })).toBeNull();

    const viewport = table.closest('[data-grid-viewport]');
    if (!(viewport instanceof HTMLElement)) throw new Error('no grid viewport');
    viewport.scrollTop = 999 * 36;
    fireEvent.scroll(viewport);

    expect(
      (await screen.findByRole('gridcell', { name: cellName('B1000') })).querySelector(
        '[data-cell-content]',
      )?.textContent,
    ).toBe('Підсумок');
    expect(screen.queryByRole('gridcell', { name: cellName('A2') })).toBeNull();
  });

  it('keeps a cell being edited when its row scrolls out of view', async () => {
    editorServer(sheet, () => reply(operationResultSchema, { version: 4, rejected: [] }));
    const user = openApp(editorPath);

    await editCell(user, 'A1', 'Чернетка');
    const viewport = screen.getByRole('grid').closest('[data-grid-viewport]');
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

    const table = await screen.findByRole('grid', { name: 'Бюджет' });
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
    await waitFor(() => expect(shownIn('B1')).toBe('1'));

    scrollGridTo(999);
    await waitFor(() =>
      expect(screen.getByRole('grid').getAttribute('aria-rowcount')).toBe('2001'),
    );
    scrollGridTo(1490);
    await editCell(user, 'A1500', '4');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { type: 'SET_CONTENT', cells: [{ row: 1499, column: 0, content: '4' }] },
    });
    scrollGridTo(0);
    await waitFor(() => expect(shownIn('B1')).toBe('5'));
  });

  it('opens a grown sheet with its rows and stops growing at 100,000 rows', async () => {
    editorServer(
      () => sheet({ rowCount: 100_000, cells: [{ row: 99_999, column: 0, content: 'Кінець' }] }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    openApp(editorPath);

    const table = await screen.findByRole('grid', { name: 'Бюджет' });
    scrollGridTo(99_999);

    expect(
      (await screen.findByRole('gridcell', { name: cellName('A100000') })).querySelector(
        '[data-cell-content]',
      )?.textContent,
    ).toBe('Кінець');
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
      addressedAt: 3,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Витрати' }] },
    });
    await waitFor(() => expect(shownIn('A1')).toBe('Витрати'));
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

    expect(shownIn('A1')).toBe('Дохід');
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('lets a viewer select cells but not edit or clear them', async () => {
    const server = editorServer(
      () => sheet({ role: 'VIEWER' }),
      () => reply(operationResultSchema, { version: 4, rejected: [] }),
    );
    const user = openApp(editorPath);
    await screen.findByText('Дохід');

    await user.click(cellOf('A1'));
    await user.keyboard('{Enter}x{F2}{Delete}');
    await user.dblClick(cellOf('A1'));

    expect(cellOf('A1').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('textbox', { name: /^Комірка/ })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Вміст комірки' })).toHaveProperty('readOnly', true);
    expect(shownIn('A1')).toBe('Дохід');
    expect(server.count(operationsRoute)).toBe(0);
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
          structureChanges: [],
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
    await waitFor(() => expect(shownIn('A1')).toBe('Чужий дохід'));
    await user.click(await screen.findByRole('button', { name: 'Відновити моє значення' }));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.count(loadRoute)).toBe(1);
    expect(server.last(operationsRoute)?.body).toEqual({
      operationId: anyOperationId,
      baseVersion: 4,
      addressedAt: 4,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 0, content: 'Мій дохід' }] },
    });
    await waitFor(() => expect(shownIn('A1')).toBe('Мій дохід'));
  });

  it('fetches the edits it missed and uses their version for the next edit', async () => {
    const server = stubServer({
      ...signedIn,
      [loadRoute]: () => reply(sheetContentSchema, sheet()),
      [missedRoute(3)]: () =>
        reply(missedOperationsSchema, {
          version: 6,
          structureChanges: [],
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
    await waitFor(() => expect(shownIn('B2')).toBe('1200'));

    await editCell(user, 'B1', 'Курс');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.count(loadRoute)).toBe(1);
    expect(server.last(operationsRoute)?.body).toEqual({
      operationId: anyOperationId,
      baseVersion: 6,
      addressedAt: 6,
      change: { type: 'SET_CONTENT', cells: [{ row: 0, column: 1, content: 'Курс' }] },
    });
  });

  it('shows an edit by another user at once and recalculates formulas that use it', async () => {
    editorServer(() => sheet({ cells: [{ row: 0, column: 1, content: '=A1*2' }] }), nextVersions());
    openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });

    latestFakeLive().push(othersEdit(4, 0, 0, '21'));

    await waitFor(() => expect(shownIn('A1')).toBe('21'));
    await waitFor(() => expect(shownIn('B1')).toBe('42'));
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

    await screen.findByText('Не збережено вашу зміну в A1, бо її щойно змінили: Taras.');
    expect(server.last(operationsRoute)?.body).toMatchObject({ baseVersion: 3 });
    expect(shownIn('A1')).toBe('Чуже');
  });

  it('sends nothing when Enter is pressed without typing', async () => {
    const server = editorServer(sheet, nextVersions());
    const user = openApp(editorPath);

    await openEditor(user, 'A1');
    latestFakeLive().push(othersEdit(4, 0, 0, 'Новий'));
    await user.keyboard('{Enter}');

    await waitFor(() => expect(shownIn('A1')).toBe('Новий'));
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('lengthens the grid for an edit below its rows without moving the scroll position', async () => {
    const server = editorServer(sheet, nextVersions());
    openApp(editorPath);
    const table = await screen.findByRole('grid', { name: 'Бюджет' });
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
    await screen.findByRole('grid', { name: 'Бюджет' });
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
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    act(() => live.showPresence([taras({ row: 899, column: 0 })]));
    expect(screen.getByText('у A900')).toBeTruthy();
    scrollGridTo(890);
    await screen.findByRole('rowheader', { name: '900' });

    expect(cellOf('A900').textContent).toContain('Тарас');
  });

  it('shows another person’s range with the name only at its top left cell', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    act(() =>
      live.showPresence([
        {
          ...taras({ row: 1, column: 1 }),
          selection: { from: { row: 1, column: 1 }, to: { row: 4, column: 3 } },
        },
      ]),
    );

    expect(screen.getByText('у B2:D5')).toBeTruthy();
    expect(document.querySelectorAll('[data-remote-selection]')).toHaveLength(12);
    expect(cellOf('B2').textContent).toContain('Тарас');
    expect(cellOf('D5').textContent).not.toContain('Тарас');
    expect(cellOf('C3').querySelector('[data-remote-selection]')).not.toBeNull();
    expect(cellOf('E5').querySelector('[data-remote-selection]')).toBeNull();
  });

  it('tells the others which cell is focused and that focus left the grid', async () => {
    editorServer(sheet, nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    await user.click(cellOf('B2'));
    await user.keyboard('{Shift>}{ArrowRight}{ArrowDown}{/Shift}');
    await user.click(screen.getByRole('link', { name: 'До списку таблиць' }));

    expect(live.selections).toEqual([
      { from: { row: 1, column: 1 }, to: { row: 1, column: 1 } },
      { from: { row: 1, column: 1 }, to: { row: 1, column: 2 } },
      { from: { row: 1, column: 1 }, to: { row: 2, column: 2 } },
      null,
    ]);
  });

  it('keeps telling the others the selection while the formula bar is used', async () => {
    editorServer(sheet, nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    await user.click(cellOf('B2'));
    await user.click(screen.getByRole('textbox', { name: 'Вміст комірки' }));
    expect(live.selections.at(-1)).toEqual({
      from: { row: 1, column: 1 },
      to: { row: 1, column: 1 },
    });

    await user.click(screen.getByRole('link', { name: 'До списку таблиць' }));
    expect(live.selections.at(-1)).toBeNull();
  });

  it('shows the name of a range that starts in the first row inside its cell', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    act(() =>
      live.showPresence([
        {
          ...taras({ row: 0, column: 0 }),
          selection: { from: { row: 0, column: 0 }, to: { row: 999, column: 25 } },
        },
      ]),
    );

    expect(cellOf('A1').querySelector('[data-remote-name]')?.getAttribute('data-remote-name')).toBe(
      'inside',
    );
  });

  it('tells the others the selected range with its top left cell first', async () => {
    editorServer(sheet, nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    const live = latestFakeLive();
    live.join(3);

    await user.click(cellOf('C3'));
    await user.keyboard('{Shift>}{ArrowUp}{ArrowLeft}{/Shift}');

    expect(live.selections.at(-1)).toEqual({
      from: { row: 1, column: 1 },
      to: { row: 2, column: 2 },
    });
  });

  it('tells that the sheet was deleted by someone else', async () => {
    editorServer(sheet, nextVersions());
    openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });

    latestFakeLive().closeSheet();

    expect(
      await screen.findByText(
        'Цю таблицю видалили або ваш доступ до неї забрали. Зміни в ній більше не зберігаються.',
      ),
    ).toBeTruthy();
  });

  it('closes an open edit and keeps its text when the role drops to viewer', async () => {
    editorServer(sheet, nextVersions());
    const user = openApp(editorPath);
    const editor = await openEditor(user, 'B2');
    await user.type(editor, 'чернетка');

    act(() => latestFakeLive().changeRole('VIEWER'));

    expect(screen.queryByRole('textbox', { name: 'Комірка B2' })).toBeNull();
    expect((await screen.findByText(/чернетка/)).textContent).toContain('B2');
    expect(screen.getByRole('grid').getAttribute('aria-readonly')).toBe('true');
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

    await waitFor(() => expect(shownIn('B1')).toBe('4'));
    await editCell(user, 'A1', '2,5');
    await user.keyboard('{Enter}');

    await waitFor(() => expect(shownIn('B1')).toBe('5'));
    expect(shownIn('A1')).toBe('2,5');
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
    await waitFor(() => expect(shownIn('B1')).toBe('1,5'));
    expect(await openEditor(user, 'B1')).toHaveProperty('value', '=SUM(1,5;A2)');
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
    expect(shownIn('B1')).toBe('');
    expect(server.count(operationsRoute)).toBe(0);
  });
});

describe('selection and keyboard', () => {
  async function openGrid(cells = sheet().cells, rowCount = 1000) {
    const server = editorServer(() => sheet({ cells, rowCount }), nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    await user.click(cellOf('A1'));
    return { server, user };
  }

  it('selects with one click and moves and extends the selection with the keyboard', async () => {
    const { user } = await openGrid();

    expect(screen.queryByRole('textbox', { name: /^Комірка/ })).toBeNull();
    await user.keyboard('{ArrowDown}{ArrowRight}');
    expect(nameBox()).toBe('B2');
    expect(document.activeElement).toBe(cellOf('B2'));

    await user.keyboard('{Shift>}{ArrowDown}{ArrowRight}{/Shift}');
    expect(nameBox()).toBe('B2:C3');
    expect(cellOf('C3').getAttribute('aria-selected')).toBe('true');
    expect(cellOf('A1').getAttribute('aria-selected')).toBe('false');

    await user.keyboard('{Tab}{Tab}{Shift>}{Tab}{/Shift}');
    expect(nameBox()).toBe('C2');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(nameBox()).toBe('C1');
    await user.keyboard('{End}');
    expect(nameBox()).toBe('Z1');
    await user.keyboard('{Home}');
    expect(nameBox()).toBe('A1');
    await user.keyboard('{Shift>}');
    await user.click(cellOf('C3'));
    await user.keyboard('{/Shift}');
    expect(nameBox()).toBe('A1:C3');
  });

  it('jumps to rows that are not shown and focuses the cell once it is there', async () => {
    const { user } = await openGrid(
      [...rows(3), { row: 1499, column: 3, content: 'Кінець' }],
      2000,
    );

    await user.keyboard('{Control>}{End}{/Control}');
    expect(nameBox()).toBe('D1500');
    await waitFor(() => expect(document.activeElement).toBe(cellOf('D1500')));

    await user.keyboard('{Control>}{Home}{/Control}');
    expect(nameBox()).toBe('A1');
    await waitFor(() => expect(document.activeElement).toBe(cellOf('A1')));

    await user.keyboard('{PageDown}{PageDown}');
    expect(Number(nameBox()?.slice(1))).toBeGreaterThan(3);
    await user.keyboard('{Control>}a{/Control}');
    expect(nameBox()).toBe('A1:Z2000');
  });

  it('does not render the content of any cell when the selection moves', async () => {
    const { user } = await openGrid(rows(30));
    vi.mocked(displayCell).mockClear();

    await user.keyboard('{ArrowDown}{ArrowDown}{Shift>}{ArrowRight}{ArrowDown}{/Shift}{ArrowUp}');
    await user.click(cellOf('C5'));

    expect(nameBox()).toBe('C5');
    expect(displayCell).not.toHaveBeenCalled();
  });

  it('replaces the content by typing and saves and moves with an arrow', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('Нове{ArrowRight}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 0, column: 0, content: 'Нове' }] },
    });
    expect(nameBox()).toBe('B1');
  });

  it('starts editing with a letter typed through AltGr, which reports Ctrl and Alt', async () => {
    await openGrid();

    fireEvent.keyDown(cellOf('A1'), { key: 'ґ', ctrlKey: true, altKey: true });

    expect(screen.getByRole('textbox', { name: 'Комірка A1' })).toHaveProperty('value', '');
  });

  it('starts nothing for a Ctrl shortcut', async () => {
    await openGrid();

    fireEvent.keyDown(cellOf('A1'), { key: 'b', ctrlKey: true });

    expect(screen.queryByRole('textbox', { name: 'Комірка A1' })).toBeNull();
  });

  it('keeps arrows inside the text after F2 and opens the content with a double click', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('{F2}{ArrowLeft}{ArrowLeft}Х');
    const input = screen.getByRole('textbox', { name: 'Комірка A1' });
    expect(input).toHaveProperty('value', 'ДохХід');
    await user.keyboard('{Escape}');
    expect(document.activeElement).toBe(cellOf('A1'));

    await user.dblClick(cellOf('A1'));
    expect(screen.getByRole('textbox', { name: 'Комірка A1' })).toHaveProperty('value', 'Дохід');
    await user.keyboard('{Escape}');
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('saves the open editor when another cell is clicked and selects that cell', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('Нове');
    await user.click(cellOf('B2'));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 0, column: 0, content: 'Нове' }] },
    });
    expect(nameBox()).toBe('B2');
    expect(screen.queryByRole('textbox', { name: /^Комірка/ })).toBeNull();
  });

  it('keeps the typed text when a word inside the open editor is double-clicked', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('{F2} нове слово');
    const input = screen.getByRole('textbox', { name: 'Комірка A1' });
    await user.dblClick(input);

    expect(screen.getByRole('textbox', { name: 'Комірка A1' })).toHaveProperty(
      'value',
      'Дохід нове слово',
    );
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('keeps an unfinished formula open when another cell is double-clicked', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('=SUM(1');
    await user.dblClick(cellOf('C3'));

    const input = screen.getByRole('textbox', { name: 'Комірка A1' });
    expect(input).toHaveProperty('value', '=SUM(1');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(nameBox()).toBe('A1');
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('puts the clicked cell into a formula, replaces it on the next click and then saves', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('=SUM(');
    await user.click(cellOf('C3'));
    const input = screen.getByRole('textbox', { name: 'Комірка A1' });
    expect(input).toHaveProperty('value', '=SUM(C3');
    await user.click(cellOf('B2'));
    expect(input).toHaveProperty('value', '=SUM(B2');
    expect(cellOf('B2').querySelector('[data-reference]')).not.toBeNull();
    expect(server.count(operationsRoute)).toBe(0);

    await user.keyboard(')');
    await user.click(cellOf('C3'));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 0, column: 0, content: '=SUM(B2)' }] },
    });
    expect(nameBox()).toBe('C3');
  });

  it('completes a function name with Enter without saving and then shows its parameters', async () => {
    const { server, user } = await openGrid();

    await user.keyboard('=su');
    expect(screen.getByRole('option', { name: 'SUM' })).toBeTruthy();
    await user.keyboard('{Enter}');

    const input = screen.getByRole('textbox', { name: 'Комірка A1' });
    expect(input).toHaveProperty('value', '=SUM(');
    expect(server.count(operationsRoute)).toBe(0);
    await user.keyboard('1;');
    expect(document.querySelector('[data-formula-hint]')?.textContent).toBe(
      'SUM(значення1; [значення2; …])',
    );
  });

  it('edits the active cell in the formula bar, which shows content in the user language', async () => {
    const { server, user } = await openGrid([{ row: 1, column: 0, content: '=SUM(1.5,A1)' }]);
    const bar = screen.getByRole('textbox', { name: 'Вміст комірки' });

    await user.keyboard('{ArrowDown}');
    expect(bar).toHaveProperty('value', '=SUM(1,5;A1)');

    await user.click(bar);
    await user.clear(bar);
    await user.type(bar, '=2,5*2{Enter}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 1, column: 0, content: '=2.5*2' }] },
    });
    expect(nameBox()).toBe('A3');
    await waitFor(() => expect(shownIn('A2')).toBe('5'));
  });

  it('clears the filled cells of a range as one operation', async () => {
    const { server, user } = await openGrid([
      ...rows(3),
      { row: 1, column: 1, content: 'b' },
      { row: 5, column: 0, content: 'outside' },
    ]);

    await user.keyboard('{Shift>}{ArrowDown}{ArrowDown}{ArrowRight}{/Shift}{Delete}');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    const body = server.last(operationsRoute)?.body as { change: { cells: unknown[] } };
    expect(body.change.cells).toHaveLength(4);
    expect(body.change.cells).toEqual(
      expect.arrayContaining([
        { row: 0, column: 0, content: '' },
        { row: 1, column: 1, content: '' },
      ]),
    );
    expect(shownIn('A2')).toBe('');
    expect(shownIn('A6')).toBe('outside');
  });

  it('refuses to clear more than 10,000 cells with a notice', async () => {
    const { server, user } = await openGrid(rows(10_001), 11_000);

    await user.keyboard('{Control>}a{/Control}{Delete}');

    expect(
      await screen.findByText('Одна дія може змінити щонайбільше 10 000 комірок. Виділіть менше.'),
    ).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(0);
    expect(shownIn('A1')).toBe('1');
  });
});

describe('copy, cut and paste', () => {
  async function openGrid(cells: SheetContent['cells'], role: SheetContent['role'] = 'OWNER') {
    const server = editorServer(() => sheet({ cells, role }), nextVersions());
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    await user.click(cellOf('A1'));
    return { server, user };
  }

  function copyFromFocused(kind: 'copy' | 'cut'): string | undefined {
    const data = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    const target = document.activeElement ?? document.body;
    act(() => {
      if (kind === 'copy') fireEvent.copy(target, { clipboardData });
      else fireEvent.cut(target, { clipboardData });
    });
    return data.get('text/plain');
  }

  function sentCells(server: ReturnType<typeof editorServer>) {
    return (server.last(operationsRoute)?.body as { change: { cells: unknown[] } }).change.cells;
  }

  it('copies shown values as TSV and pastes formulas with shifted references', async () => {
    const { server, user } = await openGrid([
      { row: 0, column: 0, content: '1.5' },
      { row: 0, column: 1, content: '=A1*2' },
      { row: 0, column: 2, content: 'say "hi"' },
    ]);
    await waitFor(() => expect(shownIn('B1')).toBe('3'));

    await user.keyboard('{Shift>}{ArrowRight}{ArrowRight}{ArrowDown}{/Shift}');
    const copied = copyFromFocused('copy');
    expect(copied).toBe('1,5\t3\t"say ""hi"""');

    await user.click(cellOf('A3'));
    await user.paste(copied ?? '');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(sentCells(server)).toEqual([
      { row: 2, column: 0, content: '1.5' },
      { row: 2, column: 1, content: '=A3*2' },
      { row: 2, column: 2, content: 'say "hi"' },
    ]);
    expect(nameBox()).toBe('A3:C3');
  });

  it('reads text from outside as typed, with Ukrainian decimals and line breaks as spaces', async () => {
    const { server, user } = await openGrid([]);

    await user.paste('1,5\t"two\nlines"\r\n=SUM(1,5;A1)\t');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(sentCells(server)).toEqual([
      { row: 0, column: 0, content: '1.5' },
      { row: 0, column: 1, content: 'two lines' },
      { row: 1, column: 0, content: '=SUM(1.5,A1)' },
    ]);
  });

  it('pastes nothing when a pasted formula is broken and names the cell', async () => {
    const { server, user } = await openGrid([]);
    await user.click(cellOf('B2'));

    await user.paste('ok\t=1+*2');

    expect(await screen.findByText('Нічого не вставлено: у формулі для C2 помилка.')).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('refuses a paste that goes past column Z', async () => {
    const { server, user } = await openGrid([]);
    await user.keyboard('{End}');

    await user.paste('a\tb');

    expect(
      await screen.findByText('Вставлене не вміщається: таблиця закінчується на стовпці Z.'),
    ).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('moves cut cells in one all-or-nothing operation and makes formulas follow them', async () => {
    const { server, user } = await openGrid([
      { row: 0, column: 0, content: '7' },
      { row: 0, column: 5, content: '=A1+1' },
    ]);

    copyFromFocused('cut');
    expect(cellOf('A1').querySelector('[data-cut]')).not.toBeNull();
    expect(server.count(operationsRoute)).toBe(0);
    await user.click(cellOf('C5'));
    await user.paste('7');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({ allOrNothing: true });
    expect(sentCells(server)).toEqual(
      expect.arrayContaining([
        { row: 4, column: 2, content: '7' },
        { row: 0, column: 0, content: '' },
        { row: 0, column: 5, content: '=C5+1' },
      ]),
    );
    expect(sentCells(server)).toHaveLength(3);
    expect(document.querySelector('[data-cut]')).toBeNull();
    await waitFor(() => expect(shownIn('F1')).toBe('8'));
  });

  it('cancels a cut with Esc, and the next paste copies instead of moving', async () => {
    const { server, user } = await openGrid([{ row: 0, column: 0, content: '7' }]);

    const cut = copyFromFocused('cut');
    await user.keyboard('{Escape}');
    expect(document.querySelector('[data-cut]')).toBeNull();
    await user.click(cellOf('B1'));
    await user.paste(cut ?? '');

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(sentCells(server)).toEqual([{ row: 0, column: 1, content: '7' }]);
  });

  it('lets a viewer copy but not cut or paste', async () => {
    const { server, user } = await openGrid([{ row: 0, column: 0, content: '7' }], 'VIEWER');

    expect(copyFromFocused('copy')).toBe('7');
    copyFromFocused('cut');
    expect(document.querySelector('[data-cut]')).toBeNull();
    await user.paste('x');

    expect(shownIn('A1')).toBe('7');
    expect(server.count(operationsRoute)).toBe(0);
  });
});

describe('paste safety', () => {
  async function openGrid(
    cells: SheetContent['cells'],
    operate: Parameters<typeof editorServer>[1] = nextVersions(),
  ) {
    const server = editorServer(() => sheet({ cells }), operate);
    const user = openApp(editorPath);
    await screen.findByRole('grid', { name: 'Бюджет' });
    await user.click(cellOf('A1'));
    return { server, user };
  }

  function cutFocused(): string | undefined {
    const data = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => data.set(type, value),
      getData: (type: string) => data.get(type) ?? '',
    };
    act(() => {
      fireEvent.cut(document.activeElement ?? document.body, { clipboardData });
    });
    return data.get('text/plain');
  }

  function sentCells(server: ReturnType<typeof editorServer>) {
    return (server.last(operationsRoute)?.body as { change: { cells: unknown[] } }).change.cells;
  }

  it('does nothing from an old "move again" notice once its source has changed', async () => {
    let calls = 0;
    const { server, user } = await openGrid([{ row: 0, column: 0, content: '7' }], () => {
      calls++;
      if (calls === 1) {
        return reply(operationResultSchema, {
          version: 3,
          rejected: [{ row: 4, column: 2, content: 'Тарасове', changedBy: 'Тарас' }],
        });
      }
      return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
    });

    const first = cutFocused();
    await user.click(cellOf('C5'));
    await user.paste(first ?? '');
    const moveAgain = await screen.findByRole('button', { name: 'Перемістити ще раз' });

    await user.click(cellOf('A1'));
    const text = cutFocused();
    await user.click(cellOf('D1'));
    await user.paste(text ?? '');
    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    await waitFor(() => expect(shownIn('D1')).toBe('7'));

    await user.click(moveAgain);

    expect(
      await screen.findByText('Ці комірки вже змінилися, тому їх не переміщено ще раз.'),
    ).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(2);
    expect(shownIn('D1')).toBe('7');
  });

  it('moves again from the notice while the source is unchanged', async () => {
    let calls = 0;
    const { server, user } = await openGrid([{ row: 0, column: 0, content: '7' }], () => {
      calls++;
      if (calls === 1) {
        return reply(operationResultSchema, {
          version: 3,
          rejected: [{ row: 4, column: 2, content: 'Тарасове', changedBy: 'Тарас' }],
        });
      }
      return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
    });

    const text = cutFocused();
    await user.click(cellOf('C5'));
    await user.paste(text ?? '');
    await user.click(await screen.findByRole('button', { name: 'Перемістити ще раз' }));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    expect(server.last(operationsRoute)?.body).toMatchObject({ allOrNothing: true });
    expect(sentCells(server)).toEqual(
      expect.arrayContaining([
        { row: 4, column: 2, content: '7' },
        { row: 0, column: 0, content: '' },
      ]),
    );
  });

  it('joins conflicts into one notice whose button restores all of them', async () => {
    let calls = 0;
    const { server, user } = await openGrid([], (request) => {
      calls++;
      const body = request.body as { change: { cells: { row: number; column: number }[] } };
      if (calls > 5) return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
      return reply(operationResultSchema, {
        version: 2 + calls,
        rejected: body.change.cells.map(({ row, column }) => ({
          row,
          column,
          content: 'чуже',
          changedBy: row === 4 ? 'Микола' : 'Тарас',
        })),
      });
    });

    await user.paste('мій 1');
    const notices = () => within(screen.getByRole('list'));
    await waitFor(() =>
      notices().getByText('Не збережено вашу зміну в A1, бо її щойно змінили: Тарас.'),
    );
    for (let row = 2; row <= 5; row++) {
      await user.click(cellOf(`A${row}`));
      await user.paste(`мій ${row}`);
    }

    await waitFor(() =>
      notices().getByText(
        'Не збережено 5 ваших змін (A1, A2, A3…), бо їх щойно змінили: Тарас, Микола.',
      ),
    );
    expect(screen.getAllByRole('button', { name: 'Відновити мої значення' })).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Відновити мої значення' }));

    expect(document.activeElement).toBe(cellOf('A5'));
    await waitFor(() => expect(server.count(operationsRoute)).toBeGreaterThan(5));
    const restored = server.requests
      .filter(({ route }) => route === operationsRoute)
      .slice(5)
      .flatMap(
        (request) =>
          (
            request.body as {
              change: { cells: { row: number; column: number; content: string }[] };
            }
          ).change.cells,
      )
      .map(({ row, column, content }) => ({ row, column, content }));
    expect(restored).toHaveLength(5);
    expect(restored).toEqual(
      expect.arrayContaining([
        { row: 0, column: 0, content: 'мій 1' },
        { row: 4, column: 0, content: 'мій 5' },
      ]),
    );
    expect(screen.queryByRole('button', { name: 'Відновити мої значення' })).toBeNull();
  });

  it('does not restore a cell typed again after its conflict', async () => {
    let calls = 0;
    const { server, user } = await openGrid([], (request) => {
      calls++;
      const body = request.body as { change: { cells: { row: number; column: number }[] } };
      if (calls !== 1 && calls !== 3) {
        return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
      }
      return reply(operationResultSchema, {
        version: 2 + calls,
        rejected: body.change.cells.map(({ row, column }) => ({
          row,
          column,
          content: 'чуже',
          changedBy: 'Тарас',
        })),
      });
    });

    await user.click(cellOf('A3'));
    await user.paste('старе');
    await screen.findByText('Не збережено вашу зміну в A3, бо її щойно змінили: Тарас.', {
      selector: 'li p',
    });
    await user.paste('нове');
    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    await waitFor(() =>
      expect(
        screen.queryByText('Не збережено вашу зміну в A3, бо її щойно змінили: Тарас.', {
          selector: 'li p',
        }),
      ).toBeNull(),
    );
    await user.click(cellOf('A4'));
    await user.paste('моє A4');
    await screen.findByText('Не збережено вашу зміну в A4, бо її щойно змінили: Тарас.', {
      selector: 'li p',
    });

    await user.click(screen.getByRole('button', { name: 'Відновити моє значення' }));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(4));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 3, column: 0, content: 'моє A4' }] },
    });
    expect(shownIn('A3')).toBe('нове');
  });

  it('returns focus to the active cell when a notice is closed', async () => {
    const { user } = await openGrid([], () =>
      reply(operationResultSchema, {
        version: 3,
        rejected: [{ row: 0, column: 0, content: 'чуже', changedBy: 'Тарас' }],
      }),
    );

    await user.paste('моє');
    await user.click(await screen.findByRole('button', { name: 'Закрити' }));
    expect(document.activeElement).toBe(cellOf('A1'));
  });

  it('restores more than 10,000 joined cells in parts from one button', async () => {
    let calls = 0;
    const { server, user } = await openGrid([], (request) => {
      calls++;
      const body = request.body as { change: { cells: { row: number; column: number }[] } };
      if (calls > 2) return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
      return reply(operationResultSchema, {
        version: 2 + calls,
        rejected: body.change.cells.map(({ row, column }) => ({
          row,
          column,
          content: 'чуже',
          changedBy: 'Тарас',
        })),
      });
    });
    const block = Array.from({ length: 462 }, (_, row) =>
      Array.from({ length: 13 }, (_, column) => `${row}.${column}`).join('\t'),
    ).join('\n');

    await user.paste(block);
    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    await user.click(cellOf('N1'));
    await user.paste(block);
    const restore = await screen.findByRole('button', { name: 'Відновити мої значення' });
    expect(screen.getByText(/Не збережено 12012 ваших змін/, { selector: 'li p' })).toBeTruthy();

    await user.click(restore);

    await waitFor(() => expect(server.count(operationsRoute)).toBe(4));
    const parts = server.requests
      .filter(({ route }) => route === operationsRoute)
      .slice(2)
      .map((request) => (request.body as { change: { cells: unknown[] } }).change.cells.length);
    expect(parts).toEqual([10_000, 2_012]);
    expect(screen.queryByText(/Одна дія може змінити/)).toBeNull();
  }, 30_000);

  it('keeps only the latest value of a cell refused twice', async () => {
    let calls = 0;
    const { server, user } = await openGrid([], (request) => {
      calls++;
      const body = request.body as { change: { cells: { row: number; column: number }[] } };
      if (calls > 2) return reply(operationResultSchema, { version: 2 + calls, rejected: [] });
      return reply(operationResultSchema, {
        version: 2 + calls,
        rejected: body.change.cells.map(({ row, column }) => ({
          row,
          column,
          content: 'чуже',
          changedBy: 'Тарас',
        })),
      });
    });

    await user.paste('перше');
    await screen.findByText('Не збережено вашу зміну в A1, бо її щойно змінили: Тарас.');
    await user.paste('друге');
    await waitFor(() => expect(server.count(operationsRoute)).toBe(2));
    await user.click(await screen.findByRole('button', { name: 'Відновити моє значення' }));

    await waitFor(() => expect(server.count(operationsRoute)).toBe(3));
    expect(server.last(operationsRoute)?.body).toMatchObject({
      change: { cells: [{ row: 0, column: 0, content: 'друге' }] },
    });
  });

  it('refuses a paste of 150,000 lines with a notice', async () => {
    const { server, user } = await openGrid([]);

    await user.paste(Array.from({ length: 150_000 }, (_, line) => `${line}`).join('\n'));

    expect(
      await screen.findByText(
        'Вставлене не вміщається: у таблиці може бути щонайбільше 100 000 рядків.',
      ),
    ).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(0);
  });

  it('knows its own copy when the clipboard gives Windows line breaks', async () => {
    const { server, user } = await openGrid([
      { row: 0, column: 0, content: '7' },
      { row: 1, column: 0, content: '=A1+1' },
    ]);

    await user.keyboard('{Shift>}{ArrowDown}{/Shift}');
    const text = cutFocused() ?? '';
    await user.click(cellOf('C5'));
    await user.paste(`${text.replaceAll('\n', '\r\n')}\r\n`);

    await waitFor(() => expect(server.count(operationsRoute)).toBe(1));
    expect(server.last(operationsRoute)?.body).toMatchObject({ allOrNothing: true });
    expect(sentCells(server)).toEqual(
      expect.arrayContaining([
        { row: 4, column: 2, content: '7' },
        { row: 5, column: 2, content: '=C5+1' },
        { row: 0, column: 0, content: '' },
        { row: 1, column: 0, content: '' },
      ]),
    );
  });

  it('names the cell when pasted text is longer than a cell can hold', async () => {
    const { server, user } = await openGrid([]);

    await user.paste(`ok\t${'x'.repeat(2_001)}`);

    expect(
      await screen.findByText('Нічого не вставлено: текст для B1 довший за 2000 символів.'),
    ).toBeTruthy();
    expect(server.count(operationsRoute)).toBe(0);
  });
});
