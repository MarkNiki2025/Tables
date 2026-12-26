import { applyDecorators, UseGuards, type ExecutionContext } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '#common/guards/access-token.guard.js';

export const MINUTE_MS = 60 * 1000;

interface Limit {
  limit: number;
  ttl: number;
  getTracker?: (request: unknown, context: ExecutionContext) => string;
}

export function limitTogether(group: string, limit: Limit) {
  return applyDecorators(
    Throttle({ default: { ...limit, generateKey: (_context, tracker) => `${group}:${tracker}` } }),
    UseGuards(ThrottlerGuard),
  );
}

export function byUser(_request: unknown, context: ExecutionContext): string {
  return context.switchToHttp().getRequest<AuthenticatedRequest>().userId ?? '';
}
