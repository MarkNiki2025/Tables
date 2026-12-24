import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import type { HealthResponse } from '@gridly/shared/contracts';
import { HealthService } from './health.service.js';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  async getHealth(): Promise<HealthResponse> {
    const health = await this.health.check();
    // Nest sends an object passed to an exception as the response body unchanged.
    if (health.database === 'down') throw new ServiceUnavailableException(health);
    return health;
  }
}
