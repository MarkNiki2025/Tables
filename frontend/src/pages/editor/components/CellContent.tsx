import { memo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { displayCell } from '@/sheet/cell/displayValue';
import type { OpenSheet } from '@/sheet/store/openSheet';
import { localeOf } from '@pages/editor/hooks/useGrid';
import { formatClasses } from './formatClasses';

interface CellContentProps {
  sheet: OpenSheet;
  row: number;
  column: number;
  id: string;
}

export const CellContent = memo(function CellContent({ sheet, row, column, id }: CellContentProps) {
  const { i18n } = useTranslation();
  const content = useSyncExternalStore(sheet.subscribe, () => sheet.getCell(row, column));
  const value = useSyncExternalStore(sheet.subscribe, () => sheet.getValue(row, column));
  const format = useSyncExternalStore(sheet.subscribe, () => sheet.getFormat(row, column));
  return (
    <span
      id={id}
      data-cell-content
      className={`block h-9 truncate px-2 leading-9 ${formatClasses(format, typeof value === 'number')}`}
    >
      {displayCell(content, value, localeOf(i18n.language), format?.number)}
    </span>
  );
});
