import type { NestExpressApplication } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import rateLimit from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
import type { AppEnv } from './config/env.validation.js';

/** Apply the same HTTP policy in production and in gateway e2e tests. */
export function configureGateway(
  app: INestApplication,
  config: ConfigService<AppEnv, true>,
): void {
  // Bounded 6 MB JSON transport for the documented 5 MB workbook payload.
  (app as NestExpressApplication).useBodyParser('json', { limit: '6mb' });
  const origins = config
    .get('CORS_ORIGINS', { infer: true })
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-correlation-id', 'Idempotency-Key','x-qr-browser'],
  });

  const loginLimiter = rateLimit({
    windowMs: config.get('LOGIN_RATE_LIMIT_WINDOW_MS', { infer: true }),
    limit: config.get('LOGIN_RATE_LIMIT', { infer: true }),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests, please try again later',
    },
  });

  // The documented alias and the service-specific route share one IP budget.
  app.use(['/api/auth/change-initial-password','/api/identity/auth/change-initial-password'], loginLimiter);
  app.use('/api/auth/login', loginLimiter);
  app.use('/api/identity/auth/login', loginLimiter);
  // Single-instance demo ingress protection; do not trust caller x-forwarded-for.
  const onboardingLimiter = rateLimit({ windowMs: 10 * 60 * 1000, limit: 5,
    standardHeaders: true, legacyHeaders: false, skip: req => req.method !== 'POST',
    message: { code: 'RATE_LIMIT_EXCEEDED', message: 'Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau.' },
  });
  app.use('/api/organization/public/subscription-requests', onboardingLimiter, (req: Request, res: Response, next: NextFunction) => {
    if (req.body && Buffer.byteLength(JSON.stringify(req.body)) > 32768) {
      res.status(413).json({code:'PAYLOAD_TOO_LARGE',message:'Nội dung đăng ký vượt giới hạn.'}); return;
    }
    next();
  });
}
