import { Module, type DynamicModule } from '@nestjs/common';
import type { Env } from './infra/config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { AuthModule } from './api/auth/auth.module.js';
import { HealthModule } from './api/health/health.module.js';
import { HistoryModule } from './api/history/history.module.js';
import { OperationsModule } from './api/operations/operations.module.js';
import { RealtimeModule } from './api/realtime/realtime.module.js';
import { SheetsModule } from './api/sheets/sheets.module.js';

@Module({
  imports: [HealthModule, SheetsModule, OperationsModule, HistoryModule, RealtimeModule],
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
