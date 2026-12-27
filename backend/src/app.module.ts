import { Module, type DynamicModule } from '@nestjs/common';
import type { Env } from './infra/config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { AuthModule } from './api/auth/auth.module.js';
import { CsvModule } from './api/csv/csv.module.js';
import { HealthModule } from './api/health/health.module.js';
import { HistoryModule } from './api/history/history.module.js';
import { MailModule } from './internal/mail/mail.module.js';
import { OperationsModule } from './api/operations/operations.module.js';
import { RealtimeModule } from './api/realtime/realtime.module.js';
import { SharingModule } from './api/sharing/sharing.module.js';
import { SheetsModule } from './api/sheets/sheets.module.js';

@Module({
  imports: [HealthModule, SheetsModule, OperationsModule, HistoryModule, CsvModule, RealtimeModule],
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
        MailModule.forRoot({
          user: env.SMTP_USER,
          password: env.SMTP_PASS,
          from: env.MAIL_FROM,
          logsUnsentLinks: env.NODE_ENV !== 'production',
        }),
        SharingModule.forRoot(env.APP_URL),
      ],
    };
  }
}
