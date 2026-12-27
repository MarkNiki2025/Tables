import { Module } from '@nestjs/common';
import { AccessModule } from '#internal/access/access.module.js';
import { HistoryController } from './history.controller.js';
import { HistoryService } from './history.service.js';

@Module({
  imports: [AccessModule],
  controllers: [HistoryController],
  providers: [HistoryService],
})
export class HistoryModule {}
