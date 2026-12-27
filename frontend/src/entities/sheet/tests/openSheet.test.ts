import { CHANGED_CELLS_MAX } from '@gridly/shared/document';
import type {
  LoggedOperation,
  MissedOperations,
  SheetContent,
  SheetRequest,
  OperationResult,
} from '@gridly/shared/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@entities/http';
import { createFakeLive, OWN_PARTICIPANT_ID } from '@/tests/testLive';
import { createTestSheetServer, type TestSheetServer } from '@/tests/testSheetServer';
import { createCalculation, type Calculation } from '@entities/sheet/calc/calculation';
import {
  createOpenSheet,
  INTERNAL_ERROR_RETRIES,
  type Conflict,
  type FormatsRefused,
  type StructureRefused,
  type UndoOutcome,
} from '@entities/sheet/store/openSheet';

type Send = (operation: SheetRequest) => Promise<OperationResult>;

interface OpenOptions {
  calculation?: Calculation;
  server?: TestSheetServer;
  send?: (server: TestSheetServer) => Send;
  fetchMissed?: (server: TestSheetServer) => (after: number) => Promise<MissedOperations>;
  role?: SheetContent['role'];
  onFormatsRefused?: (refused: FormatsRefused) => void;
}

function holdable() {
  let release = () => {};
  let held = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    wait: () => held,
    release: () => release(),
    hold: () => {
      held = new Promise<void>((resolve) => {
        release = resolve;
      });
    },
  };
}

async function openSheet({
  calculation = createCalculation(),
  server = createTestSheetServer(),
  send,
  fetchMissed,
  role,
  onFormatsRefused,
}: OpenOptions = {}) {
  const live = createFakeLive();
  const answers = holdable();
  const conflicts: Conflict[] = [];
  const structureRefusals: StructureRefused[] = [];
  const incompleteUndos: UndoOutcome[] = [];
  const pushed: LoggedOperation[] = [];
  server.onAccepted((operation) => pushed.push(operation));
  const sheet = createOpenSheet({
    load: () => Promise.resolve(server.load(role)),
    send:
      send?.(server) ??
      (async (operation) => {
        await answers.wait();
        return server.apply(operation, 'Olena');
      }),
    fetchMissed: fetchMissed?.(server) ?? ((after) => Promise.resolve(server.fetchMissed(after))),
    live,
    onConflict: (conflict) => conflicts.push(conflict),
    onStructureRefused: (refused) => structureRefusals.push(refused),
    onUndoIncomplete: (outcome) => incompleteUndos.push(outcome),
    ...(onFormatsRefused && { onFormatsRefused }),
    calculation,
    retryDelayMs: 0,
  });
  await sheet.start();
  live.join(server.version);

  return {
    server,
    sheet,
    live,
    conflicts,
    structureRefusals,
    incompleteUndos,
    answers,
    pushAll: () => {
      for (const operation of pushed.splice(0)) live.push(operation);
    },
    sendAll: async () => {
      answers.release();
      await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    },
  };
}

function recordCell(sheet: ReturnType<typeof createOpenSheet>, row: number, column: number) {
  const seen = [sheet.getCell(row, column)];
  sheet.subscribe(() => {
    const content = sheet.getCell(row, column);
    if (seen.at(-1) !== content) seen.push(content);
  });
  return seen;
}

