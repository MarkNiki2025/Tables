import type { CellFormat } from '@gridly/shared/contracts';
import { Bold, Italic, TextAlignCenter, TextAlignEnd, TextAlignStart } from 'lucide-react';
import { useSyncExternalStore, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@components/Button';
import { Tooltip } from '@components/Tooltip';
import type { Grid } from '@features/sheet/hooks/useGrid';
import { FillPicker } from './FillPicker';

const ALIGN_BUTTONS = [
  { align: 'LEFT', label: 'format.alignLeft', Icon: TextAlignStart },
  { align: 'CENTER', label: 'format.alignCenter', Icon: TextAlignCenter },
  { align: 'RIGHT', label: 'format.alignRight', Icon: TextAlignEnd },
] as const;

const NUMBER_BUTTONS = [
  { number: 'NUMBER', label: 'format.number', text: '1 234,5' },
  { number: 'CURRENCY', label: 'format.currency', text: '₴' },
  { number: 'PERCENT', label: 'format.percent', text: '%' },
] as const;

export function FormatToolbar({ grid }: { grid: Grid }) {
  const { t } = useTranslation();
  const { sheet, selection } = grid;
  const row = useSyncExternalStore(selection.subscribe, () => selection.active().row);
  const column = useSyncExternalStore(selection.subscribe, () => selection.active().column);
  const format = useSyncExternalStore(sheet.subscribe, () => sheet.getFormat(row, column));

  function toggle<Key extends keyof CellFormat>(
    key: Key,
    value: CellFormat[Key],
    label: string,
    content: ReactNode,
  ) {
    return (
      <Tooltip key={label} text={label}>
        <Button
          aria-label={label}
          aria-pressed={format?.[key] === value}
          onClick={() => grid.toggleFormat(key, value)}
        >
          {content}
        </Button>
      </Tooltip>
    );
  }

  return (
    <div
      role="toolbar"
      aria-label={t('format.toolbar')}
      onMouseDown={(event) => event.preventDefault()}
      className="flex flex-wrap items-center gap-1"
    >
      {toggle('bold', true, t('format.bold'), <Bold aria-hidden="true" className="size-5" />)}
      {toggle('italic', true, t('format.italic'), <Italic aria-hidden="true" className="size-5" />)}
      {ALIGN_BUTTONS.map(({ align, label, Icon }) =>
        toggle('align', align, t(label), <Icon aria-hidden="true" className="size-5" />),
      )}
      {NUMBER_BUTTONS.map(({ number, label, text }) => toggle('number', number, t(label), text))}
      <FillPicker current={format?.fill} onSelect={(fill) => grid.formatSelection('fill', fill)} />
    </div>
  );
}
