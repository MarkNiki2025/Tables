import { expect, it } from 'vitest';
import { displayValue } from '@entities/sheet/cell/displayValue';

it.each([
  [undefined, 12000.5, '12000,5', '12000.5'],
  ['NUMBER', 12000.5, '12 000,5', '12,000.5'],
  ['CURRENCY', 12000.5, '12 000,50 ₴', '₴12,000.50'],
  ['PERCENT', 0.25, '25%', '25%'],
] as const)('shows %s in both languages', (format, value, ukrainian, english) => {
  const plain = (text: string) => text.replace(/\s/g, ' ');

  expect(plain(displayValue(value, 'uk', format))).toBe(ukrainian);
  expect(plain(displayValue(value, 'en', format))).toBe(english);
});

it('ignores a number format for text', () => {
  expect(displayValue('Total', 'uk', 'CURRENCY')).toBe('Total');
});
