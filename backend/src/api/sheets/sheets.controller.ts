import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import type { SheetRole } from '@gridly/shared/contracts';
import { CurrentSheetRole, RequireRole } from '#internal/access/utils/require-role.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import { createSheetDtoSchema, type CreateSheetDto } from './dto/create-sheet.dto.js';
import { renameSheetDtoSchema, type RenameSheetDto } from './dto/rename-sheet.dto.js';
import type { SheetContentDto } from './dto/sheet-content.dto.js';
import type { SheetSummaryDto } from './dto/sheet-summary.dto.js';
import { SheetsService } from './sheets.service.js';

@Controller('sheets')
export class SheetsController {
  constructor(private readonly sheets: SheetsService) {}

  @Get()
  list(@CurrentUser() userId: string): Promise<SheetSummaryDto[]> {
    return this.sheets.list(userId);
  }

  @Post()
  create(
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(createSheetDtoSchema)) body: CreateSheetDto,
  ): Promise<SheetSummaryDto> {
    return this.sheets.create(userId, body);
  }

  @Get(':id')
  @RequireRole('VIEWER')
  open(@Param('id') id: string, @CurrentSheetRole() role: SheetRole): Promise<SheetContentDto> {
    return this.sheets.open(id, role);
  }

  @Patch(':id')
  @RequireRole('OWNER')
  rename(
    @Param('id') id: string,
    @CurrentSheetRole() role: SheetRole,
    @Body(new ZodValidationPipe(renameSheetDtoSchema)) body: RenameSheetDto,
  ): Promise<SheetSummaryDto> {
    return this.sheets.rename(id, role, body);
  }

  @Delete(':id')
  @RequireRole('OWNER')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param('id') id: string): Promise<void> {
    return this.sheets.delete(id);
  }
}
