import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import { signTestAccessToken, TEST_JWT_SECRET, TEST_JWT_ISSUER, TEST_JWT_AUDIENCE } from '@pbl6/testing';
import request from 'supertest';
import { PlatformUsageController } from './platform-usage.controller';
import { PrismaService } from '../prisma/prisma.service';
import type { INestApplication } from '@nestjs/common';
describe('Platform count boundary', () => {
  let app: INestApplication;
  const groupBy = jest.fn().mockResolvedValue([{ tenantId: '00000000-0000-4000-8000-000000000001', status: 'ACTIVE', _count: { id: 2 } }]);
  const tenantId = '00000000-0000-4000-8000-000000000001';
  beforeAll(async () => {
    const m = await Test.createTestingModule({ imports: [AuthModule.forRootAsync({ useFactory: () => ({ secret: TEST_JWT_SECRET, issuer: TEST_JWT_ISSUER, audience: TEST_JWT_AUDIENCE }) })],
      controllers: [PlatformUsageController], providers: [{ provide: PrismaService, useValue: { user: { groupBy } } }] }).compile();
    app = m.createNestApplication({ logger: false }); configureApp(app, { logger: { log() {}, error() {}, warn() {} } }); await app.init();
  });
  afterAll(() => app.close());
  it('authenticates and rejects tenant/customer and forged headers before counting', async () => {
    const path = `/platform/usage-counts?tenantIds=${tenantId}&asOf=2026-12-11T00:00:00Z`;
    await request(app.getHttpServer()).get(path).set('x-tenant-id', tenantId).expect(401);
    await request(app.getHttpServer()).get(path).set('Authorization', 'Bearer forged').expect(401);
    for (const role of ['TENANT_ADMIN', 'CUSTOMER_ADMIN', 'CUSTOMER_USER'] as const)
      await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${signTestAccessToken({ role, tenantId })}`).expect(403);
    expect(groupBy).not.toHaveBeenCalled();
  });
  it('bounds batches and returns only count/breakdown without account records', async () => {
    const token = signTestAccessToken({ role: 'PLATFORM_ADMIN' });
    await request(app.getHttpServer()).get('/platform/usage-counts?tenantIds=bad&asOf=2026-12-11').set('Authorization', `Bearer ${token}`).expect(400);
    const result = await request(app.getHttpServer()).get(`/platform/usage-counts?tenantIds=${tenantId}&asOf=2026-12-11T00:00:00Z`).set('Authorization', `Bearer ${token}`).expect(200);
    expect(result.body.items).toEqual([{ tenantId, active: 2, suspended: 0, validInvited: 0, total: 2 }]);
    expect(JSON.stringify(result.body)).not.toMatch(/email|fullName|password|tokenHash/);
    expect(groupBy.mock.calls[0][0].where.userType).toBe('TENANT_STAFF');
  });
});
