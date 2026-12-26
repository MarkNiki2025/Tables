import type { AccessDays, GivenRole, InviteRequest } from '@gridly/shared/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acceptInvitation,
  cancelInvitation,
  changeRole,
  createLink,
  fetchSharing,
  invite,
  removeMember,
  revokeLink,
  viewInvitation,
} from '@entities/member/api';

const sharingKey = (sheetId: string) => ['sharing', sheetId];

export function useSharing(sheetId: string) {
  return useQuery({
    queryKey: sharingKey(sheetId),
    queryFn: () => fetchSharing(sheetId),
    staleTime: 0,
  });
}

function useSharingChange<Input, Result>(
  sheetId: string,
  change: (input: Input) => Promise<Result>,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: change,
    onSettled: () => queryClient.invalidateQueries({ queryKey: sharingKey(sheetId) }),
  });
}

export function useInvite(sheetId: string) {
  return useSharingChange(sheetId, (invitation: InviteRequest) => invite(sheetId, invitation));
}

export function useCancelInvitation(sheetId: string) {
  return useSharingChange(sheetId, (invitationId: string) =>
    cancelInvitation(sheetId, invitationId),
  );
}

export function useChangeRole(sheetId: string) {
  return useSharingChange(sheetId, ({ userId, role }: { userId: string; role: GivenRole }) =>
    changeRole(sheetId, userId, role),
  );
}

export function useRemoveMember(sheetId: string) {
  return useSharingChange(sheetId, (userId: string) => removeMember(sheetId, userId));
}

export function useCreateLink(sheetId: string) {
  return useSharingChange(sheetId, (days: AccessDays) => createLink(sheetId, days));
}

export function useRevokeLink(sheetId: string) {
  return useSharingChange(sheetId, () => revokeLink(sheetId));
}

export function useInvitation(token: string) {
  return useQuery({
    queryKey: ['invitation', token],
    queryFn: () => viewInvitation(token),
    enabled: token !== '',
    retry: false,
  });
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: acceptInvitation,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['sheets'] }),
  });
}
