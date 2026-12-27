import { Module, type DynamicModule } from '@nestjs/common';
import { AccessModule } from '#internal/access/access.module.js';
import { OperationsModule } from '#api/operations/operations.module.js';
import { RealtimeModule } from '#api/realtime/realtime.module.js';
import { SheetsModule } from '#api/sheets/sheets.module.js';
import { SharingController } from './sharing.controller.js';
import { SharingService } from './sharing.service.js';
import { InvitationLetter } from './utils/invitation-letter.js';

@Module({})
export class SharingModule {
  static forRoot(appUrl: string): DynamicModule {
    return {
      module: SharingModule,
      imports: [AccessModule, RealtimeModule, SheetsModule, OperationsModule],
      controllers: [SharingController],
      providers: [
        SharingService,
        { provide: InvitationLetter, useValue: new InvitationLetter(appUrl) },
      ],
    };
  }
}