describe('conflicts', () => {
  it('does not overwrite a cell someone changed while an edit of it waited in the queue', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'mine A1', 0);
    sheet.edit(0, 1, 'mine B1', 0);
    server.editBy('Taras', { row: 0, column: 1, content: 'his B1' });

    await sendAll();

    expect(server.contentOf(0, 0)).toBe('mine A1');
    expect(server.contentOf(0, 1)).toBe('his B1');
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 0,
            column: 1,
            yourContent: 'mine B1',
            refusedAt: expect.any(Number) as number,
            deleted: false,
          },
        ],
        changedBy: ['Taras'],
        moved: false,
        operationId: expect.any(String) as string,
      },
    ]);
    await vi.waitFor(() => expect(sheet.getCell(0, 1)).toBe('his B1'));
  });

  it('does not overwrite the winner with a second edit made before the conflict was known', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'first', 0);
    sheet.edit(0, 0, 'second', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });

    await sendAll();

    expect(server.contentOf(0, 0)).toBe('his');
    expect(conflicts.flatMap(({ cells }) => cells.map(({ yourContent }) => yourContent))).toEqual([
      'first',
      'second',
    ]);
  });

  it('saves several own edits of one cell, also when someone changed another cell', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'first', 0);
    sheet.edit(0, 0, 'second', 0);
    sheet.edit(0, 2, 'other', 0);
    sheet.edit(0, 0, 'third', 0);
    server.editBy('Taras', { row: 5, column: 5, content: 'his' });

    await sendAll();

    expect(server.contentOf(0, 0)).toBe('third');
    expect(server.contentOf(0, 2)).toBe('other');
    expect(conflicts).toEqual([]);
  });

  it('restores a rejected value over the one that won', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'mine', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    await sendAll();

    sheet.restore(conflicts[0]!);
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('mine');
    expect(sheet.getCell(0, 0)).toBe('mine');
  });

  it('does not restore over a cell changed again since the conflict', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'old mine', 0);
    sheet.edit(0, 1, 'mine B1', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    server.editBy('Taras', { row: 0, column: 1, content: 'his B1' });
    await sendAll();
    const [first, second] = conflicts;

    sheet.edit(0, 0, 'new mine', sheet.getVersion());
    await sendAll();
    expect(sheet.restore({ ...first!, cells: [...first!.cells, ...second!.cells] })).toBeNull();
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('new mine');
    expect(server.contentOf(0, 1)).toBe('mine B1');
  });

  async function refusedCopies(content: (row: number, column: number) => string, rows: number) {
    const opened = await openSheet();
    const { sheet, conflicts, server, sendAll } = opened;
    sheet.edit(0, 0, 'mine', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    await sendAll();
    const conflict = conflicts[0]!;
    const cell = conflict.cells[0]!;
    const cells = Array.from({ length: rows }, (_, row) =>
      Array.from({ length: 26 }, (_, column) => ({
        ...cell,
        row,
        column,
        yourContent: content(row, column),
      })),
    ).flat();
    const sizes: number[] = [];
    server.onAccepted((operation) => {
      if (operation.change.type === 'SET_CONTENT') sizes.push(operation.change.cells.length);
    });
    return { ...opened, refused: { ...conflict, cells }, sizes };
  }

  it('restores more cells than one action may change in parts', async () => {
    const { sheet, server, sendAll, refused, sizes } = await refusedCopies(
      (row, column) => `${row}:${column}`,
      462,
    );

    expect(sheet.restore(refused)).toBeNull();
    await sendAll();

    expect(sizes.every((size) => size <= CHANGED_CELLS_MAX)).toBe(true);
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBe(462 * 26);
    expect(server.contentOf(0, 0)).toBe('0:0');
    expect(server.contentOf(461, 25)).toBe('461:25');
  });

  it('restores long values in parts that fit one request', async () => {
    const { sheet, server, sendAll, refused, sizes } = await refusedCopies(
      (row, column) => `${row}:${column}:`.padEnd(2000, 'ї'),
      24,
    );

    expect(sheet.restore(refused)).toBeNull();
    await sendAll();

    expect(sizes.length).toBeGreaterThan(1);
    expect(server.contentOf(23, 25)?.startsWith('23:25:')).toBe(true);
  });

  it('reports a conflict when somebody changed the cell after its editor was opened', async () => {
    const { server, sheet, conflicts, pushAll, sendAll } = await openSheet();
    const openedAt = sheet.getVersion();
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    pushAll();
    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('his'));

    sheet.edit(0, 0, 'typed meanwhile', openedAt);
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('his');
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 0,
            column: 0,
            yourContent: 'typed meanwhile',
            refusedAt: expect.any(Number) as number,
            deleted: false,
          },
        ],
        changedBy: ['Taras'],
        moved: false,
        operationId: expect.any(String) as string,
      },
    ]);
  });

  it('saves over an own earlier edit of the cell made after the editor was opened', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    const openedAt = sheet.getVersion();
    sheet.edit(0, 0, 'first', openedAt);
    await sendAll();

    sheet.edit(0, 0, 'second', openedAt);
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('second');
    expect(conflicts).toEqual([]);
  });

  it('opens a cell showing an own waiting edit at the version that edit was based on', async () => {
    const { server, sheet, conflicts, pushAll, sendAll } = await openSheet();
    sheet.edit(0, 0, 'first', sheet.versionSeenAt(0, 0));
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    pushAll();
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(1));
    expect(sheet.getCell(0, 0)).toBe('first');

    sheet.edit(0, 0, 'second', sheet.versionSeenAt(0, 0));
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('his');
    expect(conflicts.flatMap(({ cells }) => cells.map(({ yourContent }) => yourContent))).toEqual([
      'first',
      'second',
    ]);
  });

  it('saves an edit over an own waiting edit once that one is accepted', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'first', sheet.versionSeenAt(0, 0));
    server.editBy('Taras', { row: 5, column: 5, content: 'elsewhere' });

    sheet.edit(0, 0, 'second', sheet.versionSeenAt(0, 0));
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('second');
    expect(conflicts).toEqual([]);
  });

  it('restores at the version shown when the button was pressed', async () => {
    let online = true;
    const { server, sheet, conflicts, pushAll } = await openSheet({
      send: (sheetServer) => (operation) =>
        online
          ? Promise.resolve(sheetServer.apply(operation, 'Olena'))
          : Promise.reject(new TypeError('Failed to fetch')),
    });
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    sheet.edit(0, 0, 'mine', 0);
    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('his'));
    online = false;

    sheet.restore(conflicts[0]!);
    server.editBy('Iryna', { row: 0, column: 0, content: 'third' });
    pushAll();
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(2));
    online = true;
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));

    expect(server.contentOf(0, 0)).toBe('third');
    expect(conflicts.at(-1)).toEqual({
      cells: [
        {
          row: 0,
          column: 0,
          yourContent: 'mine',
          refusedAt: expect.any(Number) as number,
          deleted: false,
        },
      ],
      changedBy: ['Iryna'],
      moved: false,
      operationId: expect.any(String) as string,
    });
  });
});

