import {
  Catch,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiException } from './api.exception.js';
import { ClientLeftError } from './client-left.error.js';

const httpErrorSchema = z.object({ status: z.int() });

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (exception instanceof ClientLeftError) return;
    const failure = reportFailure(exception, this.logger);
    host.switchToHttp().getResponse<Response>().status(failure.getStatus()).json(failure.error);
  }
}

export function reportFailure(exception: unknown, logger: Logger): ApiException {
  const failure = toApiException(exception);
  if (failure.error.code === 'INTERNAL_ERROR') {
    logger.error(exception instanceof Error ? exception.stack : 'Unknown error');
  }
  return failure;
}

function toApiException(exception: unknown): ApiException {
  if (exception instanceof ApiException) return exception;
  const status = httpErrorSchema.safeParse(exception).data?.status;
  if (status === undefined || status < 400 || status >= 500) {
    return new ApiException({ code: 'INTERNAL_ERROR' });
  }
  switch (status as HttpStatus) {
    case HttpStatus.UNAUTHORIZED:
      return new ApiException({ code: 'UNAUTHENTICATED' });
    case HttpStatus.NOT_FOUND:
      return new ApiException({ code: 'NOT_FOUND' });
    case HttpStatus.TOO_MANY_REQUESTS:
      return new ApiException({ code: 'RATE_LIMITED' });
    default:
      return new ApiException({ code: 'VALIDATION_FAILED', params: { fields: [] } });
  }
}
