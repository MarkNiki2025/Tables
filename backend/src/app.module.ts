import { Module, type DynamicModule } from '@nestjs/common';
import type { Env } from './infra/config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({
  imports: [HealthModule],
})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        PrismaModule.forRoot(env.DATABASE_URL),
        AuthModule.forRoot({
          accessTokenSecret: env.JWT_ACCESS_SECRET,
          secureCookies: env.NODE_ENV === 'production',
        }),
      ],
    };
  }
}
