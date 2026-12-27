import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import type { LoggedOperation, SheetRole } from '@gridly/shared/contracts';
import { AccessService } from '#internal/access/access.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import { hashToken } from '#common/secret-token.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { SelectionDto } from './dto/selection-update.dto.js';
import { PacedSender } from './utils/paced-sender.js';
import { Presence } from './utils/presence.js';
import { guestsRoom, memberRoom, membersRoom, sheetRoom } from './utils/rooms.js';
import type { SheetServer, SheetSocket, Visitor } from './utils/sheet-socket.js';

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
    const { visitor, participantId } = socket.data;
    const version =
      'userId' in visitor
        ? await this.joinAsMember(socket, sheetId, visitor.userId)
        : await this.joinAsGuest(socket, sheetId, visitor.shareToken);
    return { version, participantId };
  }

  leave(socket: SheetSocket): void {
    const { sheetId, participantId, visitor } = socket.data;
    if (sheetId === undefined) return;
    delete socket.data.sheetId;
    for (const room of roomsOf(sheetId, visitor)) void socket.leave(room);
    if (this.presence.leave(sheetId, participantId)) this.presenceSender.request(sheetId);
  }

  select(socket: SheetSocket, selection: SelectionDto | null): void {
    const { sheetId, participantId } = socket.data;
    if (sheetId === undefined) return;
    if (this.presence.select(sheetId, participantId, selection)) {
      this.presenceSender.request(sheetId);
    }
  }

  sendOperation(sheetId: string, operation: LoggedOperation): void {
    this.server?.to(sheetRoom(sheetId)).emit('operation', operation);
  }

  changeRole(sheetId: string, userId: string, role: SheetRole): void {
    this.server?.to(memberRoom(sheetId, userId)).emit('role', { role });
  }

  closeSheet(sheetId: string): void {
    this.presence.close(sheetId);
    this.closeRoom(sheetRoom(sheetId));
  }

  removeMember(sheetId: string, userId: string): void {
    this.closeRoom(memberRoom(sheetId, userId));
  }

  removeGuests(sheetId: string): void {
    for (const guest of this.closeRoom(guestsRoom(sheetId))) guest.disconnect();
  }

  private async joinAsMember(
    socket: SheetSocket,
    sheetId: string,
    userId: string,
  ): Promise<number> {
    await this.access.requireRole(sheetId, userId, 'VIEWER');

    this.enterRooms(socket, sheetId);
    const member = await this.prisma.sheetMember.findUnique({
      where: { sheetId_userId: { sheetId, userId } },
      select: {
        role: true,
        user: { select: { name: true } },
        sheet: { select: { version: true } },
      },
    });
    if (!member || !socket.rooms.has(sheetRoom(sheetId))) this.refuseEntry(socket, sheetId);

    socket.emit('role', { role: member.role });
    this.presence.enter(sheetId, { id: socket.data.participantId, userId, name: member.user.name });
    this.presenceSender.request(sheetId);
    return member.sheet.version;
  }

  private async joinAsGuest(
    socket: SheetSocket,
    sheetId: string,
    shareToken: string,
  ): Promise<number> {
    const link = await this.access.requireLink(shareToken);
    if (link.sheetId !== sheetId) throw new ApiException({ code: 'NOT_FOUND' });

    this.enterRooms(socket, sheetId);
    const sheet = await this.prisma.sheet.findUnique({
      where: { id: sheetId, shareLink: { tokenHash: hashToken(shareToken) } },
      select: { version: true },
    });
    if (!sheet || !socket.rooms.has(sheetRoom(sheetId))) this.refuseEntry(socket, sheetId);
    return sheet.version;
  }

  private enterRooms(socket: SheetSocket, sheetId: string): void {
    this.leave(socket);
    if (!socket.connected) return;
    socket.data.sheetId = sheetId;
    void socket.join(roomsOf(sheetId, socket.data.visitor));
  }

  private refuseEntry(socket: SheetSocket, sheetId: string): never {
    if (socket.data.sheetId === sheetId) this.leave(socket);
    throw new ApiException({ code: 'NOT_FOUND' });
  }

  private closeRoom(room: string): SheetSocket[] {
    this.server?.to(room).emit('closed', { code: 'NOT_FOUND' });
    const sockets = this.socketsIn(room);
    for (const socket of sockets) this.leave(socket);
    return sockets;
  }

  private socketsIn(room: string): SheetSocket[] {
    const namespace = this.server?.sockets;
    const ids = namespace?.adapter.rooms.get(room) ?? [];
    return [...ids].flatMap((id) => namespace?.sockets.get(id) ?? []);
  }

  private sendPresence(sheetId: string): void {
    this.server?.to(membersRoom(sheetId)).emit('presence', this.presence.list(sheetId));
  }
}

function roomsOf(sheetId: string, visitor: Visitor): string[] {
  return 'userId' in visitor
    ? [sheetRoom(sheetId), membersRoom(sheetId), memberRoom(sheetId, visitor.userId)]
    : [sheetRoom(sheetId), guestsRoom(sheetId)];
}
