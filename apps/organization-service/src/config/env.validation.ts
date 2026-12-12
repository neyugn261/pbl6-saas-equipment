import { readJwtEnv, type JwtEnv } from '@pbl6/auth';
import { EnvReader, type NodeEnv } from '@pbl6/service-kit';

export interface AppEnv extends JwtEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  ORGANIZATION_DATABASE_URL: string;
  /** Identity Service, for validating user ids (`/internal/users/{id}`). */
  IDENTITY_SERVICE_URL: string;
  ASSET_SERVICE_URL: string | undefined;
  /** Unset: the outbox is filled but not published (tests, offline work). */
  RABBITMQ_URL: string | undefined;
}

export const PORT_VARIABLE = 'ORGANIZATION_SERVICE_PORT';
const DEFAULT_PORT = 3006;

/**
 * Validates environment variables at startup. Used by ConfigModule.forRoot,
 * so the service refuses to start with an invalid configuration.
 */
export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const env = new EnvReader(raw);
  return env.done({
    NODE_ENV: env.nodeEnv(),
    PORT: env.port(PORT_VARIABLE, DEFAULT_PORT),
    ORGANIZATION_DATABASE_URL: env.postgresUrl('ORGANIZATION_DATABASE_URL'),
    IDENTITY_SERVICE_URL: env.url('IDENTITY_SERVICE_URL', ['http:', 'https:']),
    ASSET_SERVICE_URL: env.optionalUrl('ASSET_SERVICE_URL', ['http:', 'https:']),
    RABBITMQ_URL: env.optionalUrl('RABBITMQ_URL', ['amqp:', 'amqps:']),
    ...readJwtEnv(env),
  });
}
