import { createBatchCalculator } from './batchCalculator';
import type { CalculationRequest } from './calculation';

const calculate = createBatchCalculator();

addEventListener('message', (event: MessageEvent<CalculationRequest>) => {
  postMessage(calculate(event.data));
});
