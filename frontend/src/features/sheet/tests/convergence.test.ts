import { SheetCalculator } from '@gridly/shared/calc';
import { expect, it, vi } from 'vitest';
import { createFakeLive, type FakeLive } from '@/tests/testLive';
import { createTestSheetServer, type TestSheetServer } from '@/tests/testSheetServer';
import { createCalculation } from '@entities/sheet/calc/calculation';
import { addressOf } from '@entities/sheet/cell/address';
import { createOpenSheet, type Conflict, type OpenSheet } from '@entities/sheet/store/openSheet';
import {
  movedCells,
  pastedCells,
  type FilledCell,
  type Pasted,
} from '@features/sheet/grid/pasteCells';

const SEED = 20261225;
const RANDOM_STEPS = 160;
const EDITS_WHILE_ONE_IS_AWAY = 260;
const ROWS_EDITED_WHILE_ONE_IS_AWAY = 3000;

function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface ClientState {
  online: boolean;
  connection: number;
  rejectedOperations: Set<string>;
  reportedConflicts: Map<string, Conflict[]>;
}

interface Client extends ClientState {
  sheet: OpenSheet;
  live: FakeLive;
}

function connectClient(name: string, server: TestSheetServer, random: () => number): Client {
  const live = createFakeLive();
  const offlineError = () => new TypeError('Failed to fetch');
  const client: ClientState = {
    online: true,
    connection: 0,
    rejectedOperations: new Set(),
    reportedConflicts: new Map(),
  };
  const delay = () => pause(Math.floor(random() * 4));

  const sheet = createOpenSheet({
    load: async () => {
      await delay();
      if (!client.online) throw offlineError();
      return server.load();
    },
    send: async (operation) => {
      await delay();
      if (!client.online) throw offlineError();
      const answer = server.apply(operation, name);
      await delay();
      if (random() < 0.1) throw offlineError();
      const isEditRejected = answer.rejected.length > 0 && operation.change.type !== 'UNDO';
      if (isEditRejected) client.rejectedOperations.add(operation.operationId);
      else client.rejectedOperations.delete(operation.operationId);
      return answer;
    },
    fetchMissed: async (after) => {
      await delay();
      if (!client.online) throw offlineError();
      return server.fetchMissed(after);
    },
    live,
    onConflict: (conflict) => {
      const reported = client.reportedConflicts.get(conflict.operationId) ?? [];
      client.reportedConflicts.set(conflict.operationId, [...reported, conflict]);
    },
    onStructureRefused: ({ retry }) => {
      if (!retry || random() < 0.2) return;
      sheet.changeStructure(retry.change, {
        baseVersion: retry.version,
        addressedAt: retry.version,
      });
    },
    calculation: createCalculation(),
    retryDelayMs: 1,
  });

  server.onAccepted((operation) => {
    if (!client.online) return;
    const connection = client.connection;
    void delay().then(() => {
      if (client.online && client.connection === connection && random() > 0.05) {
        live.push(operation);
      }
    });
  });
  return Object.assign(client, { sheet, live });
}

function disconnect(client: Client) {
  client.online = false;
  client.live.lose();
}

function reconnect(client: Client, server: TestSheetServer) {
  client.online = true;
  client.connection++;
  client.live.join(server.version);
}

function randomEdit(client: Client, random: () => number) {
  const belowTheRows = random() < 0.1;
  const row = belowTheRows ? 1000 + Math.floor(random() * 1600) : Math.floor(random() * 6);
  const column = Math.floor(random() * 4);
  const content =
    random() < 0.3 ? `=A1+${Math.floor(random() * 10)}` : `${Math.floor(random() * 100)}`;
  client.sheet.edit(row, column, content, client.sheet.versionSeenAt(row, column));
}

function randomContent(random: () => number) {
  return random() < 0.3 ? `=A1+${Math.floor(random() * 10)}` : `${Math.floor(random() * 100)}`;
}

function randomRange(random: () => number) {
  const top = Math.floor(random() * 5);
  const left = Math.floor(random() * 3);
  return {
    top,
    left,
    bottom: top + Math.floor(random() * 2),
    right: left + Math.floor(random() * 2),
  };
}