describe('live changes', () => {
  it('shows a pushed edit of another user and recalculates formulas', async () => {
    const { server, sheet, pushAll, sendAll } = await openSheet();
    sheet.edit(0, 1, '=A1*2', 0);
    await sendAll();

    server.editBy('Taras', { row: 0, column: 0, content: '21' });
    pushAll();

    await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(42));
    expect(sheet.getCell(0, 0)).toBe('21');
    expect(sheet.getVersion()).toBe(2);
  });

  it.each([
    ['the answer comes first', ['answer', 'push']],
    ['the push comes first', ['push', 'answer']],
    ['the push is lost', ['answer']],
  ] as const)('ends with the edit and never shows the old value when %s', async (_case, steps) => {
    const answers = holdable();
    const { server, sheet, live } = await openSheet({
      send: (sheetServer) => async (operation) => {
        const answer = sheetServer.apply(operation, 'Olena');
        await answers.wait();
        return answer;
      },
    });
    const pushed: LoggedOperation[] = [];
    server.onAccepted((operation) => pushed.push(operation));
    server.editBy('Taras', { row: 0, column: 0, content: 'old' });
    live.push(pushed.shift()!);
    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('old'));
    const seen = recordCell(sheet, 0, 0);
    let answered = Promise.resolve();

    sheet.edit(0, 0, 'mine', 1);
    for (const step of steps) {
      if (step === 'answer') {
        answers.release();
        answered = vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
        await answered;
      } else {
        await vi.waitFor(() => expect(pushed).toHaveLength(1));
        live.push(pushed[0]!);
      }
    }
    await answered;

    expect(sheet.getVersion()).toBe(2);
    expect(sheet.getCell(0, 0)).toBe('mine');
    expect(seen).toEqual(['old', 'mine']);
  });

  it('applies an operation that arrives early only after fetching the ones before it', async () => {
    const { server, sheet, live } = await openSheet();
    const pushed: LoggedOperation[] = [];
    server.onAccepted((operation) => pushed.push(operation));
    server.editBy('Taras', { row: 0, column: 0, content: '1' });
    server.editBy('Taras', { row: 0, column: 0, content: '2' });
    server.editBy('Taras', { row: 0, column: 1, content: 'B' });

    live.push(pushed[2]!);

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(3));
    expect(sheet.getCell(0, 0)).toBe('2');
    expect(sheet.getCell(0, 1)).toBe('B');
  });

  it('applies two operations that arrive in swapped order in their own order', async () => {
    const { server, sheet, live } = await openSheet();
    const pushed: LoggedOperation[] = [];
    server.onAccepted((operation) => pushed.push(operation));
    server.editBy('Taras', { row: 0, column: 0, content: 'first' });
    server.editBy('Iryna', { row: 0, column: 0, content: 'second' });

    live.push(pushed[1]!);
    live.push(pushed[0]!);

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(2));
    expect(sheet.getCell(0, 0)).toBe('second');
  });

  it('ignores the echo of an own operation that was already applied from the answer', async () => {
    const { server, sheet, live, sendAll } = await openSheet();
    const pushed: LoggedOperation[] = [];
    server.onAccepted((operation) => pushed.push(operation));
    sheet.edit(0, 0, 'mine', 0);
    await sendAll();
    server.editBy('Taras', { row: 0, column: 1, content: 'his' });
    const seen = recordCell(sheet, 0, 0);

    live.push(pushed[0]!);
    live.push(pushed[1]!);

    await vi.waitFor(() => expect(sheet.getCell(0, 1)).toBe('his'));
    expect(sheet.getVersion()).toBe(2);
    expect(sheet.getCell(0, 0)).toBe('mine');
    expect(seen).toEqual(['mine']);
  });

  it('reloads the whole sheet when it is more than 200 operations behind', async () => {
    const { server, sheet, live } = await openSheet();
    for (let row = 0; row < 205; row++)
      server.editBy('Taras', { row, column: 0, content: `${row}` });

    live.join(server.version);

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(205));
    expect(sheet.getCell(204, 0)).toBe('204');
  });

  it('recalculates waiting edits that a reload moved to other rows', async () => {
    const { server, sheet, live } = await openSheet();
    sheet.edit(4, 0, '49');
    sheet.edit(5, 0, '54');
    await vi.waitFor(() => expect(sheet.getValue(5, 0)).toBe(54));
    server.changeStructureBy('Taras', { type: 'INSERT_ROWS', at: 0, count: 1 });
    for (let row = 20; row < 221; row++) server.editBy('Taras', { row, column: 1, content: 'x' });

    live.join(server.version);

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(server.version));
    expect(sheet.getCell(5, 0)).toBe('49');
    await vi.waitFor(() => expect(sheet.getValue(5, 0)).toBe(49));
  });

  it('sends edits made offline after the connection is back and catches up', async () => {
    let online = false;
    const { server, sheet, live } = await openSheet({
      send: (sheetServer) => async (operation) => {
        await Promise.resolve();
        if (!online) throw new TypeError('Failed to fetch');
        return sheetServer.apply(operation, 'Olena');
      },
    });
    live.lose();
    sheet.edit(0, 0, 'offline A1', 0);
    sheet.edit(3, 3, 'offline D4', 0);
    server.editBy('Taras', { row: 1, column: 0, content: 'his A2' });
    await vi.waitFor(() => expect(sheet.getView().offline).toBe(true));
    expect(sheet.getView().liveDown).toBe(true);

    online = true;
    live.join(server.version);

    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(server.version));
    expect(server.cells()).toEqual([
      { row: 0, column: 0, content: 'offline A1' },
      { row: 1, column: 0, content: 'his A2' },
      { row: 3, column: 3, content: 'offline D4' },
    ]);
    expect([0, 1, 3].map((row) => sheet.getCell(row, row === 3 ? 3 : 0))).toEqual([
      'offline A1',
      'his A2',
      'offline D4',
    ]);
    expect(sheet.getView()).toMatchObject({ offline: false, liveDown: false });
  });

  it('keeps fetching missed operations after server errors without another event', async () => {
    let failures = 3;
    const server = createTestSheetServer();
    const { sheet, live } = await openSheet({
      server,
      fetchMissed: (sheetServer) => (after) => {
        if (failures-- > 0) return Promise.reject(new ApiError({ code: 'INTERNAL_ERROR' }));
        return Promise.resolve(sheetServer.fetchMissed(after));
      },
    });
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });

    live.join(server.version);

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(1));
    expect(sheet.getCell(0, 0)).toBe('his');
    expect(sheet.getView().error).toBeNull();
  });

  it('opens a cell that lost a conflict at the version of the winner it shows', async () => {
    const missed = holdable();
    const { server, sheet, conflicts, sendAll } = await openSheet({
      fetchMissed: (sheetServer) => async (after) => {
        await missed.wait();
        return sheetServer.fetchMissed(after);
      },
    });
    sheet.edit(0, 0, 'mine', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    await sendAll();
    expect(sheet.getCell(0, 0)).toBe('his');
    expect(sheet.getVersion()).toBe(0);

    sheet.edit(0, 0, 'after seeing his', sheet.versionSeenAt(0, 0));
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('after seeing his');
    expect(conflicts).toHaveLength(1);
  });

  it('marks the sheet as deleted when the server closes it', async () => {
    const { sheet, live } = await openSheet();

    live.closeSheet();

    expect(sheet.getView().deleted).toBe(true);
  });
});

