import { INestApplication, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import { signTestAccessToken, TEST_JWT_SECRET, TEST_JWT_ISSUER, TEST_JWT_AUDIENCE } from '@pbl6/testing';
import request from 'supertest';
import { CustomersService } from '../customers/customers.service';
import { CustomersRepository } from '../customers/customers.repository';
import { TenantCustomersController } from './tenant-customers.controller';
import { TenantsService } from './tenants.service';

describe('Platform tenant customer directory HTTP authorization', () => {
  let app: INestApplication;
  const tenantId = '00000000-0000-4000-8000-000000000001';
  const customerId = '00000000-0000-4000-8000-000000000101';
  const customers = { list: jest.fn().mockResolvedValue([[], 0]), find: jest.fn().mockResolvedValue(null) };
  const tenants = { get: jest.fn().mockImplementation(async (id: string) => {
    if (id !== tenantId) throw new NotFoundException();
    return { id };
  }) };
  const platformToken = signTestAccessToken({ role: 'PLATFORM_ADMIN' });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRootAsync({ useFactory: () => ({ secret: TEST_JWT_SECRET, issuer: TEST_JWT_ISSUER, audience: TEST_JWT_AUDIENCE }) })],
      controllers: [TenantCustomersController],
      providers: [CustomersService, { provide: CustomersRepository, useValue: customers }, { provide: TenantsService, useValue: tenants }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app, { logger: { log() {}, error() {}, warn() {} } });
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { jest.clearAllMocks(); });

  it('protects both list and detail from tenant and customer callers', async () => {
    const path = `/tenants/${tenantId}/customers`;
    await request(app.getHttpServer()).get(path).expect(401);
    for (const role of ['TENANT_ADMIN', 'SERVICE_MANAGER', 'CUSTOMER_ADMIN', 'CUSTOMER_USER'] as const) {
      const token = signTestAccessToken({ role, tenantId, customerId });
      for (const url of [path, `${path}/${customerId}`]) {
        await request(app.getHttpServer()).get(url).set('Authorization', `Bearer ${token}`).expect(403);
      }
    }
    expect(customers.list).not.toHaveBeenCalled();
    expect(customers.find).not.toHaveBeenCalled();
  });

  it('uses the selected tenant for list and customer lookup, returning 404 for missing relations', async () => {
    await request(app.getHttpServer()).get(`/tenants/${tenantId}/customers?status=INACTIVE&q=Acme`)
      .set('Authorization', `Bearer ${platformToken}`).expect(200);
    expect(customers.list).toHaveBeenCalledWith(tenantId, null, expect.objectContaining({ status: 'INACTIVE', q: 'Acme' }));
    await request(app.getHttpServer()).get(`/tenants/${tenantId}/customers/${customerId}`)
      .set('Authorization', `Bearer ${platformToken}`).expect(404);
    expect(customers.find).toHaveBeenCalledWith(tenantId, customerId);
    await request(app.getHttpServer()).get('/tenants/00000000-0000-4000-8000-000000000002/customers')
      .set('Authorization', `Bearer ${platformToken}`).expect(404);
  });
});
