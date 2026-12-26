import { memo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { displayCell } from '@/sheet/cell/displayValue';
import type { OpenSheet } from '@/sheet/store/openSheet';
import { localeOf } from '@pages/editor/hooks/useGrid';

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
  return (
    <span id={id} data-cell-content className="block truncate px-2 leading-9">
      {displayCell(content, value, localeOf(i18n.language))}
    </span>
  );
});
