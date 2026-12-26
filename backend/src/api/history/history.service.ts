import { Injectable } from '@nestjs/common';
import type { CellPosition, SheetRole } from '@gridly/shared/contracts';
import { cellAt, cellKey, VERSIONS_PER_PAGE, type SavedStep } from '@gridly/shared/document';
import { readSteps } from '#api/operations/utils/operation-log.js';
import { rebuildVersion } from '#api/operations/utils/rebuild-version.js';
import { readVersionEntries } from '#api/operations/utils/version-log.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { VersionContentDto } from './dto/version-content.dto.js';
import type { VersionsPageDto } from './dto/versions-page.dto.js';
import type { VersionsQueryDto } from './dto/versions-query.dto.js';

@Injectable()
export class HistoryService {
  constructor(private readonly prisma: PrismaService) {}

  async list(sheetId: string, { before }: VersionsQueryDto): Promise<VersionsPageDto> {
    const limit = VERSIONS_PER_PAGE + 1;
    const entries = await readVersionEntries(this.prisma, sheetId, before, limit);
    return { versions: entries.slice(0, VERSIONS_PER_PAGE), hasMore: entries.length === limit };
  }

  async open(
    sheetId: string,
    role: SheetRole,
    version: number,
    signal: AbortSignal,
  ): Promise<VersionContentDto> {
    const { name, state } = await rebuildVersion(this.prisma, sheetId, version, signal);
    const [step] = await readSteps(this.prisma, sheetId, { after: version - 1, upTo: version });
    if (!step) throw new Error(`No operation for version ${version}`);
    const { rowCount, columnWidths } = state;
    const cells = [...state.cells].map(([key, content]) => ({ ...cellAt(key), content }));
    const formats = [...state.formats].map(([key, format]) => ({ ...cellAt(key), format }));
    return {
      sheet: { id: sheetId, name, role, version, rowCount, cells, formats, columnWidths },
      changedCells: changedCells(step),
    };
  }
}

function changedCells(step: SavedStep): CellPosition[] {
  return [...new Set(changedPositions(step).map(cellKey))].map(cellAt);
}

function changedPositions({ change, previous, previousLook }: SavedStep): CellPosition[] {
  if (change.type === 'RESTORE') return [...previous, ...(previousLook?.formats ?? [])];
  return [
    ...('cells' in change ? (change.cells ?? []) : []),
    ...('formats' in change ? (change.formats ?? []) : []),
  ];
}
