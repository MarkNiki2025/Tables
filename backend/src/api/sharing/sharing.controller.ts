import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { SHARE_TOKEN_HEADER } from '@gridly/shared/contracts';
import { z } from 'zod';
import { RequireRole } from '#internal/access/utils/require-role.js';
import type { MissedLogDto } from '#api/operations/dto/missed-log.dto.js';
import {
  missedOperationsQueryDtoSchema,
  type MissedOperationsQueryDto,
} from '#api/operations/dto/missed-operations-query.dto.js';
import type { SheetContentDto } from '#api/sheets/dto/sheet-content.dto.js';
import { CurrentUser } from '#common/decorators/current-user.decorator.js';
import { Public } from '#common/decorators/public.decorator.js';
import { ZodValidationPipe } from '#common/pipes/zod-validation.pipe.js';
import type { AcceptedInvitationDto } from './dto/accepted-invitation.dto.js';
import {
  changeRoleRequestDtoSchema,
  type ChangeRoleRequestDto,
} from './dto/change-role-request.dto.js';
import {
  createLinkRequestDtoSchema,
  type CreateLinkRequestDto,
} from './dto/create-link-request.dto.js';
import type { CreatedLinkDto } from './dto/created-link.dto.js';
import {
  invitationTokenRequestDtoSchema,
  type InvitationTokenRequestDto,
} from './dto/invitation-token-request.dto.js';
import type { InvitationViewDto } from './dto/invitation-view.dto.js';
import { inviteRequestDtoSchema, type InviteRequestDto } from './dto/invite-request.dto.js';
import type { MemberDto } from './dto/member.dto.js';
import type { SentInvitationDto } from './dto/sent-invitation.dto.js';
import type { SharingDto } from './dto/sharing.dto.js';
import { SharingService } from './sharing.service.js';
import {
  LimitGuestRequests,
  LimitInvitationRequests,
  LimitInvites,
} from './utils/request-limits.js';

const idPipe = new ZodValidationPipe(z.uuid());
const invitationTokenPipe = new ZodValidationPipe(invitationTokenRequestDtoSchema);

@Controller()
export class SharingController {
  constructor(private readonly sharing: SharingService) {}

  @Get('sheets/:id/sharing')
  @RequireRole('OWNER')
  describe(@Param('id') sheetId: string): Promise<SharingDto> {
    return this.sharing.describe(sheetId);
  }

  @Post('sheets/:id/invitations')
  @LimitInvites()
  @RequireRole('OWNER')
  invite(
    @Param('id') sheetId: string,
    @CurrentUser() userId: string,
    @Body(new ZodValidationPipe(inviteRequestDtoSchema)) body: InviteRequestDto,
  ): Promise<SentInvitationDto> {
    return this.sharing.invite(sheetId, userId, body);
  }

  @Delete('sheets/:id/invitations/:invitationId')
  @RequireRole('OWNER')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelInvitation(
    @Param('id') sheetId: string,
    @Param('invitationId', idPipe) invitationId: string,
  ): Promise<void> {
    return this.sharing.cancelInvitation(sheetId, invitationId);
  }

  @Patch('sheets/:id/members/:userId')
  @RequireRole('OWNER')
  changeRole(
    @Param('id') sheetId: string,
    @Param('userId', idPipe) userId: string,
    @Body(new ZodValidationPipe(changeRoleRequestDtoSchema)) body: ChangeRoleRequestDto,
  ): Promise<MemberDto> {
    return this.sharing.changeRole(sheetId, userId, body);
  }

  @Delete('sheets/:id/members/:userId')
  @RequireRole('OWNER')
  @HttpCode(HttpStatus.NO_CONTENT)
  removeMember(
    @Param('id') sheetId: string,
    @Param('userId', idPipe) userId: string,
  ): Promise<void> {
    return this.sharing.removeMember(sheetId, userId);
  }

  @Put('sheets/:id/link')
  @RequireRole('OWNER')
  createLink(
    @Param('id') sheetId: string,
    @Body(new ZodValidationPipe(createLinkRequestDtoSchema)) body: CreateLinkRequestDto,
  ): Promise<CreatedLinkDto> {
    return this.sharing.createLink(sheetId, body);
  }

  @Delete('sheets/:id/link')
  @RequireRole('OWNER')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeLink(@Param('id') sheetId: string): Promise<void> {
    return this.sharing.revokeLink(sheetId);
  }

  @Public()
  @Post('invitations/view')
  @LimitInvitationRequests()
  @HttpCode(HttpStatus.OK)
  viewInvitation(
    @Body(invitationTokenPipe) { token }: InvitationTokenRequestDto,
  ): Promise<InvitationViewDto> {
    return this.sharing.viewInvitation(token);
  }

  @Post('invitations/accept')
  @LimitInvitationRequests()
  @HttpCode(HttpStatus.OK)
  acceptInvitation(
    @CurrentUser() userId: string,
    @Body(invitationTokenPipe) { token }: InvitationTokenRequestDto,
  ): Promise<AcceptedInvitationDto> {
    return this.sharing.acceptInvitation(userId, token);
  }

  @Public()
  @Get('shared')
  @LimitGuestRequests()
  openShared(
    @Headers(SHARE_TOKEN_HEADER) shareToken: string | undefined,
  ): Promise<SheetContentDto> {
    return this.sharing.openShared(shareToken);
  }

  @Public()
  @Get('shared/operations')
  @LimitGuestRequests()
  listMissedShared(
    @Headers(SHARE_TOKEN_HEADER) shareToken: string | undefined,
    @Query(new ZodValidationPipe(missedOperationsQueryDtoSchema)) query: MissedOperationsQueryDto,
  ): Promise<MissedLogDto> {
    return this.sharing.listMissedShared(shareToken, query);
  }
}