describe('failures and rows', () => {
  it('retries an edit after a temporary server error', async () => {
    let failures = 2;
    const { server, sheet } = await openSheet({
      send: (sheetServer) => (operation) => {
        if (failures-- > 0) return Promise.reject(new ApiError({ code: 'INTERNAL_ERROR' }));
        return Promise.resolve(sheetServer.apply(operation, 'Olena'));
      },
    });

    sheet.edit(0, 0, 'kept', 0);

    await vi.waitFor(() => expect(server.contentOf(0, 0)).toBe('kept'));
    expect(sheet.getView().error).toBeNull();
  });

  it('drops an edit after the server error repeats too often', async () => {
    const { sheet } = await openSheet({
      send: () => () => Promise.reject(new ApiError({ code: 'INTERNAL_ERROR' })),
    });

    sheet.edit(0, 0, 'lost', 0);

    await vi.waitFor(() => expect(sheet.getView().error).toBe('INTERNAL_ERROR'));
    expect(sheet.getView().pending).toBe(0);
    expect(sheet.getCell(0, 0)).toBe('');
    expect(INTERNAL_ERROR_RETRIES).toBe(5);
  });

  it('counts rows from the server and the waiting edits, also after a rejection', async () => {
    const { server, sheet, sendAll } = await openSheet();
    sheet.edit(1499, 0, 'mine', 0);
    expect(sheet.getView().header?.rowCount).toBe(2000);
    server.editBy('Taras', { row: 1499, column: 0, content: 'his' });

    await sendAll();

    expect(server.rowCount).toBe(2000);
    await vi.waitFor(() => expect(sheet.getCell(1499, 0)).toBe('his'));
    expect(sheet.getView().header?.rowCount).toBe(2000);
  });

  it('shrinks back to the server rows when a waiting edit below them is dropped', async () => {
    const { sheet } = await openSheet({
      send: () => () => Promise.reject(new ApiError({ code: 'FORBIDDEN' })),
    });

    sheet.edit(2500, 0, 'refused', 0);

    await vi.waitFor(() => expect(sheet.getView().error).toBe('FORBIDDEN'));
    expect(sheet.getView().header?.rowCount).toBe(1000);
  });
});

describe('calculation', () => {
  it('recalculates dependents at once and again when the server rejects an edit', async () => {
    const { server, sheet, sendAll } = await openSheet();
    sheet.edit(0, 1, '=A1*2', 0);
    sheet.edit(0, 0, '10', 0);
    server.editBy('Taras', { row: 0, column: 0, content: '3' });
    await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(20));

    await sendAll();

    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('3'));
    await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(6));
  });

  it('forgets the values after a stopped calculation and calculates again on the next edit', async () => {
    const working = createCalculation();
    let stopNext = true;
    const { sheet, sendAll } = await openSheet({
      calculation: {
        calculate: (request) => {
          if (!stopNext) return working.calculate(request);
          stopNext = false;
          return Promise.resolve({ stopped: true });
        },
        dispose: () => working.dispose(),
      },
    });
    sheet.edit(0, 0, '=1+1', 0);
    await vi.waitFor(() => expect(sheet.getView().calculationStopped).toBe(true));
    expect(sheet.getValue(0, 0)).toBeUndefined();

    sheet.edit(0, 1, '=A1*3', 0);
    await sendAll();

    await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(6));
    expect(sheet.getValue(0, 0)).toBe(2);
    expect(sheet.getView().calculationStopped).toBe(false);
  });

  describe('presence', () => {
    const taras = {
      id: '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
      name: 'Taras',
      color: 2,
      selection: { from: { row: 2499, column: 2 }, to: { row: 2499, column: 2 } },
    };
    const me = { id: OWN_PARTICIPANT_ID, name: 'Olena', color: 0, selection: null };

    it('shows the other people with their cursors and leaves out its own connection', async () => {
      const { sheet, live } = await openSheet();

      live.showPresence([me, taras]);

      expect(sheet.presence.getOthers()).toEqual([taras]);
      expect(sheet.presence.cursorsAt(2499, 2).map(({ participant }) => participant)).toEqual([
        taras,
      ]);
      expect(sheet.presence.cursorsAt(0, 0)).toEqual([]);
    });

    it('keeps a list that arrived before the join answer', async () => {
      const server = createTestSheetServer();
      const live = createFakeLive();
      const sheet = createOpenSheet({
        load: () => Promise.resolve(server.load()),
        send: (operation) => Promise.resolve(server.apply(operation, 'Olena')),
        fetchMissed: (after) => Promise.resolve(server.fetchMissed(after)),
        live,
        onConflict: () => {},
        onStructureRefused: () => {},
        calculation: createCalculation(),
        retryDelayMs: 0,
      });
      await sheet.start();

      live.showPresence([me, taras]);
      live.join(0);

      expect(sheet.presence.getOthers()).toEqual([taras]);
    });

    it('forgets everyone when the connection is lost', async () => {
      const { sheet, live } = await openSheet();
      live.showPresence([me, taras]);

      live.lose();

      expect(sheet.presence.getOthers()).toEqual([]);
      expect(sheet.presence.cursorsAt(2499, 2)).toEqual([]);
    });

    it('does not notify cells about content when a cursor moves', async () => {
      const { sheet, live } = await openSheet();
      const contentListener = vi.fn();
      sheet.subscribe(contentListener);

      live.showPresence([me, taras]);

      expect(contentListener).not.toHaveBeenCalled();
    });

    it('sends a selected range once and nothing when focus leaves the grid', async () => {
      const { sheet, live } = await openSheet();
      const range = { from: { row: 4, column: 1 }, to: { row: 6, column: 3 } };

      sheet.select(range);
      sheet.select({ from: { row: 4, column: 1 }, to: { row: 6, column: 3 } });
      sheet.select(null);

      expect(live.selections).toEqual([range, null]);
    });

    it('sends no cursor for a viewer', async () => {
      const { sheet, live } = await openSheet({ role: 'VIEWER' });

      sheet.select({ from: { row: 4, column: 1 }, to: { row: 4, column: 1 } });

      expect(live.selections).toEqual([]);
    });
  });
});

