import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { configureApp } from '@pbl6/service-kit';
import request from 'supertest';
import { App } from 'supertest/types';
import { signTestAccessToken } from '@pbl6/testing';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';

/**
 * Boots the real AppModule with a fake database client, so the HTTP pipeline
 * (health, auth guard, error format) is checked without PostgreSQL.
 * Business e2e suites against organization_test_db come with the first endpoints.
 */
describe('organization-service bootstrap (e2e)', () => {
  let app: INestApplication<App>;
  const database = { up: true };
  const fakePrisma = {
    tenant: {
      findFirst: async ({ where }: { where: { id: string } }) => ({
        id: where.id, code: 'AP', name: 'An Phúc', status: 'ACTIVE', taxCode: '123456',
        address: 'Đà Nẵng', phone: null, email: null, contactName: null, legalName: null,
        plan: 'BASIC', createdAt: new Date(), updatedAt: new Date(),
      }),
    },
    $connect: async () => undefined,
    $disconnect: async () => undefined,
    $queryRawUnsafe: async () => {
      if (!database.up) throw new Error('connection refused');
      return [{ '?column?': 1 }];
    },
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app, { logger: new Logger('e2e') });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('limits company details to the administrator of the current tenant', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000001';
    const company = (role: 'TENANT_ADMIN' | 'SERVICE_MANAGER', path = '/staff/me/company/profile') =>
      request(app.getHttpServer()).get(path)
        .set('authorization', 'Bearer ' + signTestAccessToken({ role, tenantId }));
    await company('SERVICE_MANAGER', '/staff/me/company').expect(200, { name: 'An Phúc' });
    await company('SERVICE_MANAGER').expect(403);
    const response = await company('TENANT_ADMIN',
      '/staff/me/company/profile?tenantId=00000000-0000-4000-8000-000000000002').expect(200);
    expect(response.body).toMatchObject({ id: tenantId, code: 'AP', taxCode: '123456', address: 'Đà Nẵng' });
    expect(response.body).not.toHaveProperty('plan');
    expect(response.body).not.toHaveProperty('createdAt');
  });

  it('reports the database in /health without a token', async () => {
    database.up = true;
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok', database: 'up' });
    database.up = false;
    const res = await request(app.getHttpServer()).get('/health').expect(503);
    expect(res.body).toMatchObject({ code: 'SERVICE_UNAVAILABLE', database: 'down' });
  });

  it('returns errors in the shared format with a correlation id', async () => {
    const res = await request(app.getHttpServer()).get('/does-not-exist').expect(404);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(res.headers['x-correlation-id']).toBeDefined();
  });
});
