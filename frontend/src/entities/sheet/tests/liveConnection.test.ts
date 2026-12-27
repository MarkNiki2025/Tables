import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LiveEvents } from '@entities/sheet/connection/liveConnection';

type Handler = (...args: unknown[]) => void;
type JoinAnswerer = (answer: (result: unknown) => void) => void;

interface FakeSocket {
  active: boolean;
  connects: number;
  emitted: { event: string; payload: unknown }[];
  token: () => string;
  handshake: () => unknown;
  answerJoin: JoinAnswerer;
  fire: (event: string, ...args: unknown[]) => void;
  connect: () => void;
  disconnect: () => void;
  on: (event: string, handler: Handler) => void;
  emit: (event: string, payload: unknown, answer?: (result: unknown) => void) => void;
}

const sockets: FakeSocket[] = [];

vi.mock('socket.io-client', () => ({
  io: (options: { auth: (give: (data: { token: string }) => void) => void }) => {
    const handlers = new Map<string, Handler[]>();
    const socket: FakeSocket = {
      active: true,
      connects: 0,
      handshake: () => {
        let sent: unknown;
        options.auth((data) => {
          sent = data;
        });
        return sent;
      },
      emitted: [],
      token: () => {
        let token = '';
        options.auth((data) => {
          token = data.token;
        });
        return token;
      },
      answerJoin: (answer) => answer({ ok: true, version: 7, participantId: PARTICIPANT_ID }),
      fire: (event, ...args) => {
        for (const handler of handlers.get(event) ?? []) handler(...args);
      },
      connect: () => {
        socket.connects++;
        socket.active = true;
        socket.fire('connect');
      },
      disconnect: () => {
        socket.active = false;
      },
      on: (event, handler) => {
        handlers.set(event, [...(handlers.get(event) ?? []), handler]);
      },
      emit: (event, payload, answer) => {
        socket.emitted.push({ event, payload });
        if (event === 'join' && answer) socket.answerJoin(answer);
      },
    };
    sockets.push(socket);
    return socket;
  },
}));

vi.unmock('@entities/sheet/connection/liveConnection');

const { createLiveConnection, SELECTION_INTERVAL_MS } =
  await import('@entities/sheet/connection/liveConnection');

const PARTICIPANT_ID = '6f1e2d3c-4b5a-4968-8776-5a4b3c2d1e0f';
const SHEET_ID = '3f0d5c1e-8a53-4a55-9d0b-0b8f5f3a7c11';
const RETRY_DELAY_MS = 2000;
const cell = (row: number, column: number) => ({
  from: { row, column },
  to: { row, column },
});

function openConnection() {
  let token = 'first-token';
  const refreshToken = vi.fn(() => {
    token = 'fresh-token';
    return Promise.resolve();
  });
  const events = {
    joined: vi.fn<LiveEvents['joined']>(),
    presence: vi.fn<LiveEvents['presence']>(),
    operation: vi.fn<LiveEvents['operation']>(),
    lost: vi.fn<LiveEvents['lost']>(),
    closed: vi.fn<LiveEvents['closed']>(),
    role: vi.fn<LiveEvents['role']>(),
  };
  const connection = createLiveConnection({
    sheetId: SHEET_ID,
    accessToken: () => token,
    refreshToken,
    retryDelayMs: RETRY_DELAY_MS,
  });
  connection.open(events);
  const socket = sockets.at(-1);
  if (!socket) throw new Error('no socket was opened');
  return { connection, socket, events, refreshToken };
}

function selectionsSent(socket: FakeSocket) {
  return socket.emitted.filter(({ event }) => event === 'selection').map(({ payload }) => payload);
}

