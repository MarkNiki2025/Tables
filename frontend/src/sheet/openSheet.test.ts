import type { CellContent, OperationRequest, OperationResult } from '@gridly/shared/contracts';
import { applyChange, type RowCells } from '@gridly/shared/document';
import { expect, it, vi } from 'vitest';
import { createCalculation, type Calculation } from './calculation';
import { createOpenSheet, type Conflict } from './openSheet';

function createServer() {
  const rows = new Map<number, RowCells>();
  let version = 0;

  function apply({ baseVersion, change }: OperationRequest): OperationResult {
    const result = applyChange(rows, change, { baseVersion, version: version + 1 });
    if (result.accepted.length > 0) version++;
    for (const [position, cells] of result.changedRows) rows.set(position, cells);
    const rejected = result.rejected.map(({ row, column, content }) => ({
      row,
      column,
      content,
      changedBy: 'Taras',
    }));
    return { version, rejected };
  }

  return {
    apply,
    editByTaras(cell: CellContent) {
      const change = { type: 'SET_CONTENT' as const, cells: [cell] };
      apply({ operationId: crypto.randomUUID(), baseVersion: version, change });
    },
    contentOf: (row: number, column: number) => rows.get(row)?.[column]?.content,
    load: () =>
      Promise.resolve({
        id: '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11',
        name: 'Budget',
        role: 'EDITOR' as const,
        version,
        rowCount: 1000,
        cells: [...rows].flatMap(([row, cells]) =>
          Object.entries(cells).map(([column, { content }]) => ({
            row,
            column: Number(column),
            content,
          })),
        ),
      }),
  };
}

async function openSheet(calculation: Calculation = createCalculation()) {
  const server = createServer();
  const conflicts: Conflict[] = [];
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let loadable = Promise.resolve();
  const sheet = createOpenSheet({
    load: async () => {
      await loadable;
      return server.load();
    },
    send: async (operation) => {
      await held;
      return server.apply(operation);
    },
    onConflict: (conflict) => conflicts.push(conflict),
    calculation,
    retryDelayMs: 0,
  });
  await sheet.start();

  return {
    server,
    sheet,
    conflicts,
    delayLoading: () => {
      let loadNow = () => {};
      loadable = new Promise<void>((resolve) => {
        loadNow = resolve;
      });
      return () => loadNow();
    },
    sendAll: async () => {
      release();
      await vi.waitFor(() => expect(sheet.getView().pending).toBe(0));
    },
  };
}

it('does not overwrite a cell someone changed while an edit of it waited in the queue', async () => {
  const { server, sheet, conflicts, sendAll } = await openSheet();
  sheet.edit(0, 0, 'mine A1');
  sheet.edit(0, 1, 'mine B1');
  server.editByTaras({ row: 0, column: 1, content: 'his B1' });

  await sendAll();

  expect(server.contentOf(0, 0)).toBe('mine A1');
  expect(server.contentOf(0, 1)).toBe('his B1');
  expect(conflicts).toEqual([{ row: 0, column: 1, yourContent: 'mine B1', changedBy: 'Taras' }]);
});

it('does not overwrite the winner with a second edit made before the conflict was known', async () => {
  const { server, sheet, conflicts, sendAll } = await openSheet();
  sheet.edit(0, 0, 'first');
  sheet.edit(0, 0, 'second');
  server.editByTaras({ row: 0, column: 0, content: 'his' });

  await sendAll();

  expect(server.contentOf(0, 0)).toBe('his');
  expect(conflicts.map(({ yourContent }) => yourContent)).toEqual(['first', 'second']);
});

it('saves several own edits of one cell, also when someone changed another cell', async () => {
  const { server, sheet, conflicts, sendAll } = await openSheet();
  sheet.edit(0, 0, 'first');
  sheet.edit(0, 0, 'second');
  sheet.edit(0, 2, 'other');
  sheet.edit(0, 0, 'third');
  server.editByTaras({ row: 5, column: 5, content: 'his' });

  await sendAll();

  expect(server.contentOf(0, 0)).toBe('third');
  expect(server.contentOf(0, 2)).toBe('other');
  expect(conflicts).toEqual([]);
});

it('restores a rejected value over the one that won', async () => {
  const { server, sheet, conflicts, sendAll } = await openSheet();
  sheet.edit(0, 0, 'mine');
  server.editByTaras({ row: 0, column: 0, content: 'his' });
  await sendAll();

  sheet.restore(conflicts[0]!);
  await sendAll();

  expect(server.contentOf(0, 0)).toBe('mine');
  expect(sheet.getCell(0, 0)).toBe('mine');
});

it('accepts a new edit of a cell while the sheet is still reloading', async () => {
  const { server, sheet, conflicts, delayLoading, sendAll } = await openSheet();
  sheet.edit(0, 0, 'first');
  server.editByTaras({ row: 5, column: 5, content: 'his' });
  const loadNow = delayLoading();
  await sendAll();

  sheet.edit(0, 0, 'second');
  loadNow();
  await sendAll();

  expect(server.contentOf(0, 0)).toBe('second');
  expect(conflicts).toEqual([]);
});

it('recalculates dependents at once and again when the server rejects an edit', async () => {
  const { server, sheet, sendAll } = await openSheet();
  sheet.edit(0, 1, '=A1*2');
  sheet.edit(0, 0, '10');
  server.editByTaras({ row: 0, column: 0, content: '3' });
  await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(20));

  await sendAll();

  expect(sheet.getCell(0, 0)).toBe('3');
  await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(6));
});

it('forgets the values after a stopped calculation and calculates again on the next edit', async () => {
  const working = createCalculation();
  let stopNext = true;
  const { sheet, sendAll } = await openSheet({
    calculate: (request) => {
      if (!stopNext) return working.calculate(request);
      stopNext = false;
      return Promise.resolve({ stopped: true });
    },
    dispose: () => working.dispose(),
  });
  sheet.edit(0, 0, '=1+1');
  await vi.waitFor(() => expect(sheet.getView().calculationStopped).toBe(true));
  expect(sheet.getValue(0, 0)).toBeUndefined();

  sheet.edit(0, 1, '=A1*3');
  await sendAll();

  await vi.waitFor(() => expect(sheet.getValue(0, 1)).toBe(6));
  expect(sheet.getValue(0, 0)).toBe(2);
  expect(sheet.getView().calculationStopped).toBe(false);
});
