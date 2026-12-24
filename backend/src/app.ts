import 'reflect-metadata';
import type { INestApplication, NestApplicationOptions } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import type { Env } from './infra/config/env.js';

export async function createApp(
  env: Env,
  options: NestApplicationOptions = {},
): Promise<INestApplication> {
  const app = await NestFactory.create(AppModule.forRoot(env), options);
  app.setGlobalPrefix('api');
  app.enableShutdownHooks();
  return app;
}
