import { Module, type DynamicModule } from '@nestjs/common';
import { MailService, type MailOptions } from './mail.service.js';

@Module({})
export class MailModule {
  static forRoot(options: MailOptions): DynamicModule {
    return {
      module: MailModule,
      global: true,
      providers: [{ provide: MailService, useValue: new MailService(options) }],
      exports: [MailService],
    };
  }
}