describe('edits of many cells', () => {
  const row0 = (column: number, content: string) => ({ row: 0, column, content });

  it('saves the untouched cells of a range and reports the changed one in one notice', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    server.editBy('Taras', { row: 0, column: 1, content: 'his' });

    sheet.editCells(
      [row0(0, 'a'), row0(1, 'b'), row0(2, 'c')].map((cell) => ({ ...cell, openedAt: 0 })),
    );
    await sendAll();

    expect(server.cells()).toEqual([row0(0, 'a'), row0(1, 'his'), row0(2, 'c')]);
    expect(server.version).toBe(2);
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 0,
            column: 1,
            yourContent: 'b',
            refusedAt: expect.any(Number) as number,
            deleted: false,
          },
        ],
        changedBy: ['Taras'],
        moved: false,
        operationId: expect.any(String) as string,
      },
    ]);
    await vi.waitFor(() => expect(sheet.getCell(0, 1)).toBe('his'));
    expect(sheet.getCell(0, 0)).toBe('a');

    sheet.restore(conflicts[0]!);
    await sendAll();

    expect(server.contentOf(0, 1)).toBe('b');
  });

  it('tells whether an operation still waits for its answer', async () => {
    const { sheet, sendAll } = await openSheet();

    const move = crypto.randomUUID();
    sheet.editCells([row0(0, '7')], true, move);
    expect(sheet.isWaiting(move)).toBe(true);
    expect(sheet.isWaiting(crypto.randomUUID())).toBe(false);
    await sendAll();

    expect(sheet.isWaiting(move)).toBe(false);
  });

  it('changes nothing when a cell of a move was changed by someone else', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.editCells([row0(0, '7'), row0(5, '=A1')]);
    await sendAll();
    const seen = server.version;
    server.editBy('Taras', { row: 4, column: 2, content: 'his C5' });

    sheet.editCells(
      [
        { row: 4, column: 2, content: '7', openedAt: seen },
        { ...row0(0, ''), openedAt: seen },
        { ...row0(5, '=C5'), openedAt: seen },
      ],
      true,
    );
    expect(sheet.getCell(0, 5)).toBe('=C5');
    await sendAll();

    expect(server.cells()).toEqual(
      expect.arrayContaining([
        row0(0, '7'),
        row0(5, '=A1'),
        { row: 4, column: 2, content: 'his C5' },
      ]),
    );
    expect(server.version).toBe(seen + 1);
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 4,
            column: 2,
            yourContent: '7',
            refusedAt: expect.any(Number) as number,
            deleted: false,
          },
        ],
        changedBy: ['Taras'],
        moved: true,
        operationId: expect.any(String) as string,
      },
    ]);
    await vi.waitFor(() => expect(sheet.getCell(4, 2)).toBe('his C5'));
    expect(sheet.getCell(0, 0)).toBe('7');
    expect(sheet.getCell(0, 5)).toBe('=A1');
  });

  it('gives no conflict with an own waiting edit of a cell in the range', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'mine first', sheet.versionSeenAt(0, 0));
    server.editBy('Taras', { row: 0, column: 5, content: 'elsewhere' });

    sheet.editCells([
      { ...row0(0, 'range A1'), openedAt: sheet.versionSeenAt(0, 0) },
      { ...row0(1, 'range B1'), openedAt: sheet.versionSeenAt(0, 1) },
    ]);
    await sendAll();

    expect(server.contentOf(0, 0)).toBe('range A1');
    expect(server.contentOf(0, 1)).toBe('range B1');
    expect(conflicts).toEqual([]);
  });

  it('sends a range as one operation with a base version per cell only where it differs', async () => {
    const requests: SheetRequest[] = [];
    const { sheet, sendAll } = await openSheet({
      send: (sheetServer) => (operation) => {
        requests.push(operation);
        return Promise.resolve(sheetServer.apply(operation, 'Olena'));
      },
    });
    sheet.editCells([
      { ...row0(0, 'a'), openedAt: 0 },
      { ...row0(1, 'b'), openedAt: 0 },
      { ...row0(2, 'c'), openedAt: 3 },
    ]);
    await sendAll();

    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({
      baseVersion: 0,
      change: { cells: [row0(0, 'a'), row0(1, 'b'), { ...row0(2, 'c'), baseVersion: 3 }] },
    });
  });

  it('clears 10,000 cells as one version and refuses 10,001 before sending', async () => {
    const { server, sheet, sendAll } = await openSheet();
    const cells = (count: number) =>
      Array.from({ length: count }, (_, index) => ({
        row: Math.floor(index / 26),
        column: index % 26,
        content: 'x',
      }));

    expect(sheet.editCells(cells(10_001))).toBe('TOO_MANY_CELLS');
    expect(sheet.getView().pending).toBe(0);
    expect(sheet.editCells(cells(10_000))).toBeNull();
    await sendAll();

    expect(server.version).toBe(1);
    expect(server.cells()).toHaveLength(10_000);
  });

  it('sends 10,000 cells of 25 characters, which is about 0.8 MB of JSON', async () => {
    const { server, sheet, sendAll } = await openSheet();
    const cells = Array.from({ length: 10_000 }, (_, index) => ({
      row: Math.floor(index / 26),
      column: index % 26,
      content: 'y'.repeat(25),
    }));

    expect(sheet.editCells(cells)).toBeNull();
    await sendAll();

    expect(server.version).toBe(1);
  });

  it('refuses a request that would come close to the size limit', async () => {
    const { sheet } = await openSheet();
    const long = 'ї'.repeat(2_000);
    const cells = Array.from({ length: 230 }, (_, index) => ({
      row: index,
      column: 0,
      content: long,
    }));

    expect(sheet.editCells(cells)).toBe('REQUEST_TOO_LARGE');
    expect(sheet.getView().pending).toBe(0);
  });
});

