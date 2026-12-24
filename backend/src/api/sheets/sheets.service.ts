import { Injectable } from '@nestjs/common';
import type { SheetRole } from '@gridly/shared/contracts';
import { ApiException } from '#common/filters/api.exception.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { CreateSheetDto } from './dto/create-sheet.dto.js';
import type { RenameSheetDto } from './dto/rename-sheet.dto.js';
import type { SheetSummaryDto } from './dto/sheet-summary.dto.js';

const SHEET_FIELDS = { id: true, name: true, updatedAt: true } as const;

@Injectable()
export class SheetsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string): Promise<SheetSummaryDto[]> {
    const memberships = await this.prisma.sheetMember.findMany({
      where: { userId },
      select: { role: true, sheet: { select: SHEET_FIELDS } },
      orderBy: { sheet: { updatedAt: 'desc' } },
    });
    return memberships.map(({ role, sheet }) => toSummary(sheet, role));
  }

  async create(userId: string, { name }: CreateSheetDto): Promise<SheetSummaryDto> {
    const sheet = await this.prisma.sheet.create({
      data: { name, members: { create: { userId, role: 'OWNER' } } },
      select: SHEET_FIELDS,
    });
    return toSummary(sheet, 'OWNER');
  }

  async rename(id: string, role: SheetRole, { name }: RenameSheetDto): Promise<SheetSummaryDto> {
    const [sheet] = await this.prisma.sheet.updateManyAndReturn({
      where: { id },
      data: { name },
      select: SHEET_FIELDS,
    });
    if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
    return toSummary(sheet, role);
  }

  async delete(id: string): Promise<void> {
    const { count } = await this.prisma.sheet.deleteMany({ where: { id } });
    if (count === 0) throw new ApiException({ code: 'NOT_FOUND' });
  }
}

function toSummary(
  { id, name, updatedAt }: { id: string; name: string; updatedAt: Date },
  role: SheetRole,
): SheetSummaryDto {
  return { id, name, role, updatedAt: updatedAt.toISOString() };
}
