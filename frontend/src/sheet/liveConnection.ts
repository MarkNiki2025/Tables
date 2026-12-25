import {
  acceptedOperationSchema,
  errorResponseSchema,
  joinAnswerSchema,
  REALTIME_PATH,
  sheetClosedSchema,
  type AcceptedOperation,
  type ClientToServerEvents,
  type ServerToClientEvents,
} from '@gridly/shared/contracts';
import { io, type Socket } from 'socket.io-client';

export interface LiveEvents {
  joined: (version: number) => void;
  operation: (operation: AcceptedOperation) => void;
  lost: () => void;
  closed: () => void;
}

export interface LiveConnection {
  open: (events: LiveEvents) => void;
  close: () => void;
}

export interface LiveConnectionOptions {
  sheetId: string;
  accessToken: () => string | null;
  refreshToken: () => Promise<unknown>;
  retryDelayMs: number;
}

type SheetSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function isTokenRefusal(data: unknown): boolean {
  const parsed = errorResponseSchema.safeParse(data);
  return parsed.success && parsed.data.code === 'UNAUTHENTICATED';
}

function refusalOf(error: Error): unknown {
  return 'data' in error ? error.data : undefined;
}

export function createLiveConnection({
  sheetId,
  accessToken,
  refreshToken,
  retryDelayMs,
}: LiveConnectionOptions): LiveConnection {
  let socket: SheetSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function close() {
    closed = true;
    clearTimeout(retry);
    socket?.disconnect();
    socket = null;
  }

  function connectLater(withNewToken: boolean) {
    if (closed) return;
    clearTimeout(retry);
    retry = setTimeout(() => {
      void (async () => {
        if (withNewToken) await refreshToken().catch(() => undefined);
        if (!closed) socket?.connect();
      })();
    }, retryDelayMs);
  }

  function join(events: LiveEvents, opened: SheetSocket) {
    opened.emit('join', { sheetId }, (answer) => {
      const parsed = joinAnswerSchema.safeParse(answer);
      const joined = parsed.success ? parsed.data : null;
      if (joined?.ok) {
        events.joined(joined.version);
        return;
      }
      const refusal = joined?.error.code;
      if (refusal === 'NOT_FOUND') {
        events.closed();
        close();
        return;
      }
      opened.disconnect();
      events.lost();
      connectLater(refusal === 'UNAUTHENTICATED');
    });
  }

  function open(events: LiveEvents) {
    closed = false;
    const opened: SheetSocket = io({
      path: REALTIME_PATH,
      autoConnect: false,
      auth: (give) => give({ token: accessToken() ?? '' }),
    });
    socket = opened;

    opened.on('connect', () => join(events, opened));
    opened.on('operation', (operation) => {
      const parsed = acceptedOperationSchema.safeParse(operation);
      if (parsed.success) events.operation(parsed.data);
    });
    opened.on('closed', (reason) => {
      if (!sheetClosedSchema.safeParse(reason).success) return;
      events.closed();
      close();
    });
    opened.on('disconnect', (reason) => {
      if (closed) return;
      events.lost();
      if (reason === 'io server disconnect') connectLater(true);
    });
    opened.on('connect_error', (error) => {
      if (closed) return;
      events.lost();
      if (!opened.active) connectLater(isTokenRefusal(refusalOf(error)));
    });
    opened.connect();
  }

  return { open, close };
}
