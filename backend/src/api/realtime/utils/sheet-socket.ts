import type { ClientToServerEvents, ServerToClientEvents } from '@gridly/shared/contracts';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';
import type { AccessToken } from '#common/guards/access-token.js';

export interface SocketData extends AccessToken {
  participantId: string;
  sheetId?: string;
}

export type SheetServer = Server<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;

export type SheetSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  DefaultEventsMap,
  SocketData
>;
