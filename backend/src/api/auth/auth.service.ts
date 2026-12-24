import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ApiException } from '../../common/filters/api.exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import type { AuthResponseDto } from './dto/auth-response.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { UpdateProfileDto } from './dto/update-profile.dto.js';
import type { UserDto } from './dto/user.dto.js';
import { hashPassword, verifyPassword } from './utils/password.js';

export const REFRESH_TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

const ACCESS_TOKEN_LIFETIME_SECONDS = 15 * 60;
const REFRESH_TOKEN_BYTES = 32;
const UNIQUE_VIOLATION = 'P2002';
const USER_FIELDS = { id: true, email: true, name: true, locale: true } as const;

export interface SignIn {
  response: AuthResponseDto;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  async register({ password, ...profile }: RegisterDto): Promise<SignIn> {
    const passwordHash = await hashPassword(password);
    const user = await this.createUser({ ...profile, passwordHash });
    return this.signIn(user, await this.startFamily(user.id));
  }

  async login({ email, password }: LoginDto): Promise<SignIn> {
    const found = await this.prisma.user.findUnique({
      where: { email },
      select: { ...USER_FIELDS, passwordHash: true },
    });
    const matches = await verifyPassword(password, found?.passwordHash ?? null);
    if (!found || !matches) throw new ApiException({ code: 'INVALID_CREDENTIALS' });

    const { id, name, locale } = found;
    return this.signIn({ id, email, name, locale }, await this.startFamily(id));
  }

  async refresh(token: string | undefined): Promise<SignIn> {
    if (token === undefined) throw new ApiException({ code: 'REFRESH_INVALID' });
    const { userId, refreshToken } = await this.rotate(token);
    const user = await this.findUser(userId);
    if (!user) throw new ApiException({ code: 'REFRESH_INVALID' });
    return this.signIn(user, refreshToken);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token !== undefined) await this.revoke(token);
  }

  async getProfile(userId: string): Promise<UserDto> {
    const user = await this.findUser(userId);
    if (!user) throw new ApiException({ code: 'UNAUTHENTICATED' });
    return user;
  }

  async updateProfile(userId: string, changes: UpdateProfileDto): Promise<UserDto> {
    const [user] = await this.prisma.user.updateManyAndReturn({
      where: { id: userId },
      data: changes,
      select: USER_FIELDS,
    });
    if (!user) throw new ApiException({ code: 'UNAUTHENTICATED' });
    return user;
  }

  private findUser(id: string): Promise<UserDto | null> {
    return this.prisma.user.findUnique({ where: { id }, select: USER_FIELDS });
  }

  private async createUser(data: Prisma.UserCreateInput): Promise<UserDto> {
    try {
      return await this.prisma.user.create({ data, select: USER_FIELDS });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === UNIQUE_VIOLATION
      ) {
        throw new ApiException({ code: 'EMAIL_TAKEN' });
      }
      throw error;
    }
  }

  private async signIn(user: UserDto, refreshToken: string): Promise<SignIn> {
    const accessToken = await this.jwt.signAsync(
      {},
      { subject: user.id, expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS },
    );
    return {
      response: { accessToken, expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS, user },
      refreshToken,
    };
  }

  private async startFamily(userId: string): Promise<string> {
    const token = generateRefreshToken();
    await this.prisma.refreshToken.create({
      data: describeToken(token, userId, randomUUID()),
    });
    return token;
  }

  private async rotate(token: string): Promise<{ userId: string; refreshToken: string }> {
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

  private async revoke(token: string): Promise<void> {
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
