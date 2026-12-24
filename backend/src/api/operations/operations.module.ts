import { Module } from '@nestjs/common';
import { AccessModule } from '#api/access/access.module.js';
import { OperationsController } from './operations.controller.js';
import { OperationsService } from './operations.service.js';

@Module({
  imports: [AccessModule],
  controllers: [OperationsController],
  providers: [OperationsService],
})
export class OperationsModule {}
