import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { RequireRole } from '#internal/access/utils/require-role.js';
import { ClientSignal } from '#common/decorators/client-signal.decorator.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import type { MissedLogDto } from './dto/missed-log.dto.js';
import {
  missedOperationsQueryDtoSchema,
  type MissedOperationsQueryDto,
} from './dto/missed-operations-query.dto.js';
import { sheetRequestDtoSchema, type SheetRequestDto } from './dto/sheet-request.dto.js';
import type { OperationResultDto } from './dto/operation-result.dto.js';
import { OperationsService } from './operations.service.js';

@Controller('sheets/:id/operations')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

  @Get()
  @RequireRole('VIEWER')
  listMissed(
    @Param('id') sheetId: string,
    @Query(new ZodValidationPipe(missedOperationsQueryDtoSchema)) query: MissedOperationsQueryDto,
  ): Promise<MissedLogDto> {
    return this.operations.listMissed(sheetId, query);
  }

  @Post()
  @RequireRole('EDITOR')
  @HttpCode(HttpStatus.OK)
  apply(
    @Param('id') sheetId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(sheetRequestDtoSchema)) body: SheetRequestDto,
    @ClientSignal() signal: AbortSignal,
  ): Promise<OperationResultDto> {
    return this.operations.apply(sheetId, userId, body, signal);
  }
}
