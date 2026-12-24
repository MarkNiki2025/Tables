import { Body, Controller, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { RequireRole } from '#api/access/utils/require-role.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import {
  operationRequestDtoSchema,
  type OperationRequestDto,
} from './dto/operation-request.dto.js';
import type { OperationResultDto } from './dto/operation-result.dto.js';
import { OperationsService } from './operations.service.js';

@Controller('sheets/:id/operations')
export class OperationsController {
  constructor(private readonly operations: OperationsService) {}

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
