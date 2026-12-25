import {
  joinAnswerSchema,
  REALTIME_PATH,
  type AcceptedOperation,
  type ClientToServerEvents,
  type JoinAnswer,
  type Participant,
  type ServerToClientEvents,
  type SheetClosed,
} from '@gridly/shared/contracts';
import { io, type Socket } from 'socket.io-client';

export interface Listener {
  socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  operations: AcceptedOperation[];
  presence: Participant[][];
  closed: SheetClosed[];
}

const listeners: Listener[] = [];

export function createListener(apiUrl: string, auth: Record<string, unknown>): Listener {
  const socket: Listener['socket'] = io(new URL(apiUrl).origin, {
    path: REALTIME_PATH,
    auth,
    reconnection: false,
    forceNew: true,
  });
  const listener: Listener = { socket, operations: [], presence: [], closed: [] };
  socket.on('operation', (operation) => listener.operations.push(operation));
  socket.on('presence', (participants) => listener.presence.push(participants));
  socket.on('closed', (reason) => listener.closed.push(reason));
  listeners.push(listener);
  return listener;
}

export async function connect(apiUrl: string, token: string): Promise<Listener> {
  const listener = createListener(apiUrl, { token });
  await new Promise<void>((resolve, reject) => {
    listener.socket.once('connect', resolve);
    listener.socket.once('connect_error', reject);
  });
  return listener;
}

export async function join({ socket }: Listener, sheetId: string): Promise<JoinAnswer> {
  return joinAnswerSchema.parse(await socket.timeout(5000).emitWithAck('join', { sheetId }));
}

export function disconnectListeners(): void {
  for (const { socket } of listeners.splice(0)) socket.disconnect();
}
