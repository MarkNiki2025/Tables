interface ParameterCount {
  fewest: number;
  most: number;
}

export const FUNCTION_PARAMETERS = {
  SUM: { fewest: 1, most: Infinity },
  AVG: { fewest: 1, most: Infinity },
  MIN: { fewest: 1, most: Infinity },
  MAX: { fewest: 1, most: Infinity },
  COUNT: { fewest: 1, most: Infinity },
  IF: { fewest: 2, most: 3 },
  ROUND: { fewest: 1, most: 2 },
  CONCAT: { fewest: 1, most: Infinity },
} satisfies Record<string, ParameterCount>;

export type FunctionName = keyof typeof FUNCTION_PARAMETERS;

export function isFunctionName(name: string): name is FunctionName {
  return Object.hasOwn(FUNCTION_PARAMETERS, name);
}
