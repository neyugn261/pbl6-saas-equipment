import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import { signTestAccessToken, TEST_JWT_SECRET, TEST_JWT_ISSUER, TEST_JWT_AUDIENCE } from '@pbl6/testing';
import request from 'supertest';
import { StaffCompanyController } from './tenants.controller';
import { TenantsService } from './tenants.service';

describe('Staff company header', () => {
  let app: INestApplication;
  const tenantId = '00000000-0000-4000-8000-000000000001';
  const tenants = { get: jest.fn().mockResolvedValue({ name: 'Minh Phát', taxCode: 'private' }) };

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRootAsync({ useFactory: () => ({ secret: TEST_JWT_SECRET, issuer: TEST_JWT_ISSUER, audience: TEST_JWT_AUDIENCE }) })],
      controllers: [StaffCompanyController],
      providers: [{ provide: TenantsService, useValue: tenants }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app, { logger: { log() {}, error() {}, warn() {} } });
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { jest.clearAllMocks(); });

  it('uses the staff tenant and returns only its name', async () => {
    const token = signTestAccessToken({ role: 'INVENTORY_STAFF', tenantId });
    await request(app.getHttpServer()).get('/staff/me/company?tenantId=other')
      .set('Authorization', `Bearer ${token}`).expect(200, { name: 'Minh Phát' });
    expect(tenants.get).toHaveBeenCalledWith(tenantId);
  });

  it('rejects anonymous, platform and portal requests', async () => {
    const path = '/staff/me/company';
    await request(app.getHttpServer()).get(path).expect(401);
    for (const token of [
      signTestAccessToken({ role: 'PLATFORM_ADMIN' }),
      signTestAccessToken({ role: 'CUSTOMER_USER', tenantId, customerId: '00000000-0000-4000-8000-000000000101' }),
    ]) {
      await request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`).expect(403);
    }
    expect(tenants.get).not.toHaveBeenCalled();
  });
});
