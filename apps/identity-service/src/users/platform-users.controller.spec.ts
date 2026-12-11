import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import { signTestAccessToken, TEST_JWT_SECRET, TEST_JWT_ISSUER, TEST_JWT_AUDIENCE } from '@pbl6/testing';
import request from 'supertest';
import { AuthRepository } from '../auth/auth.repository';
import { PasswordService } from '../auth/password.service';
import { TokenService } from '../auth/token.service';
import { PlatformUsersController } from './platform-users.controller';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

describe('Platform tenant account directory HTTP authorization', () => {
  let app: INestApplication;
  const tenantId = '00000000-0000-4000-8000-000000000001';
  const users = { listPlatformUsers: jest.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 }) };
  const tenants = { findTenantById: jest.fn().mockImplementation(async (id: string) => id === tenantId ? { tenantId } : null) };
  const platformToken = signTestAccessToken({ role: 'PLATFORM_ADMIN' });

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [AuthModule.forRootAsync({ useFactory: () => ({ secret: TEST_JWT_SECRET, issuer: TEST_JWT_ISSUER, audience: TEST_JWT_AUDIENCE }) })],
      controllers: [PlatformUsersController],
      providers: [UsersService, { provide: UsersRepository, useValue: users },
        { provide: AuthRepository, useValue: tenants }, { provide: PasswordService, useValue: {} },
        { provide: TokenService, useValue: {} }, { provide: ConfigService, useValue: {} }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app, { logger: { log() {}, error() {}, warn() {} } });
    await app.init();
  });
  afterAll(async () => { await app?.close(); });
  beforeEach(() => { jest.clearAllMocks(); });

  it('requires Platform Admin and never queries accounts for other callers', async () => {
    const path = `/platform/tenants/${tenantId}/users`;
    await request(app.getHttpServer()).get(path).expect(401);
    for (const role of ['TENANT_ADMIN', 'SERVICE_MANAGER', 'CUSTOMER_ADMIN', 'CUSTOMER_USER'] as const) {
      await request(app.getHttpServer()).get(path)
        .set('Authorization', `Bearer ${signTestAccessToken({ role, tenantId })}`).expect(403);
    }
    expect(users.listPlatformUsers).not.toHaveBeenCalled();
  });

  it('validates identifiers and filters, and requires the selected tenant to exist', async () => {
    for (const suffix of ['?customerId=invalid', '?status=invalid', '?pageSize=101', '?page=0']) {
      await request(app.getHttpServer()).get(`/platform/tenants/${tenantId}/users${suffix}`)
        .set('Authorization', `Bearer ${platformToken}`).expect(400);
    }
    await request(app.getHttpServer()).get('/platform/tenants/invalid/users')
      .set('Authorization', `Bearer ${platformToken}`).expect(400);
    await request(app.getHttpServer()).get('/platform/tenants/00000000-0000-4000-8000-000000000002/users')
      .set('Authorization', `Bearer ${platformToken}`).expect(404);
    expect(users.listPlatformUsers).not.toHaveBeenCalled();
  });

  it('uses the selected tenant and parsed staff/invitation filters', async () => {
    await request(app.getHttpServer()).get(`/platform/tenants/${tenantId}/users`)
      .query({ page: 2, pageSize: 20, userType: 'TENANT_STAFF', status: 'INVITED', role: 'TECHNICIAN', q: 'employee' })
      .set('Authorization', `Bearer ${platformToken}`).expect(200);
    expect(users.listPlatformUsers).toHaveBeenCalledWith(tenantId, expect.objectContaining({
      page: 2, pageSize: 20, userType: 'TENANT_STAFF', status: 'INVITED', role: 'TECHNICIAN', q: 'employee',
    }));
  });
});