function filledCells(server: TestSheetServer) {
  return server.cells().filter(({ content }) => content !== '');
}

function filledCellsOf(sheet: OpenSheet): FilledCell[] {
  const cells = new Map<string, FilledCell>();
  for (const key of sheet.contentKeys()) {
    const { row, column } = addressOf(key);
    const content = sheet.getCell(row, column);
    if (content !== '') cells.set(key, { row, column, content });
  }
  return [...cells.values()];
}

function write(client: Client, result: Pasted | string, allOrNothing: boolean) {
  if (typeof result === 'string') return;
  client.sheet.editCells(result.cells, allOrNothing);
}

function randomRangeEdit(client: Client, random: () => number) {
  const block = [
    [randomContent(random), randomContent(random)],
    ['', randomContent(random)],
  ];
  write(client, pastedCells(block, null, randomRange(random), client.sheet.getCell), false);
}

function randomMove(client: Client, random: () => number) {
  const source = randomRange(random);
  const to = { row: Math.floor(random() * 5), column: Math.floor(random() * 3) };
  write(client, movedCells(source, to, filledCellsOf(client.sheet)), true);
}

function randomStructureChange(client: Client, random: () => number) {
  const roll = random();
  const count = 1 + Math.floor(random() * 2);
  const at = Math.floor(random() * 6);
  if (roll < 0.25) client.sheet.changeStructure({ type: 'INSERT_ROWS', at, count });
  else if (roll < 0.5) client.sheet.changeStructure({ type: 'DELETE_ROWS', at, count });
  else if (roll < 0.75) client.sheet.changeStructure({ type: 'INSERT_COLUMNS', at, count });
  else client.sheet.changeStructure({ type: 'DELETE_COLUMNS', at, count });
}

const FORMATS = [{ bold: true }, { number: 'CURRENCY' }, { fill: 'GREEN' }, null] as const;

function randomFormat(client: Client, random: () => number) {
  const { top, left, bottom, right } = randomRange(random);
  const format = FORMATS[Math.floor(random() * FORMATS.length)] ?? null;
  client.sheet.formatCells([
    { row: top, column: left, format },
    ...(top === bottom && left === right ? [] : [{ row: bottom, column: right, format }]),
  ]);
}

function randomWidth(client: Client, random: () => number) {
  const column = Math.floor(random() * 6);
  client.sheet.setColumnWidth(column, random() < 0.3 ? null : 40 + Math.floor(random() * 200));
}

function randomRestore(client: Client, random: () => number) {
  const current = client.sheet.getVersion();
  if (current > 1) client.sheet.restoreVersion(1 + Math.floor(random() * (current - 1)));
}

async function settleAll(clients: Client[], server: TestSheetServer) {
  for (const client of clients) if (!client.online) reconnect(client, server);
  await vi.waitFor(
    () => {
      for (const client of clients) expect(client.sheet.getView().pending).toBe(0);
    },
    { timeout: 20_000 },
  );
  for (const client of clients) reconnect(client, server);
  await vi.waitFor(
    () => {
      for (const client of clients) {
        expect(client.sheet.getView().pending).toBe(0);
        expect(client.sheet.getVersion()).toBe(server.version);
      }
    },
    { timeout: 20_000 },
  );
}

function expectedValues(server: TestSheetServer) {
  const calculator = new SheetCalculator();
  calculator.update(server.cells());
  return filledCells(server).map(({ row, column }) => calculator.valueAt({ row, column }));
}

