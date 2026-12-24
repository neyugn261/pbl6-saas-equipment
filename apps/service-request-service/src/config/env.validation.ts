import { readJwtEnv, type JwtEnv } from '@pbl6/auth';
import { EnvReader, type NodeEnv } from '@pbl6/service-kit';

export interface AppEnv extends JwtEnv {
  NODE_ENV: NodeEnv;
  PORT: number;
  SERVICE_REQUEST_DATABASE_URL: string;
  ASSET_SERVICE_URL: string;
  WORKORDER_SERVICE_URL: string;
  ORGANIZATION_SERVICE_URL: string;
  INVENTORY_SERVICE_URL: string;
  RABBITMQ_URL?: string;
  MINIO_ENDPOINT?: string;
  MINIO_PORT?: number;
  MINIO_USE_SSL?: string;
  MINIO_ACCESS_KEY?: string;
  MINIO_SECRET_KEY?: string;
  MINIO_REGION?: string;
  ISSUE_PHOTO_BUCKET?: string;
}

export const PORT_VARIABLE = 'SERVICE_REQUEST_SERVICE_PORT';
const DEFAULT_PORT = 3007;

/**
 * Validates environment variables at startup. Used by ConfigModule.forRoot,
 * so the service refuses to start with an invalid configuration.
 */
export function validateEnv(raw: Record<string, unknown>): AppEnv {
  const env = new EnvReader(raw);
  const nodeEnv = env.nodeEnv();
  const rabbitMqUrl = env.optionalUrl('RABBITMQ_URL', ['amqp:', 'amqps:']);
  if (nodeEnv === 'production' && !rabbitMqUrl) {
    env.fail('RABBITMQ_URL is required in production');
  }
  return env.done({
    ...(raw.MINIO_ENDPOINT && raw.MINIO_ACCESS_KEY && raw.MINIO_SECRET_KEY
      ? {
          MINIO_ENDPOINT: env.string('MINIO_ENDPOINT'),
          MINIO_PORT: env.port('MINIO_PORT', 9000),
          MINIO_USE_SSL: env.oneOf('MINIO_USE_SSL', ['true', 'false'], 'false'),
          MINIO_ACCESS_KEY: env.string('MINIO_ACCESS_KEY'),
          MINIO_SECRET_KEY: env.string('MINIO_SECRET_KEY'),
          ...(raw.MINIO_REGION ? { MINIO_REGION: env.string('MINIO_REGION') } : {}),
          ...(raw.ISSUE_PHOTO_BUCKET
            ? { ISSUE_PHOTO_BUCKET: env.string('ISSUE_PHOTO_BUCKET') }
            : {}),
        }
      : {}),
    NODE_ENV: nodeEnv,
    ORGANIZATION_SERVICE_URL: env.url('ORGANIZATION_SERVICE_URL', [
      'http:',
      'https:',
    ]),
    PORT: env.port(PORT_VARIABLE, DEFAULT_PORT),
    SERVICE_REQUEST_DATABASE_URL: env.postgresUrl(
      'SERVICE_REQUEST_DATABASE_URL',
    ),
    ASSET_SERVICE_URL: env.url('ASSET_SERVICE_URL', ['http:', 'https:']),
    WORKORDER_SERVICE_URL: env.url('WORKORDER_SERVICE_URL', [
      'http:',
      'https:',
    ]),
    INVENTORY_SERVICE_URL: env.url('INVENTORY_SERVICE_URL', [
      'http:',
      'https:',
    ]),
    ...(rabbitMqUrl ? { RABBITMQ_URL: rabbitMqUrl } : {}),
    ...readJwtEnv(env),
  });
}
