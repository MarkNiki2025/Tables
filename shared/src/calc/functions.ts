import type { FormulaNode } from '../formula/ast.js';
import type { CellAddress } from '../formula/references.js';
import { finite, isError, joinTexts, toBoolean, toNumber, type CellValue } from './values.js';

export interface CellReader {
  valueAt(address: CellAddress): CellValue;
  filledValues(from: CellAddress, to: CellAddress): Iterable<CellValue>;
}

export interface CallContext {
  cells: CellReader;
  evaluate: (node: FormulaNode) => CellValue;
}

type SheetFunction = (parameters: FormulaNode[], context: CallContext) => CellValue;

interface Summary {
  count: number;
  sum: number;
  min: number;
  max: number;
}

const OMITTED: FormulaNode = { type: 'blank' };

const functions = new Map<string, SheetFunction>([
  ['SUM', summarized(({ sum }) => finite(sum))],
  [
    'AVG',
    summarized(({ sum, count }) => (count === 0 ? { error: '#DIV/0!' } : finite(sum / count))),
  ],
  ['MIN', summarized(({ min, count }) => (count === 0 ? 0 : min))],
  ['MAX', summarized(({ max, count }) => (count === 0 ? 0 : max))],
  ['COUNT', withParameters(1, Infinity, countNumbers)],
  ['IF', withParameters(2, 3, chooseBranch)],
  ['ROUND', withParameters(1, 2, round)],
  [
    'CONCAT',
    withParameters(1, Infinity, (parameters, context) => joinTexts(allValues(parameters, context))),
  ],
]);

export function callFunction(
  name: string,
  parameters: FormulaNode[],
  context: CallContext,
): CellValue {
  const run = functions.get(name);
  return run ? run(parameters, context) : { error: '#NAME?' };
}

function withParameters(fewest: number, most: number, run: SheetFunction): SheetFunction {
  return (parameters, context) =>
    parameters.length < fewest || parameters.length > most
      ? { error: '#VALUE!' }
      : run(parameters, context);
}

function summarized(finish: (summary: Summary) => CellValue): SheetFunction {
  return withParameters(1, Infinity, (parameters, context) => {
    const summary: Summary = { count: 0, sum: 0, min: Infinity, max: -Infinity };
    for (const parameter of parameters) {
      for (const value of numericValuesOf(parameter, context)) {
        if (isError(value)) return value;
        if (typeof value === 'number') include(summary, value);
      }
    }
    return finish(summary);
  });
}

function include(summary: Summary, number: number): void {
  summary.count += 1;
  summary.sum += number;
  if (number < summary.min) summary.min = number;
  if (number > summary.max) summary.max = number;
}

function countNumbers(parameters: FormulaNode[], context: CallContext): CellValue {
  let count = 0;
  for (const parameter of parameters) {
    for (const value of numericValuesOf(parameter, context)) {
      if (typeof value === 'number') count += 1;
    }
  }
  return count;
}

function chooseBranch(parameters: FormulaNode[], { evaluate }: CallContext): CellValue {
  const [condition = OMITTED, whenTrue = OMITTED, whenFalse] = parameters;
  const isTrue = toBoolean(evaluate(condition));
  if (isError(isTrue)) return isTrue;
  if (isTrue) return evaluate(whenTrue);
  return whenFalse ? evaluate(whenFalse) : false;
}

function round(
  [value = OMITTED, places = OMITTED]: FormulaNode[],
  context: CallContext,
): CellValue {
  const number = toNumber(context.evaluate(value));
  if (isError(number)) return number;
  const digits = toNumber(context.evaluate(places));
  if (isError(digits)) return digits;

  const wholeDigits = Math.trunc(digits);
  const shifted = shiftPoint(Math.abs(number), wholeDigits);
  if (!Number.isFinite(shifted)) return number;
  return finite(Math.sign(number) * shiftPoint(Math.round(shifted), -wholeDigits));
}

function shiftPoint(number: number, digits: number): number {
  const [mantissa, exponent = '0'] = String(number).split('e');
  return Number(`${mantissa}e${Number(exponent) + digits}`);
}

function numericValuesOf(parameter: FormulaNode, context: CallContext): Iterable<CellValue> {
  return parameter.type === 'cell' || parameter.type === 'range'
    ? referencedValues(parameter, context)
    : [toNumber(context.evaluate(parameter))];
}

function* allValues(parameters: FormulaNode[], context: CallContext): Generator<CellValue> {
  for (const parameter of parameters) {
    if (parameter.type === 'range') yield* referencedValues(parameter, context);
    else yield context.evaluate(parameter);
  }
}

function referencedValues(
  reference: Extract<FormulaNode, { type: 'cell' | 'range' }>,
  { cells }: CallContext,
): Iterable<CellValue> {
  return reference.type === 'cell'
    ? [cells.valueAt(reference.address)]
    : cells.filledValues(reference.from, reference.to);
}
