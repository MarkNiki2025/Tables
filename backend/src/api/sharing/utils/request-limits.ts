import { applyDecorators, UseGuards, type ExecutionContext } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '#common/guards/access-token.guard.js';

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

interface Limit {
  limit: number;
  ttl: number;
  getTracker?: (request: unknown, context: ExecutionContext) => string;
}

export const LimitInvites = () =>
  limitTogether('invites', {
    limit: 20,
    ttl: HOUR_MS,
    getTracker: (_request, context) =>
      context.switchToHttp().getRequest<AuthenticatedRequest>().userId ?? '',
  });

export const LimitInvitationRequests = () =>
  limitTogether('invitations', { limit: 30, ttl: MINUTE_MS });

export const LimitGuestRequests = () => limitTogether('shared', { limit: 120, ttl: MINUTE_MS });

function limitTogether(group: string, limit: Limit) {
  return applyDecorators(
    Throttle({ default: { ...limit, generateKey: (_context, tracker) => `${group}:${tracker}` } }),
    UseGuards(ThrottlerGuard),
  );
}
