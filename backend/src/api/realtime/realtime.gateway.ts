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
import { z } from 'zod';
import { Public } from '#common/decorators/public.decorator.js';
import { reportFailure } from '#common/filters/error.filter.js';
import { readAccessToken } from '#common/guards/access-token.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import type { JoinAnswerDto } from './dto/join-answer.dto.js';
import { joinRequestDtoSchema } from './dto/join-request.dto.js';
import { selectionUpdateDtoSchema } from './dto/selection-update.dto.js';
import { RealtimeService } from './realtime.service.js';
import type { SheetServer, SheetSocket } from './utils/sheet-socket.js';

const MESSAGE_MAX_BYTES = 10 * 1024;

const handshakeSchema = z.object({ token: z.string() });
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
  ) {}

  afterInit(server: SheetServer): void {
    this.realtime.useServer(server);
    server.use((socket, next) => {
      this.authenticate(socket).then(
        () => next(),
        () => next(unauthenticated()),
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
    const { token } = handshakeSchema.parse(socket.handshake.auth);
    socket.data = { ...(await readAccessToken(this.jwt, token)), participantId: randomUUID() };
  }
}

function unauthenticated(): Error {
  return Object.assign(new Error('UNAUTHENTICATED'), { data: { code: 'UNAUTHENTICATED' } });
}
