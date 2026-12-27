import { structureChangeSchema, type StructureChange } from '@gridly/shared/contracts';
import { axisOf } from '@gridly/shared/document';
import { columnName } from '@gridly/shared/formula';
import { useTranslation } from 'react-i18next';
import { ContextMenu } from '@components/ContextMenu';
import type { MenuItem } from '@components/Menu';
import type { Grid } from '@features/sheet/hooks/useGrid';

export interface MenuPlace {
  x: number;
  y: number;
}

interface StructureMenuProps {
  grid: Grid;
  at: MenuPlace;
  offline: boolean;
  onClose: () => void;
}

export function linesLabel(change: StructureChange): string {
  const name = (line: number) => (axisOf(change) === 'row' ? String(line + 1) : columnName(line));
  const { at, count } = change;
  return count === 1 ? name(at) : `${name(at)}–${name(at + count - 1)}`;
}

export function StructureMenu({ grid, at, offline, onClose }: StructureMenuProps) {
  const { t } = useTranslation();
  const { top, left, bottom, right } = grid.selection.range();
  const rows = bottom - top + 1;
  const columns = right - left + 1;

  const item = (label: string, change: StructureChange, danger = false): MenuItem => ({
    label,
    danger,
    disabled: offline || !structureChangeSchema.safeParse(change).success,
    onSelect: () => grid.changeStructure(change),
  });
  const deleteRows: StructureChange = { type: 'DELETE_ROWS', at: top, count: rows };
  const deleteColumns: StructureChange = { type: 'DELETE_COLUMNS', at: left, count: columns };

  const items = [
    item(t('editor.structure.insertRowsAbove', { count: rows }), {
      type: 'INSERT_ROWS',
      at: top,
      count: rows,
    }),
    item(t('editor.structure.insertRowsBelow', { count: rows }), {
      type: 'INSERT_ROWS',
      at: bottom + 1,
      count: rows,
    }),
    item(
      t('editor.structure.deleteRows', { count: rows, lines: linesLabel(deleteRows) }),
      deleteRows,
      true,
    ),
    item(t('editor.structure.insertColumnsLeft', { count: columns }), {
      type: 'INSERT_COLUMNS',
      at: left,
      count: columns,
    }),
    item(t('editor.structure.insertColumnsRight', { count: columns }), {
      type: 'INSERT_COLUMNS',
      at: right + 1,
      count: columns,
    }),
    item(
      t('editor.structure.deleteColumns', { count: columns, lines: linesLabel(deleteColumns) }),
      deleteColumns,
      true,
    ),
  ];

  return <ContextMenu label={t('editor.structure.menu')} items={items} at={at} onClose={onClose} />;
}
