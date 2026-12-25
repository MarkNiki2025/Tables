import type { BinaryOperator } from '../formula/ast.js';
import {
  finite,
  isError,
  joinTexts,
  toNumber,
  withoutNoise,
  type CellValue,
  type ErrorValue,
} from './values.js';

type PlainValue = Exclude<CellValue, ErrorValue>;
type FilledValue = Exclude<PlainValue, null>;

const collator = new Intl.Collator('uk', { sensitivity: 'accent' });
const TYPE_ORDER = ['number', 'string', 'boolean'];

export function applyOperator(
  operator: BinaryOperator,
  left: CellValue,
  right: CellValue,
): CellValue {
  if (isError(left)) return left;
  if (isError(right)) return right;

  switch (operator) {
    case '&':
      return joinTexts([left, right]);
    case '=':
      return compare(left, right) === 0;
    case '<>':
      return compare(left, right) !== 0;
    case '<':
      return compare(left, right) < 0;
    case '>':
      return compare(left, right) > 0;
    case '<=':
      return compare(left, right) <= 0;
    case '>=':
      return compare(left, right) >= 0;
    default:
      return calculate(operator, toNumber(left), toNumber(right));
  }
}

export function negate(value: CellValue): CellValue {
  const number = toNumber(value);
  return isError(number) ? number : finite(-number);
}

function calculate(
  operator: '+' | '-' | '*' | '/' | '^',
  left: number | ErrorValue,
  right: number | ErrorValue,
): CellValue {
  if (isError(left)) return left;
  if (isError(right)) return right;

  switch (operator) {
    case '+':
      return finite(left + right);
    case '-':
      return finite(left - right);
    case '*':
      return finite(left * right);
    case '/':
      return right === 0 ? { error: '#DIV/0!' } : finite(left / right);
    case '^':
      return left === 0 && right < 0 ? { error: '#DIV/0!' } : finite(left ** right);
  }
}

function compare(left: PlainValue, right: PlainValue): number {
  const one = left ?? blankLike(right);
  const other = right ?? blankLike(left);

  if (typeof one === 'string' && typeof other === 'string') return collator.compare(one, other);
  if (typeof one === 'number' && typeof other === 'number') {
    return withoutNoise(one) - withoutNoise(other);
  }
  if (typeof one === typeof other) return Number(one) - Number(other);
  return TYPE_ORDER.indexOf(typeof one) - TYPE_ORDER.indexOf(typeof other);
}

function blankLike(value: PlainValue): FilledValue {
  if (typeof value === 'string') return '';
  if (typeof value === 'boolean') return false;
  return 0;
}
