import { Module } from '@nestjs/common';
import { AccessModule } from '#internal/access/access.module.js';
import { RealtimeModule } from '#api/realtime/realtime.module.js';
import { OperationsController } from './operations.controller.js';
import { OperationsService } from './operations.service.js';

@Module({
  imports: [AccessModule, RealtimeModule],
  controllers: [OperationsController],
  providers: [OperationsService],
  exports: [OperationsService],
})
export class OperationsModule {}
