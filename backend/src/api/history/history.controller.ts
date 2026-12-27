import { Controller, Get, Param, Query } from '@nestjs/common';
import type { SheetRole } from '@gridly/shared/contracts';
import { z } from 'zod';
import { CurrentSheetRole, RequireRole } from '#internal/access/utils/require-role.js';
import { ClientSignal } from '#common/decorators/client-signal.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import type { VersionContentDto } from './dto/version-content.dto.js';
import type { VersionsPageDto } from './dto/versions-page.dto.js';
import { versionsQueryDtoSchema, type VersionsQueryDto } from './dto/versions-query.dto.js';
import { HistoryService } from './history.service.js';

const versionParamsSchema = z.object({
  version: z
    .string()
    .regex(/^\d{1,10}$/)
    .transform(Number)
    .pipe(z.int().positive()),
});

@Controller('sheets/:id/versions')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  @RequireRole('VIEWER')
  list(
    @Param('id') sheetId: string,
    @Query(new ZodValidationPipe(versionsQueryDtoSchema)) query: VersionsQueryDto,
  ): Promise<VersionsPageDto> {
    return this.history.list(sheetId, query);
  }

  @Get(':version')
  @RequireRole('VIEWER')
  open(
    @Param('id') sheetId: string,
    @CurrentSheetRole() role: SheetRole,
    @Param(new ZodValidationPipe(versionParamsSchema)) { version }: { version: number },
    @ClientSignal() signal: AbortSignal,
  ): Promise<VersionContentDto> {
    return this.history.open(sheetId, role, version, signal);
  }
}
