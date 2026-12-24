import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ApiException } from '../filters/api.exception.js';
import type { AuthenticatedRequest } from '../guards/access-token.guard.js';

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { userId } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (userId === undefined) throw new ApiException({ code: 'UNAUTHENTICATED' });
  return userId;
});
