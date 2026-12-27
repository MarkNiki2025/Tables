import type { CellFormat } from '@gridly/shared/contracts';

export const FILL_CLASSES: Record<NonNullable<CellFormat['fill']>, string> = {
  RED: 'bg-fill-red',
  ORANGE: 'bg-fill-orange',
  YELLOW: 'bg-fill-yellow',
  GREEN: 'bg-fill-green',
  TEAL: 'bg-fill-teal',
  BLUE: 'bg-fill-blue',
  PURPLE: 'bg-fill-purple',
  GRAY: 'bg-fill-gray',
};

const ALIGN_CLASSES: Record<NonNullable<CellFormat['align']>, string> = {
  LEFT: 'text-left',
  CENTER: 'text-center',
  RIGHT: 'text-right',
};

export function formatClasses(format: CellFormat | null, isNumber: boolean): string {
  const align = format?.align ?? (isNumber ? 'RIGHT' : 'LEFT');
  return [
    ALIGN_CLASSES[align],
    format?.bold ? 'font-bold' : '',
    format?.italic ? 'italic' : '',
    format?.fill ? FILL_CLASSES[format.fill] : '',
  ].join(' ');
}
