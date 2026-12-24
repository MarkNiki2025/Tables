import { Injectable } from '@nestjs/common';
import type {
  AuthResponse,
  LoginRequest,
  RegisterRequest,
  UpdateProfileRequest,
  User,
} from '@gridly/shared/contracts';
import { ApiException } from '../../common/filters/api.exception.js';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { PasswordService } from './password.service.js';
import { ACCESS_TOKEN_LIFETIME_SECONDS, TokenService } from './token.service.js';

const UNIQUE_VIOLATION = 'P2002';
const USER_FIELDS = { id: true, email: true, name: true, locale: true } as const;

export interface SignIn {
  response: AuthResponse;
  refreshToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  async register({ password, ...profile }: RegisterRequest): Promise<SignIn> {
    const passwordHash = await this.passwords.hash(password);
    const user = await this.createUser({ ...profile, passwordHash });
    return this.signIn(user, await this.tokens.startFamily(user.id));
  }

  async login({ email, password }: LoginRequest): Promise<SignIn> {
    const found = await this.prisma.user.findUnique({
      where: { email },
      select: { ...USER_FIELDS, passwordHash: true },
    });
    const matches = await this.passwords.verify(password, found?.passwordHash ?? null);
    if (!found || !matches) throw new ApiException({ code: 'INVALID_CREDENTIALS' });

    const { id, name, locale } = found;
    return this.signIn({ id, email, name, locale }, await this.tokens.startFamily(id));
  }

  async refresh(token: string | undefined): Promise<SignIn> {
    if (token === undefined) throw new ApiException({ code: 'REFRESH_INVALID' });
    const { userId, refreshToken } = await this.tokens.rotate(token);
    const user = await this.findUser(userId);
    if (!user) throw new ApiException({ code: 'REFRESH_INVALID' });
    return this.signIn(user, refreshToken);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token !== undefined) await this.tokens.revoke(token);
  }

  async getProfile(userId: string): Promise<User> {
    const user = await this.findUser(userId);
    if (!user) throw new ApiException({ code: 'UNAUTHENTICATED' });
    return user;
  }

  async updateProfile(userId: string, changes: UpdateProfileRequest): Promise<User> {
    const [user] = await this.prisma.user.updateManyAndReturn({
      where: { id: userId },
      data: changes,
      select: USER_FIELDS,
    });
    if (!user) throw new ApiException({ code: 'UNAUTHENTICATED' });
    return user;
  }

  private findUser(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id }, select: USER_FIELDS });
  }

  private async createUser(data: Prisma.UserCreateInput): Promise<User> {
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

  private async signIn(user: User, refreshToken: string): Promise<SignIn> {
    const accessToken = await this.tokens.issueAccessToken(user.id);
    return {
      response: { accessToken, expiresIn: ACCESS_TOKEN_LIFETIME_SECONDS, user },
      refreshToken,
    };
  }
}
