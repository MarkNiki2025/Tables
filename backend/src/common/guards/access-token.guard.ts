import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { z } from 'zod';
import { IS_PUBLIC } from '#common/decorators/public.decorator.js';
import { ApiException } from '#common/filters/api.exception.js';

const accessTokenPayloadSchema = z.object({ sub: z.uuid() });

export interface AuthenticatedRequest extends Request {
  userId?: string;
}

@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, targets)) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    request.userId = await this.readUserId(request.headers.authorization);
    return true;
  }

  private async readUserId(authorization: string | undefined): Promise<string> {
    const token = /^Bearer (\S+)$/i.exec(authorization ?? '')?.[1];
    if (token === undefined) throw new ApiException({ code: 'UNAUTHENTICATED' });
    try {
      const payload: unknown = await this.jwt.verifyAsync(token);
      return accessTokenPayloadSchema.parse(payload).sub;
    } catch {
      throw new ApiException({ code: 'UNAUTHENTICATED' });
    }
  }
}
