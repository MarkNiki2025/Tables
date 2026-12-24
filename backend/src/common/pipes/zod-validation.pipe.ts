import type { PipeTransform } from '@nestjs/common';
import { toFieldErrors } from '@gridly/shared/contracts';
import type { z } from 'zod';
import { ApiException } from '#common/filters/api.exception.js';

export class ZodValidationPipe<Output> implements PipeTransform<unknown, Output> {
  constructor(private readonly schema: z.ZodType<Output>) {}

  transform(value: unknown): Output {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      throw new ApiException({
        code: 'VALIDATION_FAILED',
        params: { fields: toFieldErrors(result.error) },
      });
    }
    return result.data;
  }
}
