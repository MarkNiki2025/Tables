import { setImmediate } from 'node:timers/promises';
import {
  cellKey,
  rowCellsSchema,
  stepBack,
  type SavedStep,
  type SheetState,
} from '@gridly/shared/document';
import { columnWidthsSchema } from '@gridly/shared/contracts';
import { ApiException } from '#common/filters/api.exception.js';
import { Prisma } from '#generated/prisma/client.js';
import type { PrismaService } from '#infra/prisma/prisma.service.js';
import { countMovedLines, invalid, readSteps } from './operation-log.js';
import { rebuildInTurn } from './rebuild-line.js';
import { countContentsAndFormats } from './sheet-rows.js';

const REBUILT_CELLS_MAX = 3_000_000;
const STEPS_PER_PAGE = 20;

export interface RebuiltVersion {
  name: string;
  version: number;
  state: SheetState;
}

export async function rebuildVersion(
  prisma: PrismaService,
  sheetId: string,
  version: number,
  signal: AbortSignal,
): Promise<RebuiltVersion> {
  const size = await estimateRebuild(prisma, sheetId, version);
  return rebuildInTurn(size, () => rebuild(prisma, sheetId, version, signal), signal);
}

async function estimateRebuild(
  prisma: PrismaService,
  sheetId: string,
  version: number,
): Promise<number> {
  const sheet = await prisma.sheet.findUnique({
    where: { id: sheetId },
    select: { version: true },
  });
  if (!sheet) throw new ApiException({ code: 'NOT_FOUND' });
  const range = { after: version, upTo: sheet.version };
  const movedLines = await countMovedLines(prisma, sheetId, range);
  if (movedLines === 0) return 0;
  return withinLimit((await countContentsAndFormats(prisma, sheetId)) * movedLines);
}

async function rebuild(
  prisma: PrismaService,
  sheetId: string,
  version: number,
  signal: AbortSignal,
): Promise<RebuiltVersion> {
  const { name, latest, ...current } = await readSheet(prisma, sheetId);
  if (version > latest) throw invalid('version');
  const movedLines = await countMovedLines(prisma, sheetId, { after: version, upTo: latest });
  withinLimit((current.cells.size + current.formats.size) * movedLines);

  let state: SheetState = current;
  for (let upTo = latest; upTo > version; upTo -= STEPS_PER_PAGE) {
    const after = Math.max(upTo - STEPS_PER_PAGE, version);
    for (const step of await readSteps(prisma, sheetId, { after, upTo })) {
      signal.throwIfAborted();
      state = await stepBackInTurns(state, step);
    }
  }
  return { name, version, state };
}

function withinLimit(size: number): number {
  if (size > REBUILT_CELLS_MAX) throw new ApiException({ code: 'VERSION_TOO_FAR' });
  return size;
}

function readCells(
  rows: { position: number; cells: Prisma.JsonValue }[],
): Pick<SheetState, 'cells' | 'formats'> {
  const state: Pick<SheetState, 'cells' | 'formats'> = { cells: new Map(), formats: new Map() };
  for (const { position, cells } of rows) {
    for (const [column, { content, format }] of Object.entries(rowCellsSchema.parse(cells))) {
      const key = cellKey({ row: position, column: Number(column) });
      if (content !== '') state.cells.set(key, content);
      if (format) state.formats.set(key, format);
    }
  }
  return state;
}

async function readSheet(prisma: PrismaService, sheetId: string) {
  const sheet = await prisma.$transaction(
    (transaction) =>
      transaction.sheet.findUnique({
        where: { id: sheetId },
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
  const { name, version: latest, rowCount, columnWidths, rows } = sheet;
  return {
    name,
    latest,
    rowCount,
    ...readCells(rows),
    columnWidths: columnWidthsSchema.parse(columnWidths),
  };
}

async function stepBackInTurns(state: SheetState, step: SavedStep): Promise<SheetState> {
  const steps = stepBack(state, step);
  let next = steps.next();
  while (!next.done) {
    await setImmediate();
    next = steps.next();
  }
  await setImmediate();
  return next.value;
}
