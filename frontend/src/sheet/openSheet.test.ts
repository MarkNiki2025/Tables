import type {
  AcceptedOperation,
  OperationRequest,
  OperationResult,
} from '@gridly/shared/contracts';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@entities/http';
import { createFakeLive } from '@/testLive';
import { createTestSheetServer, type TestSheetServer } from '@/testSheetServer';
import { createCalculation, type Calculation } from './calculation';
import { createOpenSheet, INTERNAL_ERROR_RETRIES, type Conflict } from './openSheet';

type Send = (operation: OperationRequest) => Promise<OperationResult>;

interface OpenOptions {
  calculation?: Calculation;
  server?: TestSheetServer;
  send?: (server: TestSheetServer) => Send;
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
}: OpenOptions = {}) {
  const live = createFakeLive();
  const answers = holdable();
  const conflicts: Conflict[] = [];
  const pushed: AcceptedOperation[] = [];
  server.onAccepted((operation) => pushed.push(operation));
  const sheet = createOpenSheet({
    load: () => Promise.resolve(server.load()),
    send:
      send?.(server) ??
      (async (operation) => {
        await answers.wait();
        return server.apply(operation, 'Olena');
      }),
    fetchMissed: (after) => Promise.resolve(server.fetchMissed(after)),
    live,
    onConflict: (conflict) => conflicts.push(conflict),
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
    expect(conflicts).toEqual([{ row: 0, column: 1, yourContent: 'mine B1', changedBy: 'Taras' }]);
    await vi.waitFor(() => expect(sheet.getCell(0, 1)).toBe('his B1'));
  });

  it('does not overwrite the winner with a second edit made before the conflict was known', async () => {
    const { server, sheet, conflicts, sendAll } = await openSheet();
    sheet.edit(0, 0, 'first', 0);
    sheet.edit(0, 0, 'second', 0);
    server.editBy('Taras', { row: 0, column: 0, content: 'his' });

    await sendAll();

    expect(server.contentOf(0, 0)).toBe('his');
    expect(conflicts.map(({ yourContent }) => yourContent)).toEqual(['first', 'second']);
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
      { row: 0, column: 0, yourContent: 'typed meanwhile', changedBy: 'Taras' },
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
    const pushed: AcceptedOperation[] = [];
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
    const pushed: AcceptedOperation[] = [];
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
    const pushed: AcceptedOperation[] = [];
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
    const pushed: AcceptedOperation[] = [];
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
});
