import { Controller, Get, Param, Post, Query, Req, type StreamableFile } from '@nestjs/common';
import type { Request } from 'express';
import { RequireRole } from '#internal/access/utils/require-role.js';
import { ClientSignal } from '#common/decorators/client-signal.decorator.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { byUser, limitTogether, MINUTE_MS } from '#common/decorators/request-limit.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import { CsvService } from './csv.service.js';
import { exportQueryDtoSchema, type ExportQueryDto } from './dto/export-query.dto.js';
import { importQueryDtoSchema, type ImportQueryDto } from './dto/import-query.dto.js';
import type { ImportedSheetDto } from './dto/imported-sheet.dto.js';

const IMPORTS_PER_MINUTE = 5;

@Controller('sheets')
export class CsvController {
  constructor(private readonly csv: CsvService) {}

  @Post('import')
  @limitTogether('imports', { limit: IMPORTS_PER_MINUTE, ttl: MINUTE_MS, getTracker: byUser })
  import(
    @CurrentUser() userId: string,
    @Query(new ZodValidationPipe(importQueryDtoSchema)) query: ImportQueryDto,
    @Req() file: Request,
    @ClientSignal() signal: AbortSignal,
  ): Promise<ImportedSheetDto> {
    return this.csv.import(userId, query, file, signal);
  }

  @Get(':id/export')
  @RequireRole('VIEWER')
  export(
    @Param('id') sheetId: string,
    @Query(new ZodValidationPipe(exportQueryDtoSchema)) query: ExportQueryDto,
    @ClientSignal() signal: AbortSignal,
  ): Promise<StreamableFile> {
    return this.csv.export(sheetId, query, signal);
  }
}
