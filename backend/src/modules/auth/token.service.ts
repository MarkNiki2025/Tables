import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiException } from '../../common/filters/api.exception.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

export const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60;
export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const REFRESH_TOKEN_BYTES = 32;

@Injectable()
export class TokenService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  issueAccessToken(userId: string): Promise<string> {
    return this.jwt.signAsync({}, { subject: userId, expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS });
  }

  async startFamily(userId: string): Promise<string> {
    const token = generateRefreshToken();
    await this.prisma.refreshToken.create({
      data: describeToken(token, userId, randomUUID()),
    });
    return token;
  }

  async rotate(token: string): Promise<{ userId: string; refreshToken: string }> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
    });
    if (!current) throw new ApiException({ code: 'REFRESH_INVALID' });

    if (current.replacedAt === null) {
      if (current.revokedAt !== null || current.expiresAt <= new Date()) {
        throw new ApiException({ code: 'REFRESH_INVALID' });
      }
      const refreshToken = generateRefreshToken();
      if (await this.replace(current, refreshToken)) {
        return { userId: current.userId, refreshToken };
      }
    }

    await this.revokeFamily(current.familyId);
    throw new ApiException({ code: 'REFRESH_INVALID' });
  }

  async revoke(token: string): Promise<void> {
    const current = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: hashToken(token) },
      select: { familyId: true },
    });
    if (current) await this.revokeFamily(current.familyId);
  }

  private replace(
    current: { id: string; userId: string; familyId: string },
    nextToken: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      const { count } = await transaction.refreshToken.updateMany({
        where: { id: current.id, replacedAt: null, revokedAt: null },
        data: { replacedAt: new Date() },
      });
      if (count === 0) return false;
      await transaction.refreshToken.create({
        data: describeToken(nextToken, current.userId, current.familyId),
      });
      return true;
    });
  }

  private async revokeFamily(familyId: string): Promise<void> {
    let revoked: number;
    do {
      ({ count: revoked } = await this.prisma.refreshToken.updateMany({
        where: { familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      }));
    } while (revoked > 0);
  }
}

function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function describeToken(token: string, userId: string, familyId: string) {
  return {
    userId,
    familyId,
    tokenHash: hashToken(token),
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_LIFETIME_MS),
  };
}
