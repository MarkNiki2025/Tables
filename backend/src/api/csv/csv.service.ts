import { Readable } from 'node:stream';
import { Injectable, StreamableFile } from '@nestjs/common';
import type { CellContent } from '@gridly/shared/contracts';
import { rowCellsSchema } from '@gridly/shared/document';
import type { Request } from 'express';
import { saveImport } from '#api/operations/utils/import-operation.js';
import { SHEET_FIELDS, toSummary } from '#api/sheets/utils/sheet-summary.js';
import { ApiException } from '#common/filters/api.exception.js';
import { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { ExportQueryDto } from './dto/export-query.dto.js';
import type { ImportQueryDto } from './dto/import-query.dto.js';
import type { ImportedSheetDto } from './dto/imported-sheet.dto.js';
import { computeCsv } from './utils/compute-csv.js';
import { readCsv, refuseUnreadableBody } from './utils/read-csv.js';
import { WorkLine } from './utils/work-line.js';

const IMPORTS_AT_ONCE = 2;
const EXPORTS_AT_ONCE = 1;
const TRANSACTION_TIMEOUT_MS = 20_000;
const ROWS_PER_PAGE = 1_000;

@Injectable()
export class CsvService {
  private readonly imports = new WorkLine(IMPORTS_AT_ONCE);
  private readonly exports = new WorkLine(EXPORTS_AT_ONCE);

  constructor(private readonly prisma: PrismaService) {}

  async import(
    userId: string,
    { name, fileName, encoding, delimiter }: ImportQueryDto,
    file: Request,
    signal: AbortSignal,
  ): Promise<ImportedSheetDto> {
    refuseUnreadableBody(file);
    return this.imports.run(async () => {
      const { rows, cellCount } = await readCsv(file, { encoding, delimiter }, signal);
      const sheet = await this.prisma.$transaction(
        async (transaction) => {
          const imported = { name, fileName, rows, cellCount };
          const id = await saveImport(transaction, userId, imported, signal);
          return transaction.sheet.findUniqueOrThrow({ where: { id }, select: SHEET_FIELDS });
        },
        { timeout: TRANSACTION_TIMEOUT_MS },
      );
      return toSummary(sheet, 'OWNER');
    }, signal);
  }

  async export(
    sheetId: string,
    { locale }: ExportQueryDto,
    signal: AbortSignal,
  ): Promise<StreamableFile> {
    return this.exports.run(async () => {
      let name = '';
      const pieces = await computeCsv(
        async (send) => {
          name = await this.readSheet(sheetId, send, signal);
        },
        locale,
        signal,
      );
      return new StreamableFile(Readable.from(pieces), {
        type: 'text/csv; charset=utf-8',
        disposition: attachmentNamed(`${name}.csv`),
      });
    }, signal);
  }

  private readSheet(
    sheetId: string,
    send: (cells: CellContent[]) => void,
    signal: AbortSignal,
  ): Promise<string> {
    return this.prisma.$transaction(
      async (transaction) => {
        const sheet = await transaction.sheet.findUnique({
          where: { id: sheetId },
          select: { name: true },
        });
        if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });

        let after = -1;
        for (;;) {
          signal.throwIfAborted();
          const rows = await transaction.sheetRow.findMany({
            where: { sheetId, position: { gt: after } },
            select: { position: true, cells: true },
            orderBy: { position: 'asc' },
            take: ROWS_PER_PAGE,
          });
          send(rows.flatMap(filledCells));
          if (rows.length < ROWS_PER_PAGE) return sheet.name;
          after = rows.at(-1)!.position;
        }
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        timeout: TRANSACTION_TIMEOUT_MS,
      },
    );
  }
}

function filledCells(row: { position: number; cells: Prisma.JsonValue }): CellContent[] {
  return Object.entries(rowCellsSchema.parse(row.cells))
    .filter(([, { content }]) => content !== '')
    .map(([column, { content }]) => ({ row: row.position, column: Number(column), content }));
}

function attachmentNamed(fileName: string): string {
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="sheet.csv"; filename*=UTF-8''${encoded}`;
}
