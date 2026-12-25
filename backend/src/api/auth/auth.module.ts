import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessTokenGuard } from '#common/guards/access-token.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { RefreshCookie } from './utils/refresh-cookie.js';

const SIGN_IN_ATTEMPTS_PER_MINUTE = 10;
const MINUTE_MS = 60 * 1000;

export interface AuthModuleOptions {
  accessTokenSecret: string;
  secureCookies: boolean;
}

@Module({})
export class AuthModule {
  static forRoot({ accessTokenSecret, secureCookies }: AuthModuleOptions): DynamicModule {
    return {
      module: AuthModule,
      imports: [
        JwtModule.register({
          global: true,
          secret: accessTokenSecret,
          signOptions: { algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        }),
        ThrottlerModule.forRoot([{ ttl: MINUTE_MS, limit: SIGN_IN_ATTEMPTS_PER_MINUTE }]),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        { provide: RefreshCookie, useValue: new RefreshCookie(secureCookies) },
        { provide: APP_GUARD, useClass: AccessTokenGuard },
      ],
    };
  }
}
