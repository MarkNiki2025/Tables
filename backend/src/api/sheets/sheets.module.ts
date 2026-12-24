import { Module } from '@nestjs/common';
import { AccessModule } from '#api/access/access.module.js';
import { SheetsController } from './sheets.controller.js';
import { SheetsService } from './sheets.service.js';

@Module({
  imports: [AccessModule],
  controllers: [SheetsController],
  providers: [SheetsService],
})
export class SheetsModule {}
