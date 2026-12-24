import { Injectable, Logger } from '@nestjs/common';
import type { HealthResponse } from '@gridly/shared/contracts';
import { PrismaService } from '../../infra/prisma/prisma.service.js';

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(private readonly prisma: PrismaService) {}

  async check(): Promise<HealthResponse> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { server: 'up', database: 'up' };
    } catch (error) {
      this.logger.warn(`Database is unreachable: ${String(error)}`);
      return { server: 'up', database: 'down' };
    }
  }
}
