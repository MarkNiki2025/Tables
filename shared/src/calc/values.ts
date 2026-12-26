import { typedText } from '../document/typed-text.js';
import type { CellError } from '../formula/errors.js';

export interface ErrorValue {
  error: CellError;
}

export type CellValue = number | string | boolean | null | ErrorValue;

export const TEXT_MAX_LENGTH = 50_000;

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:E[+-]?\d+)?$/i;
const SIGNIFICANT_DIGITS = 15;

export function isError(value: CellValue): value is ErrorValue {
  return typeof value === 'object' && value !== null;
}

export function readTypedValue(content: string): CellValue {
  if (content === '') return null;
  const text = typedText(content);
  if (text !== null) return text;
  const number = toNumber(content);
  if (!isError(number)) return number;
  const boolean = toBoolean(content);
  return isError(boolean) ? content : boolean;
}

export function toNumber(value: CellValue): number | ErrorValue {
  if (typeof value === 'number' || isError(value)) return value;
  if (typeof value !== 'string') return Number(value);
  const text = value.trim();
  return NUMBER.test(text) ? finite(Number(text)) : { error: '#VALUE!' };
}

export function toText(value: CellValue): string | ErrorValue {
  if (typeof value === 'string' || isError(value)) return value;
  if (value === null) return '';
  return String(typeof value === 'number' ? withoutNoise(value) : value).toUpperCase();
}

export function toBoolean(value: CellValue): boolean | ErrorValue {
  if (isError(value)) return value;
  if (typeof value !== 'string') return Boolean(value);
  const text = value.toUpperCase();
  return text === 'TRUE' || text === 'FALSE' ? text === 'TRUE' : { error: '#VALUE!' };
}

export function finite(value: number): number | ErrorValue {
  return Number.isFinite(value) ? value + 0 : { error: '#VALUE!' };
}

export function withoutNoise(value: number): number {
  return Number(value.toPrecision(SIGNIFICANT_DIGITS));
}

export function joinTexts(values: Iterable<CellValue>): string | ErrorValue {
  let joined = '';
  for (const value of values) {
    const text = toText(value);
    if (typeof text !== 'string') return text;
    if (joined.length + text.length > TEXT_MAX_LENGTH) return { error: '#VALUE!' };
    joined += text;
  }
  return joined;
}
