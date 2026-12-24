import 'reflect-metadata';
import { Module, type INestApplication, type NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Env } from './infra/config/env.js';
import { PrismaModule } from './infra/prisma/prisma.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({})
class AppModule {}

/** Shared by `main.ts` and the tests, so both run the same application. */
export async function createApp(
  env: Env,
  options: NestApplicationOptions = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(
    { module: AppModule, imports: [PrismaModule.forRoot(env.DATABASE_URL), HealthModule] },
    options,
  );
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}
