import type { Locale } from '../contracts/user.js';

const TEXT_OR_WORD = String.raw`"(?:[^"]|"")*"|\$?[\p{L}_][\p{L}\p{N}_.$]*`;
const UKRAINIAN_PART = new RegExp(String.raw`${TEXT_OR_WORD}|\d+,\d+|[;,]`, 'gu');
const CANONICAL_PART = new RegExp(String.raw`${TEXT_OR_WORD}|\d+\.\d+|,`, 'gu');
const UKRAINIAN_DECIMAL = /^\s*[+-]?\d*,\d+(?:E[+-]?\d+)?\s*$/i;
const CANONICAL_DECIMAL = /^\s*[+-]?\d*\.\d+(?:E[+-]?\d+)?\s*$/i;

export function toCanonicalContent(typed: string, locale: Locale): string {
  if (locale === 'en') return typed;
  if (typed.startsWith('=')) return typed.replace(UKRAINIAN_PART, ukrainianPartToCanonical);
  return UKRAINIAN_DECIMAL.test(typed) ? typed.replace(',', '.') : typed;
}

export function toLocalContent(canonical: string, locale: Locale): string {
  if (locale === 'en') return canonical;
  if (canonical.startsWith('=')) return canonical.replace(CANONICAL_PART, canonicalPartToUkrainian);
  return CANONICAL_DECIMAL.test(canonical) ? canonical.replace('.', ',') : canonical;
}

function ukrainianPartToCanonical(part: string): string {
  if (part === ';') return ',';
  if (part === ',') return ';';
  return startsWithDigit(part) ? part.replace(',', '.') : part;
}

function canonicalPartToUkrainian(part: string): string {
  if (part === ',') return ';';
  return startsWithDigit(part) ? part.replace('.', ',') : part;
}

function startsWithDigit(part: string): boolean {
  return /^\d/.test(part);
}
