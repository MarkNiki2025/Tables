import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { CookieOptions, Request, Response } from 'express';
import { z } from 'zod';
import { REFRESH_TOKEN_LIFETIME_MS } from '#api/auth/auth.service.js';

const COOKIE_NAME = 'refreshToken';

const cookiesSchema = z.object({ [COOKIE_NAME]: z.string().min(1) });

export const RefreshToken = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const request = context.switchToHttp().getRequest<Request>();
  return cookiesSchema.safeParse(request.cookies).data?.[COOKIE_NAME];
});

export class RefreshCookie {
  private readonly options: CookieOptions;

  constructor(secure: boolean) {
    this.options = { httpOnly: true, sameSite: 'strict', path: '/api/auth', secure };
  }

  set(response: Response, refreshToken: string): void {
    response.cookie(COOKIE_NAME, refreshToken, {
      ...this.options,
      maxAge: REFRESH_TOKEN_LIFETIME_MS,
    });
  }

  clear(response: Response): void {
    response.clearCookie(COOKIE_NAME, this.options);
  }
}
