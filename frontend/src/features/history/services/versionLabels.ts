import type { VersionEntry } from '@gridly/shared/contracts';
import { axisOf, isInsert } from '@gridly/shared/document';
import { columnName } from '@gridly/shared/formula';
import type { TFunction } from 'i18next';
import { cellAddress } from '@entities/sheet/cell/address';

export function summaryLabel({ summary, undoes }: VersionEntry, t: TFunction): string {
  if (undoes !== undefined) return t('history.undone', { version: undoes });
  if (summary.type === 'RESTORE') return t('history.restored', { version: summary.version });
  if (summary.type === 'IMPORT') return t('history.imported', { file: summary.fileName });
  if ('cellCount' in summary) {
    const { type, cellCount, first } = summary;
    const cells =
      cellCount === 1
        ? cellAddress(first.row, first.column)
        : t('history.cells', { count: cellCount });
    return type === 'SET_FORMAT' ? t('history.formatted', { cells }) : cells;
  }
  if (summary.type === 'SET_COLUMN_WIDTH') {
    return t('history.columnWidth', { column: columnName(summary.column) });
  }
  const isRow = axisOf(summary) === 'row';
  const name = (line: number) => (isRow ? String(line + 1) : columnName(line));
  const { at, count } = summary;
  const lines = count === 1 ? name(at) : `${name(at)}–${name(at + count - 1)}`;
  const key = isInsert(summary)
    ? isRow
      ? 'history.rowsInserted'
      : 'history.columnsInserted'
    : isRow
      ? 'history.rowsDeleted'
      : 'history.columnsDeleted';
  return t(key, { count, lines });
}

export function timeLabel(createdAt: string, language: string, now = new Date()): string {
  const date = new Date(createdAt);
  const time = new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(date);
  const dayOf = (moment: Date) =>
    Date.UTC(moment.getFullYear(), moment.getMonth(), moment.getDate()) / 86_400_000;
  const daysAgo = dayOf(now) - dayOf(date);
  const day =
    daysAgo === 0 || daysAgo === 1
      ? new Intl.RelativeTimeFormat(language, { numeric: 'auto' }).format(-daysAgo, 'day')
      : new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(date);
  return `${day} ${time}`;
}
