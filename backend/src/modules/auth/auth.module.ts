import { Module, type DynamicModule } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { AccessTokenGuard } from '../../common/guards/access-token.guard.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { RefreshCookie } from './refresh-cookie.js';
import { TokenService } from './token.service.js';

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
          secret: accessTokenSecret,
          signOptions: { algorithm: 'HS256' },
          verifyOptions: { algorithms: ['HS256'] },
        }),
        ThrottlerModule.forRoot([{ ttl: MINUTE_MS, limit: SIGN_IN_ATTEMPTS_PER_MINUTE }]),
      ],
      controllers: [AuthController],
      providers: [
        AuthService,
        PasswordService,
        TokenService,
        { provide: RefreshCookie, useValue: new RefreshCookie(secureCookies) },
        { provide: APP_GUARD, useClass: AccessTokenGuard },
      ],
    };
  }
}
