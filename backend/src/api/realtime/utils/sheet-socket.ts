import type { ClientToServerEvents, ServerToClientEvents } from '@gridly/shared/contracts';
import type { DefaultEventsMap, Server, Socket } from 'socket.io';

export type Visitor = { userId: string } | { shareToken: string };

export interface SocketData {
  visitor: Visitor;
  expiresAt: number;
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
