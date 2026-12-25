import type { PipeTransform } from '@nestjs/common';
import { toFieldErrors } from '@gridly/shared/contracts';
import { z } from 'zod';
import { ApiException } from '#common/filters/api.exception.js';

type Issue = z.core.$ZodIssue;

export class ZodValidationPipe<Output> implements PipeTransform<unknown, Output> {
  constructor(private readonly schema: z.ZodType<Output>) {}

  transform(value: unknown): Output {
    const result = this.schema.safeParse(value);
    if (!result.success) {
      const issues = result.error.issues.flatMap(issuesOfClosestOption);
      throw new ApiException({
        code: 'VALIDATION_FAILED',
        params: { fields: toFieldErrors(new z.ZodError(issues)) },
      });
    }
    return result.data;
  }
}

function issuesOfClosestOption(issue: Issue): Issue[] {
  if (issue.code !== 'invalid_union') return [issue];
  const [closest] = issue.errors
    .map((issues) => issues.flatMap(issuesOfClosestOption))
    .sort((one, other) => one.length - other.length);
  if (!closest) return [issue];
  return closest.map((inner) => ({ ...inner, path: [...issue.path, ...inner.path] }));
}
