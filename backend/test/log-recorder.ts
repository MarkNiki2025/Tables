import { inspect } from 'node:util';
import type { LoggerService } from '@nestjs/common';

export interface LogRecorder {
  logger: LoggerService;
  errors: () => string[];
  text: () => string;
}

export function createLogRecorder(): LogRecorder {
  const lines: string[] = [];
  const errors: string[] = [];
  const record = (...values: unknown[]) => {
    lines.push(values.map((value) => inspect(value, { depth: 10 })).join(' '));
  };
  return {
    logger: {
      log: record,
      warn: record,
      debug: record,
      verbose: record,
      fatal: record,
      error: (...values: unknown[]) => {
        record(...values);
        errors.push(lines.at(-1) ?? '');
      },
    },
    errors: () => errors,
    text: () => lines.join('\n'),
  };
}
