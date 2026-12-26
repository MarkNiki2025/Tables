import {
  acceptedInvitationSchema,
  createdLinkSchema,
  invitationViewSchema,
  memberSchema,
  sentInvitationSchema,
  sharingSchema,
  type AcceptedInvitation,
  type AccessDays,
  type CreatedLink,
  type GivenRole,
  type InvitationView,
  type InviteRequest,
  type Member,
  type SentInvitation,
  type Sharing,
} from '@gridly/shared/contracts';
import { noContentSchema, publicRequest, request } from '@entities/http';

export function fetchSharing(sheetId: string): Promise<Sharing> {
  return request(`/sheets/${sheetId}/sharing`, sharingSchema);
}

export function invite(sheetId: string, invitation: InviteRequest): Promise<SentInvitation> {
  return request(`/sheets/${sheetId}/invitations`, sentInvitationSchema, {
    method: 'POST',
    body: invitation,
  });
}

export function cancelInvitation(sheetId: string, invitationId: string): Promise<void> {
  return request(`/sheets/${sheetId}/invitations/${invitationId}`, noContentSchema, {
    method: 'DELETE',
  });
}

export function changeRole(sheetId: string, userId: string, role: GivenRole): Promise<Member> {
  return request(`/sheets/${sheetId}/members/${userId}`, memberSchema, {
    method: 'PATCH',
    body: { role },
  });
}

export function removeMember(sheetId: string, userId: string): Promise<void> {
  return request(`/sheets/${sheetId}/members/${userId}`, noContentSchema, { method: 'DELETE' });
}

export function createLink(sheetId: string, days: AccessDays): Promise<CreatedLink> {
  return request(`/sheets/${sheetId}/link`, createdLinkSchema, { method: 'PUT', body: { days } });
}

export function revokeLink(sheetId: string): Promise<void> {
  return request(`/sheets/${sheetId}/link`, noContentSchema, { method: 'DELETE' });
}

export function viewInvitation(token: string): Promise<InvitationView> {
  return publicRequest('/invitations/view', invitationViewSchema, {
    method: 'POST',
    body: { token },
  });
}

export function acceptInvitation(token: string): Promise<AcceptedInvitation> {
  return request('/invitations/accept', acceptedInvitationSchema, {
    method: 'POST',
    body: { token },
  });
}
