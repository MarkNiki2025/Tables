import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { RequireRole } from '#api/access/utils/require-role.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import type { MissedOperationsDto } from './dto/missed-operations.dto.js';
import {
  missedOperationsQueryDtoSchema,
  type MissedOperationsQueryDto,
} from './dto/missed-operations-query.dto.js';
import {
  operationRequestDtoSchema,
  type OperationRequestDto,
} from './dto/operation-request.dto.js';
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
  ): Promise<MissedOperationsDto> {
    return this.operations.listMissed(sheetId, query);
  }

  @Post()
  @RequireRole('EDITOR')
  @HttpCode(HttpStatus.OK)
  apply(
    @Param('id') sheetId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(operationRequestDtoSchema)) body: OperationRequestDto,
  ): Promise<OperationResultDto> {
    return this.operations.apply(sheetId, userId, body);
  }
}
