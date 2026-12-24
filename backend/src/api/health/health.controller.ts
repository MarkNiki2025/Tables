import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator.js';
import { HealthService } from './health.service.js';
import type { HealthResponseDto } from './dto/health-response.dto.js';

@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Public()
  @Get()
  async getHealth(@Res({ passthrough: true }) response: Response): Promise<HealthResponseDto> {
    const health = await this.health.check();
    if (health.database === 'down') response.status(HttpStatus.SERVICE_UNAVAILABLE);
    return health;
  }
}
