import { Injectable } from '@nestjs/common';
import {
  givenRoleSchema,
  secretTokenSchema,
  type AccessDays,
  type GivenRole,
  type SheetRole,
} from '@gridly/shared/contracts';
import { AccessService } from '#internal/access/access.service.js';
import { MailService } from '#internal/mail/mail.service.js';
import type { MissedLogDto } from '#api/operations/dto/missed-log.dto.js';
import type { MissedOperationsQueryDto } from '#api/operations/dto/missed-operations-query.dto.js';
import { OperationsService } from '#api/operations/operations.service.js';
import { RealtimeService } from '#api/realtime/realtime.service.js';
import type { SheetContentDto } from '#api/sheets/dto/sheet-content.dto.js';
import { SheetsService } from '#api/sheets/sheets.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import { generateToken, hashToken } from '#common/secret-token.js';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';
import type { AcceptedInvitationDto } from './dto/accepted-invitation.dto.js';
import type { ChangeRoleRequestDto } from './dto/change-role-request.dto.js';
import type { CreateLinkRequestDto } from './dto/create-link-request.dto.js';
import type { CreatedLinkDto } from './dto/created-link.dto.js';
import type { InvitationViewDto } from './dto/invitation-view.dto.js';
import type { InviteRequestDto } from './dto/invite-request.dto.js';
import type { MemberDto } from './dto/member.dto.js';
import type { SentInvitationDto } from './dto/sent-invitation.dto.js';
import type { SharingDto } from './dto/sharing.dto.js';
import { InvitationLetter } from './utils/invitation-letter.js';

const DAY_MS = 24 * 60 * 60 * 1000;

const MEMBER_FIELDS = {
  userId: true,
  role: true,
  user: { select: { name: true, email: true } },
} as const;
const INVITATION_FIELDS = { id: true, email: true, role: true, expiresAt: true } as const;

