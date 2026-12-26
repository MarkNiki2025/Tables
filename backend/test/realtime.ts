import {
  joinAnswerSchema,
  REALTIME_PATH,
  type ClientToServerEvents,
  type Handshake,
  type JoinAnswer,
  type LoggedOperation,
  type Participant,
  type RoleChange,
  type ServerToClientEvents,
  type SheetClosed,
} from '@gridly/shared/contracts';
import { io, type Socket } from 'socket.io-client';

export interface Listener {
  socket: Socket<ServerToClientEvents, ClientToServerEvents>;
  operations: LoggedOperation[];
  presence: Participant[][];
  closed: SheetClosed[];
  roles: RoleChange[];
}

const listeners: Listener[] = [];

export function createListener(apiUrl: string, auth: Record<string, unknown>): Listener {
  const socket: Listener['socket'] = io(new URL(apiUrl).origin, {
    path: REALTIME_PATH,
    auth,
    reconnection: false,
    forceNew: true,
  });
  const listener: Listener = { socket, operations: [], presence: [], closed: [], roles: [] };
  socket.on('operation', (operation) => listener.operations.push(operation));
  socket.on('presence', (participants) => listener.presence.push(participants));
  socket.on('closed', (reason) => listener.closed.push(reason));
  socket.on('role', (change) => listener.roles.push(change));
  listeners.push(listener);
  return listener;
}

export function connect(apiUrl: string, token: string): Promise<Listener> {
  return connectWith(apiUrl, { token });
}

export function connectGuest(apiUrl: string, shareToken: string): Promise<Listener> {
  return connectWith(apiUrl, { shareToken });
}

async function connectWith(apiUrl: string, auth: Handshake): Promise<Listener> {
  const listener = createListener(apiUrl, auth);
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
