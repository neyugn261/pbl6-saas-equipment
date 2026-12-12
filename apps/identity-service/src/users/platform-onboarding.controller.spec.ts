import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import {
  signTestAccessToken,
  TEST_JWT_SECRET,
  TEST_JWT_ISSUER,
  TEST_JWT_AUDIENCE,
} from '@pbl6/testing';
import request from 'supertest';
import { PlatformProvisioningController } from './platform-admins.controller';
import { UsersService } from './users.service';
describe('Platform-only onboarding email and account summary', () => {
  let app: INestApplication;
  const users = {
    emailAvailable: jest.fn().mockResolvedValue({ available: false }),
    tenantAdminSummary: jest
      .fn()
      .mockResolvedValue({
        total: 1,
        ACTIVE: 1,
        INVITED: 0,
        SUSPENDED: 0,
        DISABLED: 0,
      }),
  };
  const platform = signTestAccessToken({ role: 'PLATFORM_ADMIN' });
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      imports: [
        AuthModule.forRootAsync({
          useFactory: () => ({
            secret: TEST_JWT_SECRET,
            issuer: TEST_JWT_ISSUER,
            audience: TEST_JWT_AUDIENCE,
          }),
        }),
      ],
      controllers: [PlatformProvisioningController],
      providers: [{ provide: UsersService, useValue: users }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app, { logger: { log() {}, error() {}, warn() {} } });
    await app.init();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => jest.clearAllMocks());
  it('never exposes email existence or account counts to public/customer/tenant roles', async () => {
    for (const token of [
      '',
      ...(
        [
          'TENANT_ADMIN',
          'SERVICE_MANAGER',
          'CUSTOMER_ADMIN',
          'CUSTOMER_USER',
        ] as const
      ).map((role) =>
        signTestAccessToken({
          role,
          tenantId: '00000000-0000-4000-8000-000000000001',
        }),
      ),
    ]) {
      await request(app.getHttpServer())
        .post('/platform/provisioning/email-check')
        .set('Authorization', token ? 'Bearer ' + token : '')
        .send({ email: 'known@example.invalid' })
        .expect(token ? 403 : 401);
      await request(app.getHttpServer())
        .get('/platform/provisioning/summary')
        .set('Authorization', token ? 'Bearer ' + token : '')
        .expect(token ? 403 : 401);
    }
    expect(users.emailAvailable).not.toHaveBeenCalled();
    expect(users.tenantAdminSummary).not.toHaveBeenCalled();
  });
  it('validates email and scope, returning only a boolean and grouped counters', async () => {
    await request(app.getHttpServer())
      .post('/platform/provisioning/email-check')
      .set('Authorization', 'Bearer ' + platform)
      .send({ email: 'bad' })
      .expect(400);
    await request(app.getHttpServer())
      .get('/platform/provisioning/summary?tenantId=bad')
      .set('Authorization', 'Bearer ' + platform)
      .expect(400);
    const result = await request(app.getHttpServer())
      .post('/platform/provisioning/email-check')
      .set('Authorization', 'Bearer ' + platform)
      .send({ email: 'known@example.invalid' })
      .expect(201);
    expect(result.body).toEqual({ available: false });
    const summary = await request(app.getHttpServer())
      .get('/platform/provisioning/summary')
      .set('Authorization', 'Bearer ' + platform)
      .expect(200);
    expect(summary.body.total).toBe(1);
  });
});
