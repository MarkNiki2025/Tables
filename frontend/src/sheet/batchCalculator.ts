import { SheetCalculator, type CalculatedCell } from '@gridly/shared/calc';
import type { CalculationRequest } from './calculation';

export function createBatchCalculator(): (request: CalculationRequest) => CalculatedCell[] {
  let calculator: SheetCalculator | null = null;
  let calculatorRowCount = 0;

  return ({ rowCount, contents }) => {
    if (calculator === null || rowCount !== calculatorRowCount) {
      calculator = new SheetCalculator(rowCount);
      calculatorRowCount = rowCount;
    }
    return calculator.update(contents);
  };
}
