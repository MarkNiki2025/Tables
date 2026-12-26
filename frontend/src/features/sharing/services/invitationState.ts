import { secretTokenSchema } from '@gridly/shared/contracts';
import { z } from 'zod';

const invitationStateSchema = z.object({
  invitation: z.object({ token: secretTokenSchema, email: z.string().optional() }),
});

export type InvitationState = z.infer<typeof invitationStateSchema>;

export function invitationIn(state: unknown): InvitationState['invitation'] | null {
  return invitationStateSchema.safeParse(state).data?.invitation ?? null;
}
