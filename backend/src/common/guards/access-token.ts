import type { JwtService } from '@nestjs/jwt';
import { z } from 'zod';
import { ApiException } from '#common/filters/api.exception.js';

const SECOND_MS = 1000;

const accessTokenPayloadSchema = z.object({ sub: z.uuid(), exp: z.int() });

export interface AccessToken {
  userId: string;
  expiresAt: number;
}

export async function readAccessToken(jwt: JwtService, token: string): Promise<AccessToken> {
  try {
    const { sub, exp } = accessTokenPayloadSchema.parse(await jwt.verifyAsync(token));
    return { userId: sub, expiresAt: exp * SECOND_MS };
  } catch {
    throw new ApiException({ code: 'UNAUTHENTICATED' });
  }
}
