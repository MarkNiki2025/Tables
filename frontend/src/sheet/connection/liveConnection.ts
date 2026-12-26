import {
  loggedOperationSchema,
  errorResponseSchema,
  joinAnswerSchema,
  presenceSchema,
  REALTIME_PATH,
  sheetClosedSchema,
  roleChangeSchema,
  type SheetRole,
  type LoggedOperation,
  type ClientToServerEvents,
  type Participant,
  type Selection,
  type ServerToClientEvents,
} from '@gridly/shared/contracts';
import { io, type Socket } from 'socket.io-client';

export interface LiveEvents {
  joined: (version: number, participantId: string) => void;
  presence: (participants: Participant[]) => void;
  operation: (operation: LoggedOperation) => void;
  lost: () => void;
  closed: () => void;
  role: (role: SheetRole) => void;
}

export interface LiveConnection {
  open: (events: LiveEvents) => void;
  close: () => void;
  select: (selection: Selection | null) => void;
}

export interface LiveConnectionOptions {
  sheetId: string | (() => string);
  shareToken?: string;
  accessToken: () => string | null;
  refreshToken: () => Promise<unknown>;
  retryDelayMs: number;
}

type SheetSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

export const SELECTION_INTERVAL_MS = 100;

function isTokenRefusal(data: unknown): boolean {
  const parsed = errorResponseSchema.safeParse(data);
  return parsed.success && parsed.data.code === 'UNAUTHENTICATED';
}

function isLinkRefusal(data: unknown): boolean {
  const parsed = errorResponseSchema.safeParse(data);
  return parsed.success && parsed.data.code === 'LINK_INVALID';
}

function refusalOf(error: Error): unknown {
  return 'data' in error ? error.data : undefined;
}

export function createLiveConnection({
  sheetId,
  shareToken,
  accessToken,
  refreshToken,
  retryDelayMs,
}: LiveConnectionOptions): LiveConnection {
  let socket: SheetSocket | null = null;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let joined = false;
  const selection = createPacedSelection(
    (latest) => socket?.emit('selection', latest),
    () => joined,
    SELECTION_INTERVAL_MS,
  );

  function close() {
    closed = true;
    joined = false;
    selection.stop();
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
    const request = { sheetId: typeof sheetId === 'string' ? sheetId : sheetId() };
    opened.emit('join', request, (reply) => {
      const parsed = joinAnswerSchema.safeParse(reply);
      const answer = parsed.success ? parsed.data : null;
      if (answer?.ok) {
        joined = true;
        events.joined(answer.version, answer.participantId);
        selection.sendLatest();
        return;
      }
      const refusal = answer?.error.code;
      if (refusal === 'NOT_FOUND') {
        events.closed();
        close();
        return;
      }
      joined = false;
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
      auth: (give) => give(shareToken ? { shareToken } : { token: accessToken() ?? '' }),
    });
    socket = opened;

    opened.on('connect', () => join(events, opened));
    opened.on('operation', (operation) => {
      const parsed = loggedOperationSchema.safeParse(operation);
      if (parsed.success) events.operation(parsed.data);
    });
    opened.on('presence', (participants) => {
      const parsed = presenceSchema.safeParse(participants);
      if (parsed.success) events.presence(parsed.data);
    });
    opened.on('role', (change) => {
      const parsed = roleChangeSchema.safeParse(change);
      if (parsed.success) events.role(parsed.data.role);
    });
    opened.on('closed', (reason) => {
      if (!sheetClosedSchema.safeParse(reason).success) return;
      events.closed();
      close();
    });
    opened.on('disconnect', (reason) => {
      joined = false;
      if (closed) return;
      events.lost();
      if (reason === 'io server disconnect') connectLater(true);
    });
    opened.on('connect_error', (error) => {
      if (closed) return;
      if (isLinkRefusal(refusalOf(error))) {
        events.closed();
        close();
        return;
      }
      events.lost();
      if (!opened.active) connectLater(isTokenRefusal(refusalOf(error)));
    });
    opened.connect();
  }

  return { open, close, select: (latest) => selection.set(latest) };
}

export interface PacedSelection {
  set: (selection: Selection | null) => void;
  sendLatest: () => void;
  stop: () => void;
}

export function createPacedSelection(
  send: (selection: Selection | null) => void,
  canSend: () => boolean,
  intervalMs: number,
): PacedSelection {
  let latest: Selection | null = null;
  let sent: Selection | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function sendNow() {
    sent = latest;
    send(latest);
    timer = setTimeout(sendIfChanged, intervalMs);
  }

  function sendIfChanged() {
    timer = undefined;
    if (latest !== sent && canSend()) sendNow();
  }

  return {
    set(selection) {
      latest = selection;
      if (timer === undefined && canSend()) sendNow();
    },
    sendLatest() {
      clearTimeout(timer);
      timer = undefined;
      if (latest !== null && canSend()) sendNow();
    },
    stop() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}
