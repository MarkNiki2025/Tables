import {
  FUNCTION_PARAMETERS,
  readFormulaDraft,
  toLocalContent,
  type FunctionName,
} from '@gridly/shared/formula';
import type { Locale } from '@gridly/shared/contracts';

export type ParameterName = 'value' | 'condition' | 'whenTrue' | 'whenFalse' | 'number' | 'places';

export interface ShownParameter {
  name: ParameterName;
  number: number | null;
  optional: boolean;
  repeats: boolean;
  current: boolean;
}

export type FormulaHintContent =
  | { kind: 'names'; start: number; end: number; typed: string; names: FunctionName[] }
  | { kind: 'parameters'; name: FunctionName; parameters: ShownParameter[]; separator: string };

const PARAMETER_NAMES: Record<FunctionName, ParameterName[]> = {
  SUM: ['value'],
  AVG: ['value'],
  MIN: ['value'],
  MAX: ['value'],
  COUNT: ['value'],
  IF: ['condition', 'whenTrue', 'whenFalse'],
  ROUND: ['number', 'places'],
  CONCAT: ['value'],
};

const FUNCTION_NAMES = Object.keys(FUNCTION_PARAMETERS) as FunctionName[];

function shownParameters(name: FunctionName, argumentIndex: number): ShownParameter[] {
  const { fewest, most } = FUNCTION_PARAMETERS[name];
  const names = PARAMETER_NAMES[name];
  if (most === Infinity) {
    return names.flatMap((parameter) => [
      {
        name: parameter,
        number: 1,
        optional: false,
        repeats: false,
        current: argumentIndex === 0,
      },
      { name: parameter, number: 2, optional: true, repeats: true, current: argumentIndex > 0 },
    ]);
  }
  return names.map((parameter, index) => ({
    name: parameter,
    number: null,
    optional: index >= fewest,
    repeats: false,
    current: index === argumentIndex,
  }));
}

export function formulaHint(
  draft: string,
  caret: number,
  locale: Locale,
): FormulaHintContent | null {
  const { typedName, call } = readFormulaDraft(draft, caret, locale);
  if (typedName) {
    const typed = typedName.text.toUpperCase();
    const names = FUNCTION_NAMES.filter((name) => name.startsWith(typed));
    if (names.length > 0) {
      return { kind: 'names', start: typedName.start, end: caret, typed, names };
    }
  }
  const name = FUNCTION_NAMES.find((known) => known === call?.name);
  if (!call || !name) return null;
  return {
    kind: 'parameters',
    name,
    parameters: shownParameters(name, call.argumentIndex),
    separator: `${toLocalContent('=,', locale).slice(1)} `,
  };
}