describe('inserted and deleted rows', () => {
  const insertRows = (at: number, count = 1) => ({ type: 'INSERT_ROWS' as const, at, count });
  const deleteRows = (at: number, count = 1) => ({ type: 'DELETE_ROWS' as const, at, count });

  it('moves a waiting edit down with a row someone inserted above it', async () => {
    const { server, sheet, sendAll, pushAll } = await openSheet();
    sheet.edit(4, 0, 'mine');
    server.changeStructureBy('Taras', insertRows(1));
    pushAll();

    expect(sheet.getCell(5, 0)).toBe('mine');
    expect(sheet.getCell(4, 0)).toBe('');
    await sendAll();

    expect(server.cells()).toEqual([{ row: 5, column: 0, content: 'mine' }]);
    expect(sheet.getCell(5, 0)).toBe('mine');
    expect(sheet.getCell(4, 0)).toBe('');
  });

  it('reports a waiting edit whose row someone deleted, with its text and no restore', async () => {
    const { server, sheet, conflicts, sendAll, pushAll } = await openSheet();
    sheet.edit(4, 0, 'mine');
    server.changeStructureBy('Taras', deleteRows(4));
    pushAll();

    expect(sheet.getCell(4, 0)).toBe('');
    await sendAll();

    expect(server.cells()).toEqual([]);
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 4,
            column: 0,
            yourContent: 'mine',
            refusedAt: expect.any(Number) as number,
            deleted: true,
          },
        ],
        changedBy: ['Taras'],
        moved: false,
        operationId: expect.any(String) as string,
      },
    ]);
    expect(sheet.restore(conflicts[0]!)).toBeNull();
    expect(sheet.getView().pending).toBe(0);
  });

  it('rewrites formulas and keeps the computed values while the worker recalculates', async () => {
    const server = createTestSheetServer();
    server.editBy('Taras', { row: 0, column: 0, content: '5' });
    server.editBy('Taras', { row: 0, column: 1, content: '=A1*2' });
    const { sheet, pushAll } = await openSheet({ server });
    await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(10));
    const seen = [sheet.getValue(1, 1)];
    sheet.subscribe(() => {
      const value = sheet.getValue(1, 1);
      if (seen.at(-1) !== value) seen.push(value);
    });

    server.changeStructureBy('Taras', insertRows(0));
    pushAll();

    expect(sheet.getCell(1, 1)).toBe('=A2*2');
    expect(sheet.getValue(1, 1)).toBe(10);
    expect(sheet.getValue(0, 1)).toBeUndefined();
    sheet.edit(1, 0, '7');
    await vi.waitFor(() => expect(sheet.getValue(1, 1)).toBe(14));
    expect(seen).toEqual([undefined, 10, 14]);
  });

  it('repeats a request whose answer was lost unchanged after someone inserted a row', async () => {
    const requests: SheetRequest[] = [];
    let loseAnswer = true;
    const { server, sheet, pushAll } = await openSheet({
      send: (sheetServer) => (operation) => {
        requests.push(operation);
        const answer = sheetServer.apply(operation, 'Olena');
        if (!loseAnswer) return Promise.resolve(answer);
        loseAnswer = false;
        sheetServer.changeStructureBy('Taras', insertRows(0));
        return Promise.reject(new TypeError('Failed to fetch'));
      },
    });

    sheet.edit(2, 0, 'mine');
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    pushAll();

    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual(requests[0]);
    expect(server.cells()).toEqual([{ row: 3, column: 0, content: 'mine' }]);
    expect(sheet.getCell(3, 0)).toBe('mine');
    expect(sheet.getCell(2, 0)).toBe('');
  });

  it('reloads after a long absence and draws its waiting edit where the server will put it', async () => {
    const { server, sheet, live, answers } = await openSheet({
      fetchMissed: (sheetServer) => (after) =>
        Promise.resolve({ ...sheetServer.fetchMissed(after), operations: [] }),
    });
    sheet.edit(4, 0, 'mine');
    server.changeStructureBy('Taras', insertRows(0, 2));
    server.editBy('Taras', { row: 0, column: 0, content: 'top' });

    live.join(server.version);
    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('top'));

    expect(sheet.getCell(6, 0)).toBe('mine');
    expect(sheet.getCell(4, 0)).toBe('');
    answers.release();
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    expect(server.contentOf(6, 0)).toBe('mine');
    expect(sheet.getCell(6, 0)).toBe('mine');
  });

  it('learns the rows inserted between the missed list and the reloaded sheet', async () => {
    let insertedDuringReload = false;
    const { server, sheet, live, answers } = await openSheet({
      fetchMissed: (sheetServer) => (after) => {
        const missed = { ...sheetServer.fetchMissed(after), operations: [] };
        if (!insertedDuringReload) {
          insertedDuringReload = true;
          sheetServer.changeStructureBy('Taras', insertRows(0, 3));
        }
        return Promise.resolve(missed);
      },
    });
    sheet.edit(4, 0, 'mine');
    server.changeStructureBy('Taras', insertRows(0, 2));

    live.join(server.version);
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(2));

    expect(sheet.getCell(9, 0)).toBe('mine');
    answers.release();
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    expect(server.cells()).toEqual([{ row: 9, column: 0, content: 'mine' }]);
    expect(sheet.getCell(9, 0)).toBe('mine');
    expect(sheet.getCell(6, 0)).toBe('');
  });

  it('keeps its own edit marks in place when a row arrives live while it reloads', async () => {
    let fetches = 0;
    let pushLive = () => {};
    const { server, sheet, live, sendAll } = await openSheet({
      fetchMissed: (sheetServer) => (after) => {
        fetches++;
        const missed = { ...sheetServer.fetchMissed(after), operations: [] };
        if (fetches === 1) sheetServer.changeStructureBy('Taras', insertRows(0));
        if (fetches === 2) {
          sheetServer.changeStructureBy('Taras', insertRows(0));
          pushLive();
        }
        return Promise.resolve(missed);
      },
    });
    const pushed: LoggedOperation[] = [];
    server.onAccepted((operation) => pushed.push(operation));
    pushLive = () => {
      for (const operation of pushed.splice(0)) live.push(operation);
    };
    sheet.edit(4, 0, 'mine');
    await sendAll();
    server.changeStructureBy('Taras', insertRows(0, 2));
    pushed.splice(0);

    live.join(server.version);
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(4));

    expect(sheet.getCell(8, 0)).toBe('mine');
    expect(sheet.editedSince(8, 0, 0)).toBe(true);
  });

  it('remembers its own edits at their new address, so restore skips them there', async () => {
    const { server, sheet, sendAll, pushAll } = await openSheet();
    sheet.edit(4, 0, 'mine');
    await sendAll();

    server.changeStructureBy('Taras', insertRows(0));
    pushAll();

    expect(sheet.editedSince(5, 0, 0)).toBe(true);
    expect(sheet.editedSince(4, 0, 0)).toBe(false);
  });

  it('waits behind earlier edits and draws its own insert only after the server accepts it', async () => {
    const { server, sheet, answers } = await openSheet();
    sheet.edit(0, 0, 'first');

    expect(sheet.changeStructure(insertRows(0))).toBe(true);
    expect(sheet.getView().pending).toBe(2);
    expect(sheet.getCell(0, 0)).toBe('first');
    answers.release();

    await vi.waitFor(() => expect(sheet.getCell(1, 0)).toBe('first'));
    expect(sheet.getCell(0, 0)).toBe('');
    expect(server.cells()).toEqual([{ row: 1, column: 0, content: 'first' }]);
    expect(sheet.getView().header?.rowCount).toBe(1001);
  });

  function deleteAnyway(sheet: ReturnType<typeof createOpenSheet>, refused: StructureRefused) {
    if (!refused.retry) throw new Error('no retry offered');
    const { change, version } = refused.retry;
    sheet.changeStructure(change, { baseVersion: version, addressedAt: version });
  }

  it('reports a delete refused for an unseen change and deletes it when asked again', async () => {
    const { server, sheet, structureRefusals, sendAll } = await openSheet();
    server.editBy('Taras', { row: 4, column: 0, content: 'his' });

    sheet.changeStructure(deleteRows(4));
    await sendAll();

    await vi.waitFor(() => expect(structureRefusals).toHaveLength(1));
    expect(structureRefusals).toEqual([
      {
        refusal: { code: 'CHANGED_MEANWHILE', changedBy: ['Taras'] },
        change: deleteRows(4),
        retry: { change: deleteRows(4), version: 1 },
      },
    ]);
    deleteAnyway(sheet, structureRefusals[0] as StructureRefused);
    await sendAll();

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(2));
    expect(server.cells()).toEqual([]);
    expect(sheet.getCell(4, 0)).toBe('');
  });

  it('offers to delete a range split by an insert with the inserted rows and deletes it at once', async () => {
    const { server, sheet, structureRefusals, sendAll } = await openSheet();
    server.editBy('Taras', { row: 7, column: 0, content: 'below' });
    sheet.changeStructure(deleteRows(4, 2));
    server.changeStructureBy('Taras', insertRows(5, 3));

    await sendAll();
    await vi.waitFor(() => expect(structureRefusals).toHaveLength(1));

    expect(structureRefusals[0]?.retry).toEqual({ change: deleteRows(4, 5), version: 2 });
    deleteAnyway(sheet, structureRefusals[0] as StructureRefused);
    await sendAll();

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(3));
    expect(structureRefusals).toHaveLength(1);
    expect(server.cells()).toEqual([{ row: 5, column: 0, content: 'below' }]);
    expect(sheet.getCell(5, 0)).toBe('below');
    expect(sheet.getView().header?.rowCount).toBe(server.load().rowCount);
  });

  it('refuses again for text typed into the inserted row after the notice, then deletes all the rows', async () => {
    const { server, sheet, structureRefusals, sendAll } = await openSheet();
    sheet.changeStructure(deleteRows(4, 2));
    server.changeStructureBy('Taras', insertRows(5, 1));
    await sendAll();
    await vi.waitFor(() => expect(structureRefusals).toHaveLength(1));
    server.editBy('Taras', { row: 5, column: 0, content: 'typed later' });

    deleteAnyway(sheet, structureRefusals[0] as StructureRefused);
    await sendAll();
    await vi.waitFor(() => expect(structureRefusals).toHaveLength(2));

    expect(structureRefusals[1]).toEqual({
      refusal: { code: 'CHANGED_MEANWHILE', changedBy: ['Taras'] },
      change: deleteRows(4, 3),
      retry: { change: deleteRows(4, 3), version: 2 },
    });
    deleteAnyway(sheet, structureRefusals[1] as StructureRefused);
    await sendAll();

    await vi.waitFor(() => expect(sheet.getVersion()).toBe(3));
    expect(server.cells()).toEqual([]);
    expect(sheet.getView().header?.rowCount).toBe(server.load().rowCount);
  });

  it('re-addresses an edit that missed too many structure changes and sends it again', async () => {
    const requests: SheetRequest[] = [];
    const { server, sheet, conflicts, answers } = await openSheet({
      send: (sheetServer) => async (operation) => {
        requests.push(operation);
        await answers.wait();
        return sheetServer.apply(operation, 'Olena');
      },
    });
    sheet.edit(4, 0, 'mine');
    sheet.edit(7, 0, 'gone');
    server.changeStructureBy('Taras', deleteRows(7));
    for (let insert = 0; insert < 6; insert++) server.changeStructureBy('Taras', insertRows(0));

    answers.release();
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));

    expect(server.cells()).toEqual([{ row: 10, column: 0, content: 'mine' }]);
    expect(sheet.getCell(10, 0)).toBe('mine');
    expect(requests.map(({ operationId }) => operationId)).toEqual([
      requests[0]?.operationId,
      requests[0]?.operationId,
      requests[2]?.operationId,
    ]);
    expect(requests.map((request) => 'addressedAt' in request && request.addressedAt)).toEqual([
      0, 7, 0,
    ]);
    expect(conflicts).toEqual([
      {
        cells: [
          {
            row: 7,
            column: 0,
            yourContent: 'gone',
            refusedAt: expect.any(Number) as number,
            deleted: true,
          },
        ],
        changedBy: [],
        moved: false,
        operationId: requests[2]?.operationId,
      },
    ]);
  });

  it('drops a delete of rows that were already deleted when it comes back outdated', async () => {
    const { server, sheet, structureRefusals, answers } = await openSheet();
    sheet.changeStructure(deleteRows(5));
    server.changeStructureBy('Taras', deleteRows(5));
    for (let insert = 0; insert < 5; insert++) server.changeStructureBy('Taras', insertRows(20));

    answers.release();
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));

    expect(server.version).toBe(6);
    expect(structureRefusals).toEqual([]);
    expect(sheet.getView().error).toBeNull();
  });

  it('lets a viewer change no rows', async () => {
    const { sheet } = await openSheet({ role: 'VIEWER' });

    expect(sheet.changeStructure(insertRows(0))).toBe(false);
    expect(sheet.getView().pending).toBe(0);
  });
});

