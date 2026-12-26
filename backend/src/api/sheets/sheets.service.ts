import { Injectable } from '@nestjs/common';
import { columnWidthsSchema, type SheetRole } from '@gridly/shared/contracts';
import { rowCellsSchema } from '@gridly/shared/document';
import { RealtimeService } from '#api/realtime/realtime.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { CreateSheetDto } from './dto/create-sheet.dto.js';
import type { RenameSheetDto } from './dto/rename-sheet.dto.js';
import type { SheetContentDto } from './dto/sheet-content.dto.js';
import type { SheetSummaryDto } from './dto/sheet-summary.dto.js';

const SHEET_FIELDS = { id: true, name: true, updatedAt: true } as const;

@Injectable()
export class SheetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeService,
  ) {}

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

  async open(id: string, role: SheetRole): Promise<SheetContentDto> {
    const sheet = await this.prisma.$transaction(
      (transaction) =>
        transaction.sheet.findUnique({
          where: { id },
          select: {
            name: true,
            version: true,
            rowCount: true,
            columnWidths: true,
            rows: { select: { position: true, cells: true }, orderBy: { position: 'asc' } },
          },
        }),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
    const { rows, columnWidths, ...properties } = sheet;
    const stored = rows.flatMap(toStoredCells);
    return {
      id,
      role,
      ...properties,
      cells: stored.flatMap(({ row, column, content }) =>
        content === '' ? [] : [{ row, column, content }],
      ),
      formats: stored.flatMap(({ row, column, format }) =>
        format ? [{ row, column, format }] : [],
      ),
      columnWidths: columnWidthsSchema.parse(columnWidths),
    };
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
    this.realtime.closeSheet(id);
  }
}

function toStoredCells({ position, cells }: { position: number; cells: Prisma.JsonValue }) {
  return Object.entries(rowCellsSchema.parse(cells)).map(([column, { content, format }]) => ({
    row: position,
    column: Number(column),
    content,
    format,
  }));
}

function toSummary(
  { id, name, updatedAt }: { id: string; name: string; updatedAt: Date },
  role: SheetRole,
): SheetSummaryDto {
  return { id, name, role, updatedAt: updatedAt.toISOString() };
}
