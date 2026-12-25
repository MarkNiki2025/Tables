import { SheetCalculator, type CalculatedCell } from '@gridly/shared/calc';
import type { CalculationRequest } from './calculation';

export function createBatchCalculator(): (request: CalculationRequest) => CalculatedCell[] {
  const calculator = new SheetCalculator();
  return ({ contents }) => calculator.update(contents);
}
