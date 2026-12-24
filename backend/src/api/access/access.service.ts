import { Injectable } from '@nestjs/common';
import type { SheetRole } from '@gridly/shared/contracts';
import { ApiException } from '#common/filters/api.exception.js';
import type { Prisma } from '#generated/prisma/client.js';
import { PrismaService } from '#infra/prisma/prisma.service.js';

const RANK: Record<SheetRole, number> = { VIEWER: 0, EDITOR: 1, OWNER: 2 };

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  async requireRole(
    sheetId: string,
    userId: string,
    lowest: SheetRole,
    client: Prisma.TransactionClient = this.prisma,
  ): Promise<SheetRole> {
    const member = await client.sheetMember.findUnique({
      where: { sheetId_userId: { sheetId, userId } },
      select: { role: true },
    });
    if (!member) throw new ApiException({ code: 'NOT_FOUND' });
    if (RANK[member.role] < RANK[lowest]) throw new ApiException({ code: 'FORBIDDEN' });
    return member.role;
  }
}