@Injectable()
export class SharingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly realtime: RealtimeService,
    private readonly sheets: SheetsService,
    private readonly operations: OperationsService,
    private readonly mail: MailService,
    private readonly letter: InvitationLetter,
  ) {}

  async describe(sheetId: string): Promise<SharingDto> {
    const stillOpen = { sheetId, expiresAt: { gt: new Date() } };
    const [members, invitations, link] = await Promise.all([
      this.prisma.sheetMember.findMany({
        where: { sheetId },
        select: MEMBER_FIELDS,
        orderBy: [{ role: 'asc' }, { user: { name: 'asc' } }],
      }),
      this.prisma.invitation.findMany({
        where: stillOpen,
        select: INVITATION_FIELDS,
        orderBy: { createdAt: 'asc' },
      }),
      this.prisma.shareLink.findFirst({ where: stillOpen, select: { expiresAt: true } }),
    ]);
    return {
      members: members.map(toMember),
      invitations: invitations.map(toInvitation),
      link: link && { expiresAt: link.expiresAt.toISOString() },
    };
  }

  async invite(
    sheetId: string,
    ownerId: string,
    { email, role, days }: InviteRequestDto,
  ): Promise<SentInvitationDto> {
    const member = await this.prisma.sheetMember.findFirst({
      where: { sheetId, user: { email } },
      select: { userId: true },
    });
    if (member) throw new ApiException({ code: 'ALREADY_MEMBER' });

    const { token, ...secret } = createSecret(days);
    const invitation = await this.prisma.invitation.upsert({
      where: { sheetId_email: { sheetId, email } },
      create: { sheetId, email, role, ...secret },
      update: { role, ...secret },
      select: { ...INVITATION_FIELDS, sheet: { select: { name: true } } },
    });
    const owner = await this.prisma.user.findUniqueOrThrow({
      where: { id: ownerId },
      select: { name: true, locale: true },
    });
    const emailSent = await this.mail.send(
      this.letter.write({
        to: email,
        token,
        locale: owner.locale,
        ownerName: owner.name,
        sheetName: invitation.sheet.name,
      }),
    );
    return { invitation: toInvitation(invitation), emailSent };
  }

  async cancelInvitation(sheetId: string, id: string): Promise<void> {
    const { count } = await this.prisma.invitation.deleteMany({ where: { id, sheetId } });
    if (count === 0) throw new ApiException({ code: 'NOT_FOUND' });
  }

  async changeRole(
    sheetId: string,
    userId: string,
    { role }: ChangeRoleRequestDto,
  ): Promise<MemberDto> {
    const [member] = await this.prisma.sheetMember.updateManyAndReturn({
      where: { sheetId, userId, role: { not: 'OWNER' } },
      data: { role },
      select: MEMBER_FIELDS,
    });
    if (!member) return this.refuseMemberChange(sheetId, userId);
    this.realtime.changeRole(sheetId, userId, role);
    return toMember(member);
  }

  async removeMember(sheetId: string, userId: string): Promise<void> {
    const { count } = await this.prisma.sheetMember.deleteMany({
      where: { sheetId, userId, role: { not: 'OWNER' } },
    });
    if (count === 0) await this.refuseMemberChange(sheetId, userId);
    this.realtime.removeMember(sheetId, userId);
  }

  async createLink(sheetId: string, { days }: CreateLinkRequestDto): Promise<CreatedLinkDto> {
    const { token, ...secret } = createSecret(days);
    await this.prisma.shareLink.upsert({
      where: { sheetId },
      create: { sheetId, ...secret },
      update: secret,
    });
    this.realtime.removeGuests(sheetId);
    return { token, expiresAt: secret.expiresAt.toISOString() };
  }

  async revokeLink(sheetId: string): Promise<void> {
    await this.prisma.shareLink.deleteMany({ where: { sheetId } });
    this.realtime.removeGuests(sheetId);
  }

  async viewInvitation(token: string): Promise<InvitationViewDto> {
    const { email, role, sheet } = await findInvitation(this.prisma, token);
    return { sheetName: sheet.name, email, role: toGivenRole(role) };
  }

  async acceptInvitation(userId: string, token: string): Promise<AcceptedInvitationDto> {
    const { sheetId, raisedTo } = await this.prisma.$transaction(async (transaction) => {
      const { id, email, role, sheetId } = await findInvitation(transaction, token);
      const user = await transaction.user.findUniqueOrThrow({
        where: { id: userId },
        select: { email: true },
      });
      if (user.email !== email) throw new ApiException({ code: 'INVITATION_OTHER_EMAIL' });

      const { count } = await transaction.invitation.deleteMany({
        where: { id, tokenHash: hashToken(token) },
      });
      if (count === 0) throw new ApiException({ code: 'INVITATION_INVALID' });
      const wasRaised = await giveRole(transaction, sheetId, userId, role);
      return { sheetId, raisedTo: wasRaised ? role : undefined };
    });
    if (raisedTo) this.realtime.changeRole(sheetId, userId, raisedTo);
    return { sheetId };
  }

  async openShared(shareToken: string | undefined): Promise<SheetContentDto> {
    return this.sheets.open(await this.findSharedSheet(shareToken), 'VIEWER');
  }

  async listMissedShared(
    shareToken: string | undefined,
    query: MissedOperationsQueryDto,
  ): Promise<MissedLogDto> {
    return this.operations.listMissed(await this.findSharedSheet(shareToken), query);
  }

  private async findSharedSheet(shareToken: string | undefined): Promise<string> {
    const token = secretTokenSchema.safeParse(shareToken);
    if (!token.success) throw new ApiException({ code: 'LINK_INVALID' });
    return (await this.access.requireLink(token.data)).sheetId;
  }

  private async refuseMemberChange(sheetId: string, userId: string): Promise<never> {
    const member = await this.prisma.sheetMember.findUnique({
      where: { sheetId_userId: { sheetId, userId } },
      select: { role: true },
    });
    throw new ApiException({ code: member ? 'FORBIDDEN' : 'NOT_FOUND' });
  }
}

function createSecret(days: AccessDays) {
  const token = generateToken();
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + days * DAY_MS);
  return { token, tokenHash: hashToken(token), createdAt, expiresAt };
}

async function findInvitation(client: Prisma.TransactionClient, token: string) {
  const invitation = await client.invitation.findUnique({
    where: { tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
    select: { ...INVITATION_FIELDS, sheetId: true, sheet: { select: { name: true } } },
  });
  if (!invitation) throw new ApiException({ code: 'INVITATION_INVALID' });
  return invitation;
}

async function giveRole(
  client: Prisma.TransactionClient,
  sheetId: string,
  userId: string,
  role: SheetRole,
): Promise<boolean> {
  const added = await client.sheetMember.createMany({
    data: { sheetId, userId, role },
    skipDuplicates: true,
  });
  if (added.count > 0 || role !== 'EDITOR') return false;
  const raised = await client.sheetMember.updateMany({
    where: { sheetId, userId, role: 'VIEWER' },
    data: { role },
  });
  return raised.count > 0;
}

function toGivenRole(role: SheetRole): GivenRole {
  return givenRoleSchema.parse(role);
}

function toMember({
  userId,
  role,
  user,
}: Prisma.SheetMemberGetPayload<{ select: typeof MEMBER_FIELDS }>): MemberDto {
  return { userId, name: user.name, email: user.email, role };
}

function toInvitation({
  id,
  email,
  role,
  expiresAt,
}: Prisma.InvitationGetPayload<{
  select: typeof INVITATION_FIELDS;
}>): SentInvitationDto['invitation'] {
  return { id, email, role: toGivenRole(role), expiresAt: expiresAt.toISOString() };
}
