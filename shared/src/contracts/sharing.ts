import { z } from 'zod';
import { emailInputSchema } from './auth.js';
import { sheetRoleSchema } from './sheet.js';

export const ACCESS_DAYS = [1, 7, 30] as const;
export const DEFAULT_ACCESS_DAYS = 7;
export const SHARE_TOKEN_HEADER = 'x-share-token';

export const accessDaysSchema = z.literal(ACCESS_DAYS);

export const givenRoleSchema = sheetRoleSchema.exclude(['OWNER']);

export const secretTokenSchema = z.string().regex(/^[\w-]{43}$/);

export const inviteRequestSchema = z.strictObject({
  email: emailInputSchema,
  role: givenRoleSchema,
  days: accessDaysSchema,
});

export const changeRoleRequestSchema = z.strictObject({ role: givenRoleSchema });

export const createLinkRequestSchema = z.strictObject({ days: accessDaysSchema });

export const invitationTokenRequestSchema = z.strictObject({ token: secretTokenSchema });

export const memberSchema = z.strictObject({
  userId: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: sheetRoleSchema,
});

export const invitationSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  role: givenRoleSchema,
  expiresAt: z.iso.datetime(),
});

export const sentInvitationSchema = z.strictObject({
  invitation: invitationSchema,
  emailSent: z.boolean(),
});

export const shareLinkSchema = z.strictObject({ expiresAt: z.iso.datetime() });

export const createdLinkSchema = shareLinkSchema.extend({ token: secretTokenSchema });

export const sharingSchema = z.strictObject({
  members: z.array(memberSchema),
  invitations: z.array(invitationSchema),
  link: shareLinkSchema.nullable(),
});

export const invitationViewSchema = z.strictObject({
  sheetName: z.string(),
  email: z.email(),
  role: givenRoleSchema,
});

export const acceptedInvitationSchema = z.strictObject({ sheetId: z.uuid() });

export type AccessDays = z.infer<typeof accessDaysSchema>;
export type GivenRole = z.infer<typeof givenRoleSchema>;
export type InviteRequest = z.infer<typeof inviteRequestSchema>;
export type ChangeRoleRequest = z.infer<typeof changeRoleRequestSchema>;
export type CreateLinkRequest = z.infer<typeof createLinkRequestSchema>;
export type InvitationTokenRequest = z.infer<typeof invitationTokenRequestSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type SentInvitation = z.infer<typeof sentInvitationSchema>;
export type ShareLink = z.infer<typeof shareLinkSchema>;
export type CreatedLink = z.infer<typeof createdLinkSchema>;
export type Sharing = z.infer<typeof sharingSchema>;
export type InvitationView = z.infer<typeof invitationViewSchema>;
export type AcceptedInvitation = z.infer<typeof acceptedInvitationSchema>;