beforeEach(() => {
  vi.useFakeTimers();
  sockets.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('live connection', () => {
  it('joins the sheet and passes on its version and own participant id', () => {
    const { socket, events } = openConnection();

    expect(socket.emitted[0]).toEqual({ event: 'join', payload: { sheetId: SHEET_ID } });
    expect(events.joined).toHaveBeenCalledWith(7, PARTICIPANT_ID);
  });

  it('refreshes the token and reconnects after the server drops an expired connection', async () => {
    const { socket, events, refreshToken } = openConnection();

    socket.active = false;
    socket.fire('disconnect', 'io server disconnect');
    expect(events.lost).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(refreshToken).toHaveBeenCalledOnce();
    expect(socket.connects).toBe(2);
    expect(socket.token()).toBe('fresh-token');
    expect(events.joined).toHaveBeenCalledTimes(2);
  });

  it('refreshes the token before reconnecting when the join was refused as unauthenticated', async () => {
    const { socket, events, refreshToken } = openConnection();
    socket.answerJoin = (answer) => answer({ ok: false, error: { code: 'UNAUTHENTICATED' } });

    socket.fire('connect');
    expect(events.lost).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(refreshToken).toHaveBeenCalledOnce();
    expect(socket.connects).toBe(2);
  });

  it('reconnects without a new token when the server is unreachable and Socket.IO gave up', async () => {
    const { socket, refreshToken } = openConnection();

    socket.active = false;
    socket.fire('connect_error', new Error('xhr poll error'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(refreshToken).not.toHaveBeenCalled();
    expect(socket.connects).toBe(2);
  });

  it('leaves reconnecting to Socket.IO while it is still trying', async () => {
    const { socket } = openConnection();

    socket.fire('connect_error', new Error('xhr poll error'));
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(socket.connects).toBe(1);
  });

  it('stops for good when the sheet is closed', async () => {
    const { socket, events } = openConnection();

    socket.fire('closed', { code: 'NOT_FOUND' });
    socket.fire('disconnect', 'io server disconnect');
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(events.closed).toHaveBeenCalledOnce();
    expect(events.lost).not.toHaveBeenCalled();
    expect(socket.connects).toBe(1);
  });

  it('passes on a valid presence list and drops an invalid one', () => {
    const { socket, events } = openConnection();
    const taras = { id: PARTICIPANT_ID, name: 'Taras', color: 3, selection: cell(1, 2) };

    socket.fire('presence', [taras]);
    socket.fire('presence', [{ ...taras, color: 99 }]);

    expect(events.presence).toHaveBeenCalledOnce();
    expect(events.presence).toHaveBeenCalledWith([taras]);
  });

  it('sends at most one selection per interval and then the latest one', async () => {
    const { connection, socket } = openConnection();

    connection.select(cell(0, 0));
    connection.select(cell(0, 1));
    connection.select(cell(0, 2));
    expect(selectionsSent(socket)).toEqual([cell(0, 0)]);

    await vi.advanceTimersByTimeAsync(SELECTION_INTERVAL_MS);

    expect(selectionsSent(socket)).toEqual([cell(0, 0), cell(0, 2)]);
  });

  it('sends the latest selection again after reconnecting', async () => {
    const { connection, socket } = openConnection();
    connection.select(cell(4, 4));
    socket.active = false;
    socket.fire('disconnect', 'io server disconnect');

    connection.select(cell(5, 5));
    expect(selectionsSent(socket)).toEqual([cell(4, 4)]);
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(selectionsSent(socket)).toEqual([cell(4, 4), cell(5, 5)]);
  });

  it('reconnects a guest with the link token and stops once the link is refused', async () => {
    const refreshToken = vi.fn(() => Promise.resolve());
    const closed = vi.fn();
    const connection = createLiveConnection({
      sheetId: () => SHEET_ID,
      shareToken: 'a'.repeat(43),
      accessToken: () => null,
      refreshToken,
      retryDelayMs: RETRY_DELAY_MS,
    });
    connection.open({
      joined: () => {},
      presence: () => {},
      operation: () => {},
      lost: () => {},
      role: () => {},
      closed,
    });
    const socket = sockets.at(-1);

    socket?.fire('disconnect', 'io server disconnect');
    await vi.advanceTimersByTimeAsync(RETRY_DELAY_MS);

    expect(socket?.connects).toBe(2);
    expect(socket?.handshake()).toEqual({ shareToken: 'a'.repeat(43) });
    socket?.fire('connect_error', Object.assign(new Error(), { data: { code: 'LINK_INVALID' } }));
    expect(closed).toHaveBeenCalledOnce();
  });
});
