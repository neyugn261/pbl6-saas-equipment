import { INestApplication } from '@nestjs/common';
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
import {
  OnboardingController,
  PublicOnboardingController,
} from './onboarding.controller';
import { OnboardingService } from './onboarding.service';

describe('Public onboarding boundary and private administration', () => {
  let app: INestApplication;
  const id = '00000000-0000-4000-8000-000000000001';
  const service = {
    publicPlans: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    submit: jest
      .fn()
      .mockResolvedValue({ accepted: true, reference: 'DK-TEST' }),
    list: jest.fn().mockResolvedValue({ items: [], total: 0 }),
    detail: jest.fn(),
    review: jest.fn(),
    reject: jest.fn(),
    approve: jest.fn(),
    invite: jest.fn(),
  };
  const profile = {
    legalName: 'Demo company',
    taxCode: '1234567890',
    address: 'Demo address',
    contactName: 'Contact',
    email: 'CONTACT@example.invalid',
    phone: '0900000000',
    adminName: 'Admin',
    adminEmail: 'ADMIN@example.invalid',
    consent: true,
  };
  const token = signTestAccessToken({ role: 'PLATFORM_ADMIN' });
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
      controllers: [OnboardingController, PublicOnboardingController],
      providers: [{ provide: OnboardingService, useValue: service }],
    }).compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app, { logger: { log() {}, error() {}, warn() {} } });
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  beforeEach(() => jest.clearAllMocks());
  it('allows anonymous catalogue and submission, lowercases verified emails', async () => {
    await request(app.getHttpServer()).get('/public/plans').expect(200);
    const result = await request(app.getHttpServer())
      .post('/public/subscription-requests')
      .set('Idempotency-Key', id)
      .send(profile)
      .expect(201);
    expect(result.body).toEqual({ accepted: true, reference: 'DK-TEST' });
    expect(service.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'contact@example.invalid',
        adminEmail: 'admin@example.invalid',
      }),
      id,
    );
  });
  it('rejects malformed public tax and phone formats even when the browser is bypassed', async () => {
    for (const override of [{ taxCode: '123456789' }, { taxCode: 'ABCDEFGHIJ' }, { phone: '-------' }, { phone: '1234567' }, { companyPhone: 'abc0901234567' }, { phone: '+1234567890123456' }]) {
      await request(app.getHttpServer()).post('/public/subscription-requests').set('Idempotency-Key', id).send({ ...profile, ...override }).expect(400);
    }
    expect(service.submit).not.toHaveBeenCalled();
  });
  it('accepts domestic landlines and international phone formatting, normalizing separators', async () => {
    await request(app.getHttpServer()).post('/public/subscription-requests').set('Idempotency-Key', id)
      .send({ ...profile, taxCode: '1234567890-001', phone: '+84 (90) 123-4567', companyPhone: '028 1234 5678' }).expect(201);
    expect(service.submit).toHaveBeenCalledWith(expect.objectContaining({ phone: '+84901234567', companyPhone: '02812345678' }), id);
  });
  it('rejects injected authority, passwords, prices and consent bypasses before service calls', async () => {
    for (const field of [
      'actorId',
      'tenantId',
      'status',
      'role',
      'monthlyPrice',
      'contractId',
      'password',
      'quota',
    ]) {
      await request(app.getHttpServer())
        .post('/public/subscription-requests')
        .set('Idempotency-Key', id)
        .send({ ...profile, [field]: 'INJECTED' })
        .expect(400);
    }
    for (const override of [
      { consent: false },
      { email: 'bad' },
      { estimatedUsers: -1 },
      { website: 'bot' },
      { plannedStart: '2026-02-30' },
      { taxCode: '-----' },
    ])
      await request(app.getHttpServer())
        .post('/public/subscription-requests')
        .send({ ...profile, ...override })
        .expect(400);
    expect(service.submit).not.toHaveBeenCalled();
  });
  it('has no anonymous request lookup and protects every private action', async () => {
    await request(app.getHttpServer())
      .get('/public/subscription-requests/DK-TEST')
      .expect(404);
    for (const [method, path] of [
      ['get', ''],
      ['get', '/' + id],
      ['patch', '/' + id],
      ['post', `/${id}/approve`],
      ['post', `/${id}/reject`],
      ['post', `/${id}/invitation`],
    ] as const) {
      await request(app.getHttpServer())
        [method]('/platform/subscription-requests' + path)
        .expect(401);
      for (const role of [
        'TENANT_ADMIN',
        'SERVICE_MANAGER',
        'CUSTOMER_ADMIN',
        'CUSTOMER_USER',
        'INVENTORY_STAFF',
        'TECHNICIAN',
      ] as const)
        await request(app.getHttpServer())
          [method]('/platform/subscription-requests' + path)
          .set(
            'Authorization',
            `Bearer ${signTestAccessToken({ role, tenantId: id, customerId: id })}`,
          )
          .send({})
          .expect(403);
    }
    expect(service.list).not.toHaveBeenCalled();
    expect(service.approve).not.toHaveBeenCalled();
  });
  it('allows Platform Admin list but requires complete nested review and agreement', async () => {
    await request(app.getHttpServer())
      .get('/platform/subscription-requests?status=PENDING&page=1&pageSize=20')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .patch('/platform/subscription-requests/' + id)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: 1 })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/platform/subscription-requests/${id}/approve`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        version: 1,
        informationVerified: true,
        agreementConfirmed: true,
        planVersion: 1,
        tenantCode: 'DEMO',
      })
      .expect(400);
    await request(app.getHttpServer())
      .post(`/platform/subscription-requests/${id}/reject`)
      .set('Authorization', `Bearer ${token}`)
      .send({ version: 1, reason: '  ' })
      .expect(400);
    expect(service.approve).not.toHaveBeenCalled();
    expect(service.review).not.toHaveBeenCalled();
  });
});
