import { Module } from '@nestjs/common';
import { AccessModule } from '#internal/access/access.module.js';
import { CsvController } from './csv.controller.js';
import { CsvService } from './csv.service.js';

@Module({
  imports: [AccessModule],
  controllers: [CsvController],
  providers: [CsvService],
})
export class CsvModule {}
