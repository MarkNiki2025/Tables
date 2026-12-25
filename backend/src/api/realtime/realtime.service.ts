import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { AcceptedOperation } from '@gridly/shared/contracts';
import { AccessService } from '#api/access/access.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { SelectionDto } from './dto/selection-update.dto.js';
import { PacedSender } from './utils/paced-sender.js';
import { Presence } from './utils/presence.js';
import type { SheetServer, SheetSocket } from './utils/sheet-socket.js';

const PRESENCE_INTERVAL_MS = 100;

interface Joined {
  version: number;
  participantId: string;
}

@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private server?: SheetServer;
  private readonly presence = new Presence();
  private readonly presenceSender = new PacedSender(PRESENCE_INTERVAL_MS, (sheetId) =>
    this.sendPresence(sheetId),
  );

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  onModuleDestroy(): void {
    this.presenceSender.stop();
  }

  useServer(server: SheetServer): void {
    this.server = server;
  }

  async join(socket: SheetSocket, sheetId: string): Promise<Joined> {
    const { userId, participantId } = socket.data;
    await this.access.requireRole(sheetId, userId, 'VIEWER');

    this.enterRoom(socket, sheetId);
    const member = await this.prisma.sheetMember.findUnique({
      where: { sheetId_userId: { sheetId, userId } },
      select: { user: { select: { name: true } }, sheet: { select: { version: true } } },
    });
    if (!member || !socket.rooms.has(roomOf(sheetId))) {
      if (socket.data.sheetId === sheetId) this.leave(socket);
      throw new ApiException({ code: 'NOT_FOUND' });
    }

    this.presence.enter(sheetId, { id: participantId, userId, name: member.user.name });
    this.presenceSender.request(sheetId);
    return { version: member.sheet.version, participantId };
  }

  leave(socket: SheetSocket): void {
    const { sheetId, participantId } = socket.data;
    if (sheetId === undefined) return;
    delete socket.data.sheetId;
    void socket.leave(roomOf(sheetId));
    if (this.presence.leave(sheetId, participantId)) this.presenceSender.request(sheetId);
  }

  select(socket: SheetSocket, selection: SelectionDto | null): void {
    const { sheetId, participantId } = socket.data;
    if (sheetId === undefined) return;
    if (this.presence.select(sheetId, participantId, selection)) {
      this.presenceSender.request(sheetId);
    }
  }

  sendOperation(sheetId: string, operation: AcceptedOperation): void {
    this.server?.to(roomOf(sheetId)).emit('operation', operation);
  }

  closeSheet(sheetId: string): void {
    this.presence.close(sheetId);
    this.server?.to(roomOf(sheetId)).emit('closed', { code: 'NOT_FOUND' });
    this.server?.in(roomOf(sheetId)).socketsLeave(roomOf(sheetId));
  }

  private enterRoom(socket: SheetSocket, sheetId: string): void {
    this.leave(socket);
    if (!socket.connected) return;
    socket.data.sheetId = sheetId;
    void socket.join(roomOf(sheetId));
  }

  private sendPresence(sheetId: string): void {
    this.server?.to(roomOf(sheetId)).emit('presence', this.presence.list(sheetId));
  }
}

function roomOf(sheetId: string): string {
  return `sheet:${sheetId}`;
}
