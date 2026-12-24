import { readJwtEnv, type JwtEnv } from '@pbl6/auth';
import { EnvReader, type NodeEnv } from '@pbl6/service-kit';

export interface IdentityEnv extends JwtEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  IDENTITY_DATABASE_URL: string;
  ORGANIZATION_SERVICE_URL: string | undefined;
  JWT_ACCESS_TTL_SECONDS: number;
  REFRESH_TOKEN_TTL_DAYS: number;
  BCRYPT_COST: number;
  IDENTITY_EXPOSE_ACTIVATION_TOKEN: boolean;
  /** Unset = event consumers disabled (e2e tests, running without RabbitMQ). */
  RABBITMQ_URL: string | undefined;
  IDENTITY_ACTIVATION_ENCRYPTION_KEY: string | undefined;
  IDENTITY_ACTIVATION_URL_BASE: string | undefined;
  SMTP_HOST: string | undefined;
  SMTP_PORT: number;
  SMTP_FROM: string | undefined;
  SMTP_USER: string | undefined;
  SMTP_PASSWORD: string | undefined;
  SMTP_SECURE: boolean;
  SMTP_REQUIRE_TLS: boolean;
  IDENTITY_OTP_SECRET: string | undefined;
  IDENTITY_OTP_TTL_SECONDS: number;
}

export const PORT_VARIABLE = 'IDENTITY_SERVICE_PORT';
const DEFAULT_PORT = 3001;

/**
 * Validates environment variables at startup. Used by ConfigModule.forRoot,
 * so the service refuses to start with a missing or weak configuration.
 */
export function validateEnv(raw: Record<string, unknown>): IdentityEnv {
  const env = new EnvReader(raw);
  const nodeEnv = env.nodeEnv();
  const database = env.postgresUrl('IDENTITY_DATABASE_URL');
  const jwt = readJwtEnv(env);
  // Low bcrypt costs are only allowed in tests, where they keep the suite fast.
  const minBcryptCost = nodeEnv === 'test' ? 4 : 10;
  const exposeValue = raw.IDENTITY_EXPOSE_ACTIVATION_TOKEN ?? 'false';
  if (exposeValue !== 'true' && exposeValue !== 'false') {
    env.fail('IDENTITY_EXPOSE_ACTIVATION_TOKEN must be true or false');
  }
  const exposeActivationToken = exposeValue === 'true';
  if (nodeEnv === 'production' && exposeActivationToken) {
    env.fail(
      'IDENTITY_EXPOSE_ACTIVATION_TOKEN cannot be enabled in production',
    );
  }
  const mailKey = env.optionalString('IDENTITY_ACTIVATION_ENCRYPTION_KEY');
  const mailUrl = env.optionalUrl('IDENTITY_ACTIVATION_URL_BASE', [
    'http:',
    'https:',
  ]);
  const smtpHost = env.optionalString('SMTP_HOST');
  const smtpFrom = env.optionalString('SMTP_FROM');
  const otpSecret = env.optionalString('IDENTITY_OTP_SECRET');
  if (otpSecret && otpSecret.length < 32) env.fail('IDENTITY_OTP_SECRET must contain at least 32 characters');
  const smtpUser = env.optionalString('SMTP_USER');
  const smtpPassword = env.optionalString('SMTP_PASSWORD');
  if (Boolean(smtpUser) !== Boolean(smtpPassword)) env.fail('SMTP_USER and SMTP_PASSWORD must be configured together');
  for (const name of ['SMTP_SECURE', 'SMTP_REQUIRE_TLS']) {
    if (raw[name] !== undefined && raw[name] !== 'true' && raw[name] !== 'false') env.fail(`${name} must be true or false`);
  }
  if (mailKey && !/^[a-f0-9]{64}$/i.test(mailKey)) {
    env.fail('IDENTITY_ACTIVATION_ENCRYPTION_KEY must be 32 bytes in hex');
  }
  if (mailUrl && !mailUrl.endsWith('#token=')) {
    env.fail('IDENTITY_ACTIVATION_URL_BASE must end with #token=');
  }
  if (
    [mailKey, mailUrl, smtpHost, smtpFrom].some(Boolean) &&
    ![mailKey, mailUrl, smtpHost, smtpFrom].every(Boolean)
  ) {
    env.fail(
      'Activation mail requires key, URL base, SMTP_HOST and SMTP_FROM together',
    );
  }
  if (
    nodeEnv === 'production' &&
    ![mailKey, mailUrl, smtpHost, smtpFrom].every(Boolean)
  ) {
    env.fail('Production Identity requires activation mail configuration');
  }

  return env.done({
    NODE_ENV: nodeEnv,
    PORT: env.port(PORT_VARIABLE, DEFAULT_PORT),
    IDENTITY_DATABASE_URL: database,
    ORGANIZATION_SERVICE_URL: env.optionalUrl('ORGANIZATION_SERVICE_URL', ['http:', 'https:']),
    ...jwt,
    JWT_ACCESS_TTL_SECONDS: env.int('JWT_ACCESS_TTL_SECONDS', {
      default: 900,
      min: 60,
      max: 3600,
    }),
    REFRESH_TOKEN_TTL_DAYS: env.int('REFRESH_TOKEN_TTL_DAYS', {
      default: 7,
      min: 1,
      max: 90,
    }),
    BCRYPT_COST: env.int('BCRYPT_COST', {
      default: 12,
      min: minBcryptCost,
      max: 15,
    }),
    IDENTITY_EXPOSE_ACTIVATION_TOKEN: exposeActivationToken,
    RABBITMQ_URL: env.optionalUrl('RABBITMQ_URL', ['amqp:', 'amqps:']),
    IDENTITY_ACTIVATION_ENCRYPTION_KEY: mailKey,
    IDENTITY_ACTIVATION_URL_BASE: mailUrl,
    SMTP_HOST: smtpHost,
    SMTP_PORT: env.port('SMTP_PORT', 1025),
    SMTP_FROM: smtpFrom,
    SMTP_USER: smtpUser,
    SMTP_PASSWORD: smtpPassword,
    SMTP_SECURE: raw.SMTP_SECURE === 'true',
    SMTP_REQUIRE_TLS: raw.SMTP_REQUIRE_TLS === 'true',
    IDENTITY_OTP_SECRET: otpSecret,
    IDENTITY_OTP_TTL_SECONDS: env.int('IDENTITY_OTP_TTL_SECONDS', { default: 300, min: 60, max: 300 }),
  });
}
