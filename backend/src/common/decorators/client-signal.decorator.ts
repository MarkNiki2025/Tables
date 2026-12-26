import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import { ClientLeftError } from '#common/filters/client-left.error.js';

export const ClientSignal = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const response = context.switchToHttp().getResponse<Response>();
  const client = new AbortController();
  response.once('close', () => {
    if (!response.writableFinished) client.abort(new ClientLeftError());
  });
  return client.signal;
});
