import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp, createLogger } from '@pbl6/service-kit';
import { AppModule } from './app.module';
import { AppEnv } from './config/env.validation';

async function bootstrap() {
  const logger = createLogger('organization-service');
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });
  // Bounded JSON envelope for the optional 2 MiB PDF in atomic onboarding approval.
  app.useBodyParser('json', { limit: '3mb' });
  configureApp(app, { logger });
  const config = app.get<ConfigService<AppEnv, true>>(ConfigService);
  await app.listen(config.get('PORT', { infer: true }));
}
void bootstrap();
