import { Module } from '@nestjs/common';
import { AccessModule } from '#internal/access/access.module.js';
import { RealtimeModule } from '#api/realtime/realtime.module.js';
import { SheetsController } from './sheets.controller.js';
import { SheetsService } from './sheets.service.js';

@Module({
  imports: [AccessModule, RealtimeModule],
  controllers: [SheetsController],
  providers: [SheetsService],
  exports: [SheetsService],
})
export class SheetsModule {}