describe('restored versions', () => {
  const restoreFirstVersion = (server: TestSheetServer) =>
    server.apply(
      { operationId: crypto.randomUUID(), change: { type: 'RESTORE', version: 1 } },
      'Taras',
    );

  it('drops a waiting edit when the restore moved lines and keeps its text', async () => {
    const { server, sheet, conflicts, sendAll, pushAll } = await openSheet();
    server.editBy('Taras', { row: 0, column: 0, content: 'first' });
    server.changeStructureBy('Taras', { type: 'INSERT_ROWS', at: 0, count: 1 });
    pushAll();
    sheet.edit(4, 0, 'mine');
    restoreFirstVersion(server);
    pushAll();
    await vi.waitFor(() => expect(sheet.getVersion()).toBe(3));

    expect(sheet.getCell(4, 0)).toBe('');
    await sendAll();

    expect(server.cells()).toEqual([{ row: 0, column: 0, content: 'first' }]);
    expect(conflicts.flatMap(({ cells }) => cells)).toMatchObject([
      { yourContent: 'mine', deleted: true, restored: true },
    ]);
  });

  it('saves a waiting edit when the restore moved no lines', async () => {
    const { server, sheet, conflicts, sendAll, pushAll } = await openSheet();
    server.editBy('Taras', { row: 0, column: 0, content: 'first' });
    server.editBy('Taras', { row: 0, column: 0, content: 'second' });
    pushAll();
    sheet.edit(4, 0, 'mine');
    restoreFirstVersion(server);
    pushAll();
    await vi.waitFor(() => expect(sheet.getCell(0, 0)).toBe('first'));

    expect(sheet.getCell(4, 0)).toBe('mine');
    await sendAll();

    expect(sheet.getCell(4, 0)).toBe('mine');
    expect(server.cells()).toEqual([
      { row: 0, column: 0, content: 'first' },
      { row: 4, column: 0, content: 'mine' },
    ]);
    expect(conflicts).toEqual([]);
  });
});

