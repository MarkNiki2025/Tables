import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
} from '@nestjs/websockets';
import { REALTIME_PATH } from '@gridly/shared/contracts';
import { AccessService } from '#internal/access/access.service.js';
import { Public } from '#common/decorators/public.decorator.js';
import { ApiException } from '#common/filters/api.exception.js';
import { reportFailure } from '#common/filters/error.filter.js';
import { readAccessToken } from '#common/guards/access-token.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import { handshakeDtoSchema } from './dto/handshake.dto.js';
import type { JoinAnswerDto } from './dto/join-answer.dto.js';
import { joinRequestDtoSchema } from './dto/join-request.dto.js';
import { selectionUpdateDtoSchema } from './dto/selection-update.dto.js';
import { RealtimeService } from './realtime.service.js';
import type { SheetServer, SheetSocket, SocketData } from './utils/sheet-socket.js';

const MESSAGE_MAX_BYTES = 10 * 1024;
const GUEST_SESSION_MS = 15 * 60 * 1000;

const joinRequestPipe = new ZodValidationPipe(joinRequestDtoSchema);

@Public()
@WebSocketGateway({
  path: REALTIME_PATH,
  maxHttpBufferSize: MESSAGE_MAX_BYTES,
  serveClient: false,
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(RealtimeGateway.name);
  private readonly expiryTimers = new WeakMap<SheetSocket, NodeJS.Timeout>();

  constructor(
    private readonly realtime: RealtimeService,
    private readonly jwt: JwtService,
    private readonly access: AccessService,
  ) {}

  afterInit(server: SheetServer): void {
    this.realtime.useServer(server);
    server.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        (failure: unknown) => next(this.refuse(failure)),
      );
    });
  }

  handleConnection(socket: SheetSocket): void {
    const timer = setTimeout(
      () => socket.disconnect(true),
      Math.max(0, socket.data.expiresAt - Date.now()),
    );
    this.expiryTimers.set(socket, timer);
  }

  handleDisconnect(socket: SheetSocket): void {
    clearTimeout(this.expiryTimers.get(socket));
    this.realtime.leave(socket);
  }

  @SubscribeMessage('join')
  async join(
    @ConnectedSocket() socket: SheetSocket,
    @MessageBody() body: unknown,
  ): Promise<JoinAnswerDto> {
    try {
      const { sheetId } = joinRequestPipe.transform(body);
      return { ok: true, ...(await this.realtime.join(socket, sheetId)) };
    } catch (failure) {
      return { ok: false, error: reportFailure(failure, this.logger).error };
    }
  }

  @SubscribeMessage('selection')
  select(@ConnectedSocket() socket: SheetSocket, @MessageBody() body: unknown): void {
    const selection = selectionUpdateDtoSchema.safeParse(body);
    if (selection.success) this.realtime.select(socket, selection.data);
  }

  private async authenticate(socket: SheetSocket): Promise<void> {
    socket.data = { ...(await this.identify(socket.handshake.auth)), participantId: randomUUID() };
  }

  private async identify(auth: unknown): Promise<Pick<SocketData, 'visitor' | 'expiresAt'>> {
    const handshake = handshakeDtoSchema.safeParse(auth).data;
    if (!handshake) throw new ApiException({ code: 'UNAUTHENTICATED' });
    if ('token' in handshake) {
      const { userId, expiresAt } = await readAccessToken(this.jwt, handshake.token);
      return { visitor: { userId }, expiresAt };
    }
    const link = await this.access.requireLink(handshake.shareToken);
    return {
      visitor: { shareToken: handshake.shareToken },
      expiresAt: Math.min(link.expiresAt.getTime(), Date.now() + GUEST_SESSION_MS),
    };
  }

  private refuse(failure: unknown): Error {
    const { error } = reportFailure(failure, this.logger);
    return Object.assign(new Error(error.code), { data: { code: error.code } });
  }
}