it(`brings three clients to the server's sheet (seed ${SEED})`, async () => {
  const random = randomFrom(SEED);
  const server = createTestSheetServer();
  const clients = ['Olena', 'Taras', 'Iryna'].map((name) => connectClient(name, server, random));
  for (const client of clients) {
    await client.sheet.start();
    reconnect(client, server);
  }
  const [olena, taras, iryna] = clients as [Client, Client, Client];
  olena.sheet.changeStructure({ type: 'INSERT_ROWS', at: 1, count: 1 });
  taras.sheet.changeStructure({ type: 'DELETE_COLUMNS', at: 2, count: 1 });
  iryna.sheet.changeStructure({ type: 'INSERT_COLUMNS', at: 0, count: 2 });
  olena.sheet.changeStructure({ type: 'DELETE_ROWS', at: 3, count: 1 });
  await vi.waitFor(() => {
    for (const client of clients) expect(client.sheet.getView().pending).toBe(0);
  });

  for (let step = 0; step < RANDOM_STEPS; step++) {
    const client = clients[Math.floor(random() * clients.length)]!;
    const choice = random();
    if (choice < 0.08 && client.online) disconnect(client);
    else if (choice < 0.16 && !client.online) reconnect(client, server);
    else if (choice < 0.28) randomRangeEdit(client, random);
    else if (choice < 0.4) randomMove(client, random);
    else if (choice < 0.52) randomStructureChange(client, random);
    else if (choice < 0.55) randomRestore(client, random);
    else if (choice < 0.62) client.sheet.undo();
    else if (choice < 0.65) client.sheet.redo();
    else if (choice < 0.73) randomFormat(client, random);
    else if (choice < 0.77) randomWidth(client, random);
    else randomEdit(client, random);
    await pause(Math.floor(random() * 3));
  }

  disconnect(iryna);
  await settleAll([olena, taras], server);

  for (let edit = 0; edit < EDITS_WHILE_ONE_IS_AWAY; edit++) {
    const editor = edit % 2 === 0 ? olena : taras;
    if (!editor.online) reconnect(editor, server);
    const row = ROWS_EDITED_WHILE_ONE_IS_AWAY + edit;
    editor.sheet.edit(row, edit % 26, `${edit}`, editor.sheet.versionSeenAt(row, edit % 26));
    if (edit % 30 === 0) editor.sheet.changeStructure({ type: 'INSERT_ROWS', at: 0, count: 1 });
    if (edit % 20 === 0) await pause(1);
  }
  await vi.waitFor(() => expect(server.version - iryna.sheet.getVersion()).toBeGreaterThan(200), {
    timeout: 20_000,
  });

  expect(server.rowCount).toBeGreaterThan(1000);
  await settleAll(clients, server);
  iryna.sheet.formatCells([{ row: 0, column: 0, format: { bold: true, fill: 'TEAL' } }]);
  await settleAll(clients, server);

  const expected = expectedValues(server);
  for (const client of clients) {
    const { sheet } = client;
    expect(server.cells().map(({ row, column }) => sheet.getCell(row, column))).toEqual(
      server.cells().map(({ content }) => content),
    );
    for (let row = 0; row < 6; row++) {
      for (let column = 0; column < 4; column++) {
        expect(sheet.getCell(row, column)).toBe(server.contentOf(row, column) ?? '');
      }
    }
    await vi.waitFor(() =>
      expect(filledCells(server).map(({ row, column }) => sheet.getValue(row, column))).toEqual(
        expected,
      ),
    );
    expect(sheet.getView().header?.rowCount).toBe(server.rowCount);
    const formats = new Map(
      server.formats().map(({ row, column, format }) => [`${row}:${column}`, format]),
    );
    for (let row = 0; row < 8; row++) {
      for (let column = 0; column < 8; column++) {
        expect(sheet.getFormat(row, column)).toEqual(formats.get(`${row}:${column}`) ?? null);
      }
    }
    for (let column = 0; column < 26; column++) {
      expect(sheet.getColumnWidth(column)).toBe(server.columnWidths()[column]);
    }
    expect(formats.size).toBeGreaterThan(0);
    for (const operationId of client.rejectedOperations) {
      expect(client.reportedConflicts.has(operationId)).toBe(true);
    }
    for (const [operationId, conflicts] of client.reportedConflicts) {
      if (client.rejectedOperations.has(operationId)) continue;
      const cells = conflicts.flatMap(({ cells }) => cells);
      expect(cells.every(({ deleted }) => deleted)).toBe(true);
    }
  }
  const structureChanges = server
    .fetchMissed(0)
    .structureChanges.map(({ change }) => change.type)
    .filter((type) => type !== 'RESTORE');
  expect([...new Set(structureChanges)].sort()).toEqual([
    'DELETE_COLUMNS',
    'DELETE_ROWS',
    'INSERT_COLUMNS',
    'INSERT_ROWS',
  ]);
  expect(structureChanges.length).toBeGreaterThan(10);
}, 60_000);
