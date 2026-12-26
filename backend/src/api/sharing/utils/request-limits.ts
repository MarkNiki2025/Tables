import { byUser, limitTogether, MINUTE_MS } from '#common/decorators/request-limit.decorator.js';

const HOUR_MS = 60 * MINUTE_MS;

export const LimitInvites = () =>
  limitTogether('invites', { limit: 20, ttl: HOUR_MS, getTracker: byUser });

export const LimitInvitationRequests = () =>
  limitTogether('invitations', { limit: 30, ttl: MINUTE_MS });

export const LimitGuestRequests = () => limitTogether('shared', { limit: 120, ttl: MINUTE_MS });