describe('undo', () => {
  it('forgets a restore that changed nothing, so undo cannot reach an older version', async () => {
    const server = createTestSheetServer();
    server.editBy('Olena', { row: 0, column: 0, content: 'typed before the page was opened' });
    const nothingSaved = () => Promise.resolve({ version: server.version, rejected: [] });
    const { sheet } = await openSheet({ server, send: () => nothingSaved });

    sheet.restoreVersion(1);
    await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));

    expect(sheet.getView().canUndo).toBe(false);
  });

  it('reports a cell someone else changed as not undone and not as a conflict', async () => {
    const { server, sheet, conflicts, incompleteUndos, sendAll, pushAll } = await openSheet();
    sheet.editCells([
      { row: 0, column: 0, content: 'mine' },
      { row: 1, column: 0, content: 'also mine' },
    ]);
    await sendAll();
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });
    pushAll();

    sheet.undo();
    await vi.waitFor(() => expect(sheet.getCell(1, 0)).toBe(''));

    expect(sheet.getCell(0, 0)).toBe('his');
    expect(incompleteUndos).toMatchObject([
      { direction: 'undo', skipped: [{ row: 0, column: 0, changedBy: 'Taras' }] },
    ]);
    expect(conflicts).toEqual([]);
    sheet.redo();
    await vi.waitFor(() => expect(sheet.getCell(1, 0)).toBe('also mine'));
  });
});

it('rolls a rejected format back and reports who changed the cell', async () => {
  const refused: FormatsRefused[] = [];
  const { server, sheet, answers, conflicts } = await openSheet({
    onFormatsRefused: (outcome) => refused.push(outcome),
  });
  answers.hold();

  sheet.formatCells([{ row: 0, column: 0, format: { bold: true } }]);
  expect(sheet.getFormat(0, 0)).toEqual({ bold: true });
  server.apply(
    {
      operationId: crypto.randomUUID(),
      baseVersion: 0,
      addressedAt: 0,
      change: {
        type: 'SET_CONTENT',
        cells: [],
        formats: [{ row: 0, column: 0, format: { italic: true } }],
      },
    },
    'Taras',
  );
  answers.release();

  await vi.waitFor(() => expect(sheet.getFormat(0, 0)).toEqual({ italic: true }));
  expect(refused).toEqual([{ count: 1, changedBy: ['Taras'] }]);
  expect(conflicts).toEqual([]);
  expect(sheet.getView().canUndo).toBe(false);
});

it('saves values and formats as one version that one undo removes', async () => {
  const { server, sheet, answers } = await openSheet();
  answers.release();

  sheet.editCells([{ row: 1, column: 0, content: '5' }], false, undefined, [
    { row: 1, column: 0, format: { number: 'CURRENCY' } },
  ]);
  await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
  expect(server.version).toBe(1);
  expect(server.formats()).toHaveLength(1);

  sheet.undo();

  await vi.waitFor(() => expect(server.version).toBe(2));
  await vi.waitFor(() => expect(sheet.getFormat(1, 0)).toBeNull());
  expect(sheet.getCell(1, 0)).toBe('');
});
