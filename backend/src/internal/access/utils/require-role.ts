import {
  applyDecorators,
  createParamDecorator,
  Injectable,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SheetRole } from '@gridly/shared/contracts';
import { z } from 'zod';
import { AccessService } from '#internal/access/access.service.js';
import { ApiException } from '#common/filters/api.exception.js';
import type { AuthenticatedRequest } from '#common/guards/access-token.guard.js';

const LOWEST_ROLE = 'lowestSheetRole';

const sheetParamsSchema = z.object({ id: z.uuid() });

interface SheetRequest extends AuthenticatedRequest {
  sheetRole?: SheetRole;
}

@Injectable()
class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const lowest = this.reflector.get<SheetRole>(LOWEST_ROLE, context.getHandler());
    const request = context.switchToHttp().getRequest<SheetRequest>();
    if (request.userId === undefined) throw new ApiException({ code: 'UNAUTHENTICATED' });

    const params = sheetParamsSchema.safeParse(request.params);
    if (!params.success) throw new ApiException({ code: 'NOT_FOUND' });
    request.sheetRole = await this.access.requireRole(params.data.id, request.userId, lowest);
    return true;
  }
}

export const RequireRole = (lowest: SheetRole) =>
  applyDecorators(SetMetadata(LOWEST_ROLE, lowest), UseGuards(AccessGuard));

export const CurrentSheetRole = createParamDecorator(
  (_data: unknown, context: ExecutionContext) => {
    const { sheetRole } = context.switchToHttp().getRequest<SheetRequest>();
    if (sheetRole === undefined) throw new Error('CurrentSheetRole needs RequireRole');
    return sheetRole;
  },
);
