import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import request from 'supertest';
import type { App } from 'supertest/types';
import { signTestAccessToken } from '@pbl6/testing';
import { PrismaService } from '../src/prisma/prisma.service';
import { UsersRepository } from '../src/users/users.repository';
import { decryptActivationUrl, encryptActivationUrl } from '../src/users/activation-secret';
import {
  createTenant,
  createTestApp,
  createUser,
  resetDatabase,
} from './support/test-app';

const PASSWORD = 'Correct#Pass1';
const CUSTOMER_A = '00000000-0000-4000-8000-000000000101';
const CUSTOMER_OTHER = '00000000-0000-4000-8000-000000000102';

describe('Identity Users & Internal API (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let tenantA: string;
  let tenantB: string;

  let tenantAdminTokenA: string;
  let tenantAdminTokenB: string;
  let customerAdminTokenA: string;
  let techTokenA: string;
  let platformAdminToken: string;
  let adminUserIdA: string;

  const http = () => request(app.getHttpServer());

  // Keep repository pagination and privacy coverage independent of the retired HTTP route.
  const directory = (query: Partial<Parameters<UsersRepository['listPlatformUsers']>[1]> = {}) =>
    app.get(UsersRepository).listPlatformUsers(tenantA, { page: 1, pageSize: 20, ...query });

  it('filters internal tenant accounts with invitation metadata, filters and pagination', async () => {
    const invited = await createUser(prisma, {
      tenantId: tenantA, userType: 'TENANT_STAFF', email: 'pending.employee@tenant-a.com',
      password: null, status: 'INVITED', roles: ['TECHNICIAN'],
    });
    await prisma.accountToken.create({ data: {
      userId: invited, purpose: 'ACCOUNT_ACTIVATION', tokenHash: 'private-token-hash',
      expiresAt: new Date(Date.now() + 3600_000),
    } });
    const list = directory;
    const result = await list();
    expect(result.items.map((user: { id: string }) => user.id)).toEqual(expect.arrayContaining([adminUserIdA, invited]));
    expect(result.items.every((user) => user.tenantId === tenantA)).toBe(true);
    expect(result.items.some((user: { userType: string }) => user.userType === 'CUSTOMER')).toBe(true);
    const pending = await list({ status: 'INVITED', userType: 'TENANT_STAFF', q: 'pending.employee', role: 'TECHNICIAN' });
    expect(pending.total).toBe(1);
    expect(pending.items[0]).toMatchObject({ id: invited, invitation: { usedAt: null }, activatedAt: null });
    expect(JSON.stringify(result)).not.toMatch(/passwordHash|tokenHash|ciphertext|private-token-hash/);
    const first = await list({ pageSize: 1 });
    const second = await list({ pageSize: 1, page: 2 });
    expect(first.items).toHaveLength(1);
    expect(first.total).toBe(result.total);
    expect(first.items[0].id).not.toBe(second.items[0].id);
  });

  it('keeps the detailed tenant directory unavailable for every role', async () => {
    const path = `/platform/tenants/${tenantA}/users`;
    await http().get(path).expect(404);
    for (const token of [platformAdminToken, tenantAdminTokenA, tenantAdminTokenB, customerAdminTokenA, techTokenA]) {
      await http().get(path).set('Authorization', `Bearer ${token}`).expect(404);
    }
  });

  it('includes customer invitations without membership but a current link overrides the inviter', async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { email: 'customer.admin@tenant-a.com' } });
    const pending = await createUser(prisma, {
      tenantId: tenantA, userType: 'CUSTOMER', email: 'pending.customer@tenant-a.com',
      password: null, status: 'INVITED', roles: ['CUSTOMER_USER'],
    });
    await prisma.accountToken.create({ data: {
      userId: pending, purpose: 'ACCOUNT_ACTIVATION', tokenHash: 'pending-customer-token',
      expiresAt: new Date(Date.now() + 3600_000),
    } });
    await prisma.userRole.updateMany({ where: { userId: pending }, data: { assignedBy: admin.id } });
    const list = (customerId: string) => directory({ customerId });
    const before = await list(CUSTOMER_A);
    expect(before.items.map((user: { id: string }) => user.id)).toEqual(expect.arrayContaining([admin.id, pending]));
    expect(before.items.find((user: { id: string }) => user.id === pending)).toMatchObject({ customerId: CUSTOMER_A, membershipStatus: null });
    await prisma.userCustomerLink.create({ data: {
      tenantId: tenantA, userId: pending, customerId: CUSTOMER_OTHER,
      membershipId: '00000000-0000-4000-8000-000000000299', status: 'INACTIVE', sourceChangedAt: new Date(),
    } });
    const after = await list(CUSTOMER_A);
    expect(after.items.some((user: { id: string }) => user.id === pending)).toBe(false);
    const moved = await list(CUSTOMER_OTHER);
    expect(moved.items).toHaveLength(1);
    expect(moved.items[0]).toMatchObject({ id: pending, customerId: CUSTOMER_OTHER, membershipStatus: 'INACTIVE' });
  });

  it.each(['TENANT_STAFF', 'CUSTOMER'] as const)(
    'hides expired or invalid %s invitations before filtering, counting and pagination', async (userType) => {
      const role = userType === 'TENANT_STAFF' ? 'TECHNICIAN' : 'CUSTOMER_USER';
      const expected: string[] = [];
      for (const scenario of ['valid', 'expired', 'used', 'missing', 'renewed', 'active']) {
        const id = await createUser(prisma, {
          tenantId: tenantA, userType, email: `directory-filter.${scenario}@tenant-a.com`,
          password: scenario === 'active' ? PASSWORD : null,
          status: scenario === 'active' ? 'ACTIVE' : 'INVITED', roles: [role],
        });
        if (userType === 'CUSTOMER') {
          await prisma.userCustomerLink.create({ data: {
            tenantId: tenantA, userId: id, customerId: CUSTOMER_A,
            membershipId: id, status: 'ACTIVE', sourceChangedAt: new Date(),
          } });
        }
        if (scenario !== 'missing') {
          await prisma.accountToken.create({ data: {
            userId: id, purpose: 'ACCOUNT_ACTIVATION', tokenHash: `directory-filter-${scenario}`,
            createdAt: new Date(Date.now() - 7200_000),
            expiresAt: new Date(Date.now() + (['expired', 'renewed', 'active'].includes(scenario) ? -3600_000 : 3600_000)),
            usedAt: ['used', 'renewed', 'active'].includes(scenario) ? new Date() : null,
          } });
        }
        if (scenario === 'renewed') {
          await prisma.accountToken.create({ data: {
            userId: id, purpose: 'ACCOUNT_ACTIVATION', tokenHash: 'directory-filter-renewed-current',
            expiresAt: new Date(Date.now() + 3600_000),
          } });
        }
        if (['valid', 'renewed', 'active'].includes(scenario)) expected.push(id);
      }
      const query: Parameters<typeof directory>[0] = { q: 'directory-filter', role, userType,
        ...(userType === 'CUSTOMER' ? { customerId: CUSTOMER_A } : {}) };
      const list = (extra = {}) => directory({ ...query, ...extra });
      const all = await list();
      expect(all.total).toBe(3);
      expect(all.items.map((user: { id: string }) => user.id).sort()).toEqual(expected.sort());
      const first = await list({ status: 'INVITED', pageSize: 1 });
      const second = await list({ status: 'INVITED', pageSize: 1, page: 2 });
      expect(first.total).toBe(2);
      expect(second.total).toBe(2);
      expect(first.items).toHaveLength(1);
      expect(second.items).toHaveLength(1);
      expect(first.items[0].id).not.toBe(second.items[0].id);
    },
  );

  it('batch display names include inactive users, omit foreign tenants and preserve internal staff authorization', async () => {
    await prisma.user.update({ where: { id: adminUserIdA }, data: { status: 'DISABLED', fullName: 'Historical technician' },
    });
    const other = await prisma.user.findFirstOrThrow({ where: { tenantId: tenantB },
    });
    const result = await http().get('/internal/display-names/users')
      .query({ ids: [adminUserIdA, other.id, adminUserIdA].join(',') })
      .set('Authorization', `Bearer ${techTokenA}`)
      .expect(200);
    expect(result.body).toEqual([
      { id: adminUserIdA, tenantId: tenantA, name: 'Historical technician' },
    ]);
    await http()
      .get('/internal/display-names/users')
      .query({ ids: adminUserIdA })
      .expect(401);
    await http()
      .get('/internal/display-names/users')
      .query({ ids: adminUserIdA })
      .set('Authorization', `Bearer ${customerAdminTokenA}`)
      .expect(403);
    await http()
      .get('/internal/display-names/users')
      .query({ ids: Array(101).fill(adminUserIdA).join(',') })
      .set('Authorization', `Bearer ${techTokenA}`)
      .expect(400);
  });

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    tenantA = await createTenant(prisma, 'TENANT-A');
    tenantB = await createTenant(prisma, 'TENANT-B');

    const adminUserA = await createUser(prisma, {
      tenantId: tenantA,
      userType: 'TENANT_STAFF',
      email: 'admin@tenant-a.com',
      password: PASSWORD,
      roles: ['TENANT_ADMIN'],
    });
    adminUserIdA = adminUserA;

    const adminUserB = await createUser(prisma, {
      tenantId: tenantB,
      userType: 'TENANT_STAFF',
      email: 'admin@tenant-b.com',
      password: PASSWORD,
      roles: ['TENANT_ADMIN'],
    });

    const customerAdminId = await createUser(prisma, {
      tenantId: tenantA,
      userType: 'CUSTOMER',
      email: 'customer.admin@tenant-a.com',
      password: PASSWORD,
      roles: ['CUSTOMER_ADMIN'],
    });
    await prisma.userCustomerLink.create({
      data: {
        userId: customerAdminId,
        tenantId: tenantA,
        customerId: CUSTOMER_A,
        membershipId: '00000000-0000-4000-8000-000000000201',
        status: 'ACTIVE',
        sourceChangedAt: new Date(),
      },
    });

    tenantAdminTokenA = signTestAccessToken({
      role: 'TENANT_ADMIN',
      tenantId: tenantA,
      userId: adminUserA,
    });

    tenantAdminTokenB = signTestAccessToken({
      role: 'TENANT_ADMIN',
      tenantId: tenantB,
      userId: adminUserB,
    });

    customerAdminTokenA = signTestAccessToken({
      role: 'CUSTOMER_ADMIN',
      tenantId: tenantA,
      customerId: CUSTOMER_A,
      userId: customerAdminId,
    });

    techTokenA = signTestAccessToken({
      role: 'TECHNICIAN',
      tenantId: tenantA,
    });
    const platformAdminId = await createUser(prisma, {
      tenantId: null,
      userType: 'PLATFORM_STAFF',
      email: 'platform.admin@pbl6.local',
      password: PASSWORD,
      roles: ['PLATFORM_ADMIN'],
    });
    platformAdminToken = signTestAccessToken({
      role: 'PLATFORM_ADMIN',
      userId: platformAdminId,
    });
  });

  it('commits invitation, encrypted delivery and recipient snapshot together', async () => {
    const repository = app.get(UsersRepository);
    const rawLink = 'https://portal.example/activate#token=private-test-token';
    const ciphertext = encryptActivationUrl(rawLink, 'ab'.repeat(32));
    const user = await repository.createInvitation({
      tenantId: tenantA,
      userType: 'TENANT_STAFF',
      email: 'new.tech@tenant-a.com',
      fullName: 'New Technician',
      roleCodes: ['TECHNICIAN'],
      assignedBy: adminUserIdA,
      tokenHash: 'a'.repeat(64),
      expiresAt: new Date(Date.now() + 60_000),
      activationCiphertext: ciphertext,
    });
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    const token = await prisma.accountToken.findFirstOrThrow({
      where: { userId: user.id },
    });
    const delivery = await prisma.activationDelivery.findUniqueOrThrow({
      where: { tokenId: token.id },
    });
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: user.id },
    });
    expect(stored.recipientRevision).toBe(1n);
    expect(delivery.ciphertext).toBe(ciphertext);
    expect(delivery.ciphertext).not.toContain('private-test-token');
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0].payload)).not.toContain(
      'private-test-token',
    );
  });

  it('lets a Tenant Admin reissue a password only for active staff in their own tenant', async () => {
    const email = 'employee@tenant-a.test';
    const employee = await createUser(prisma, {
      tenantId: tenantA, userType: 'TENANT_STAFF', email,
      password: PASSWORD, roles: ['TECHNICIAN'],
    });
    const config = app.get(ConfigService);
    const key = 'ab'.repeat(32);
    const settings = {
      IDENTITY_ACTIVATION_ENCRYPTION_KEY: key,
      IDENTITY_ACTIVATION_URL_BASE: 'http://localhost:5173/activate#token=',
      SMTP_HOST: '127.0.0.1',
    };
    const originals = Object.keys(settings)
      .map(name => ({ name, value: config.get(name), env: process.env[name] }));
    const issue = (token: string, id = employee) => http()
      .post(`/users/${id}/password-reissue`).set('Authorization', `Bearer ${token}`);
    const login = (password: string) => http()
      .post('/auth/login').send({ tenantCode: 'TENANT-A', email, password });
    try {
      for (const [name, value] of Object.entries(settings)) config.set(name, value);
      await issue(techTokenA).expect(403);
      await issue(tenantAdminTokenB).expect(404);
      await issue(tenantAdminTokenA, adminUserIdA).expect(403);
      await prisma.user.update({ where: { id: employee }, data: { status: 'SUSPENDED' } });
      await issue(tenantAdminTokenA).expect(409);
      expect(await prisma.activationDelivery.count({ where: { token: { userId: employee } } })).toBe(0);
      await prisma.user.update({ where: { id: employee }, data: { status: 'ACTIVE' } });

      const issued = await issue(tenantAdminTokenA).expect(202);
      expect(issued.body).toEqual({ queued: true });
      const delivery = await prisma.activationDelivery.findFirstOrThrow({ where: { token: { userId: employee } } });
      expect(delivery.email).toBe(email);
      await login(PASSWORD).expect(200);
      const body = {
        challengeId: delivery.tokenId,
        temporaryPassword: decryptActivationUrl(delivery.ciphertext!, key),
        newPassword: 'Changed#Pass2',
      };
      await http().post('/auth/reset-reissued-password').send(body).expect(204);
      await login(PASSWORD).expect(401);
      await login(body.newPassword).expect(200);
    } finally {
      for (const { name, value, env } of originals) {
        config.set(name, value);
        if (env === undefined) delete process.env[name];
        else process.env[name] = env;
      }
    }
  });

  describe('Platform tenant provisioning', () => {
    it('emails a one-time temporary password and updates credentials only after redemption', async () => {
      const config = app.get(ConfigService);
      const key = 'ab'.repeat(32);
      const settings = {
        IDENTITY_ACTIVATION_ENCRYPTION_KEY: key,
        IDENTITY_ACTIVATION_URL_BASE: 'http://localhost:5173/activate#token=',
        SMTP_HOST: '127.0.0.1',
      };
      const originals = [...Object.keys(settings), 'IDENTITY_OTP_SECRET']
        .map(name => ({ name, value: config.get(name), env: process.env[name] }));
      const path = `/platform/tenants/${tenantA}/admins/${adminUserIdA}/password-reissue`;
      const platform = `Bearer ${platformAdminToken}`;
      const login = (password: string) => http().post('/auth/login').send({ tenantCode: 'TENANT-A', email: 'admin@tenant-a.com', password });
      try {
        for (const [name, value] of Object.entries(settings)) config.set(name, value);
        const oldSession = await login(PASSWORD).expect(200);
        await http().post(path).set('Authorization', `Bearer ${tenantAdminTokenA}`).expect(403);
        await http().post(`/platform/tenants/${tenantB}/admins/${adminUserIdA}/password-reissue`).set('Authorization', platform).expect(404);
        const issued = await http().post(path).set('Authorization', platform).expect(202);
        expect(issued.body).toEqual({ queued: true });
        const challenge = await prisma.accountToken.findFirstOrThrow({
          where: { userId: adminUserIdA, purpose: 'ADMIN_PASSWORD_REISSUE' },
          include: { activationDelivery: true },
        });
        const delivery = challenge.activationDelivery!;
        expect(delivery.email).toBe('admin@tenant-a.com');
        const temporaryPassword = decryptActivationUrl(delivery.ciphertext!, key);
        expect(temporaryPassword).toMatch(/^[A-Za-z0-9_-]{24}$/);
        expect(challenge.tokenHash).not.toContain(temporaryPassword);
        await login(temporaryPassword).expect(401);
        await login(PASSWORD).expect(200);

        const body = { challengeId: challenge.id, temporaryPassword, newPassword: 'Changed#Pass2' };
        config.set('IDENTITY_OTP_SECRET', 'test-otp-secret-for-public-reset-endpoint');
        await http().post('/auth/reset-password').send({ challengeId: challenge.id, otp: '123456', newPassword: body.newPassword }).expect(400);
        await http().post('/auth/reset-reissued-password').send({ ...body, temporaryPassword: 'x'.repeat(24) }).expect(400);
        await http().post('/auth/reset-reissued-password').send(body).expect(204);
        await http().post('/auth/reset-reissued-password').send(body).expect(400);
        expect(await prisma.authSession.count({ where: { userId: adminUserIdA, revokedAt: null } })).toBe(0);
        await http().post('/auth/refresh').send({ refreshToken: oldSession.body.refreshToken }).expect(401);
        await login(PASSWORD).expect(401);
        await login(body.newPassword).expect(200);
      } finally {
        for (const { name, value, env } of originals) {
          config.set(name, value);
          if (env === undefined) delete process.env[name];
          else process.env[name] = env;
        }
      }
    });

    it('rejects password reissue for a demo mailbox before queueing anything', async () => {
      const id = await createUser(prisma, {
        tenantId: tenantA, userType: 'TENANT_STAFF', email: 'admin@demo.local', password: PASSWORD, roles: ['TENANT_ADMIN'],
      });
      const response = await http().post(`/platform/tenants/${tenantA}/admins/${id}/password-reissue`)
        .set('Authorization', `Bearer ${platformAdminToken}`).expect(422);
      expect(response.body.code).toBe('EMAIL_NOT_DELIVERABLE');
      expect(await prisma.accountToken.count({ where: { userId: id } })).toBe(0);
    });

    it('cancels only a pending Tenant Admin invitation in the specified tenant', async () => {
      const platform = `Bearer ${platformAdminToken}`;
      const base = `/platform/tenants/${tenantA}/admins`;
      const details = { email: 'cancel.admin@tenant-a.com', fullName: 'Pending Admin' };
      const first = await http().post(base).set('Authorization', platform).send(details).expect(201);
      const id = first.body.user.id as string;
      const resent = await http().post(`${base}/${id}/resend`).set('Authorization', platform).send(details).expect(201);
      expect(resent.body.user.id).toBe(id);
      const token = await prisma.accountToken.findFirstOrThrow({ where: { userId: id, usedAt: null } });
      await prisma.activationDelivery.create({ data: {
        tokenId: token.id, email: details.email, ciphertext: 'queued-test-ciphertext',
      } });

      const path = `${base}/${id}/invitation`;
      await http().delete(path).set('Authorization', `Bearer ${tenantAdminTokenA}`).expect(403);
      await http().delete(`/platform/tenants/${tenantB}/admins/${id}/invitation`).set('Authorization', platform).expect(404);
      await http().delete(`${base}/${adminUserIdA}/invitation`).set('Authorization', platform).expect(409);
      await http().delete(path).set('Authorization', platform).expect(204);

      expect(await prisma.user.findUnique({ where: { id } })).toBeNull();
      expect(await prisma.accountToken.count({ where: { userId: id } })).toBe(0);
      expect(await prisma.activationDelivery.count({ where: { tokenId: token.id } })).toBe(0);
      const snapshot = await prisma.outboxEvent.findFirstOrThrow({
        where: { aggregateId: id, payload: { path: ['data', 'accountStatus'], equals: 'DISABLED' } },
      });
      expect(snapshot.payload).toMatchObject({ data: { userId: id, accountStatus: 'DISABLED', revision: '2' } });
      const listed = await http().get(base).set('Authorization', platform).expect(200);
      expect(listed.body.items).not.toEqual(expect.arrayContaining([expect.objectContaining({ id })]));
      await http().post('/users/activate').send({ token: resent.body.activationToken, password: PASSWORD }).expect(422);
      await http().post(`${base}/${id}/resend`).set('Authorization', platform).send(details).expect(409);
      const replacement = await http().post(base).set('Authorization', platform).send(details).expect(201);
      expect(replacement.body.user.id).not.toBe(id);
    });

    it('allows only one outcome when activation and cancellation race', async () => {
      const base = `/platform/tenants/${tenantA}/admins`;
      const platform = `Bearer ${platformAdminToken}`;
      const invited = await http().post(base).set('Authorization', platform)
        .send({ email: 'race.admin@tenant-a.com', fullName: 'Pending Admin' }).expect(201);
      const [cancellation, activation] = await Promise.all([
        http().delete(`${base}/${invited.body.user.id}/invitation`).set('Authorization', platform),
        http().post('/users/activate').send({ token: invited.body.activationToken, password: PASSWORD }),
      ]);
      expect([[204, 422], [409, 200]]).toContainEqual([cancellation.status, activation.status]);
    });

    it('lists invitations and tenants without an active admin without exposing activation secrets', async () => {
      const tenantId = await createTenant(prisma, 'NEW-SELLER');
      const path = `/platform/tenants/${tenantId}/admins`;
      const platform = `Bearer ${platformAdminToken}`;
      const waiting = '/platform/provisioning/awaiting-activation';
      expect((await http().get(waiting).set('Authorization', platform).expect(200)).body)
        .toMatchObject({ total: 1, items: [{ tenantId, code: 'NEW-SELLER' }] });
      const invited = await http().post(path).set('Authorization', platform)
        .send({ email: 'new@company.test', fullName: 'New Admin' }).expect(201);
      const listed = await http().get('/platform/provisioning/invitations').set('Authorization', platform).expect(200);
      expect(listed.body).toMatchObject({ total: 1, items: [{ id: invited.body.user.id, invitation: { expiresAt: expect.any(String) } }] });
      expect(JSON.stringify(listed.body)).not.toContain(invited.body.activationToken);
      await http().get(path).set('Authorization', `Bearer ${tenantAdminTokenA}`).expect(403);
      await http().post(`${path}/${adminUserIdA}/password-recovery`).set('Authorization', platform).expect(404);
      await http().post(`${path}/${invited.body.user.id}/password-recovery`).set('Authorization', platform).expect(409);
      await http().post('/users/activate').send({ token: invited.body.activationToken, password: PASSWORD }).expect(200);
      expect((await http().get(waiting).set('Authorization', platform).expect(200)).body.total).toBe(0);
      expect((await http().get(path).set('Authorization', platform).expect(200)).body.items[0])
        .toMatchObject({ status: 'ACTIVE', activatedAt: expect.any(String) });
    });

    it('queues an OTP for an active Tenant Admin who can then reset and sign in', async () => {
      const config = app.get(ConfigService);
      const key = 'ab'.repeat(32);
      const settings = {
        IDENTITY_OTP_SECRET: 'test-password-recovery-secret-0000',
        IDENTITY_ACTIVATION_ENCRYPTION_KEY: key,
        IDENTITY_ACTIVATION_URL_BASE: 'http://localhost:5173/activate#token=',
        SMTP_HOST: 'localhost',
      };
      const originals = Object.keys(settings).map(name => ({
        name, configValue: config.get(name), envValue: process.env[name],
      }));
      try {
        for (const [name, value] of Object.entries(settings)) config.set(name, value);
        const queued = await http().post(`/platform/tenants/${tenantA}/admins/${adminUserIdA}/password-recovery`)
          .set('Authorization', `Bearer ${platformAdminToken}`).expect(202);
        expect(queued.body).toEqual({ queued: true });
        const challenge = await prisma.accountToken.findFirstOrThrow({
          where: { userId: adminUserIdA, purpose: 'PASSWORD_RESET' },
          include: { activationDelivery: true },
        });
        const otp = decryptActivationUrl(challenge.activationDelivery!.ciphertext!, key);
        const password = 'Changed#Pass2';
        await http().post('/auth/reset-password')
          .send({ challengeId: challenge.id, otp, newPassword: password }).expect(204);
        await http().post('/auth/login').send({ tenantCode: 'TENANT-A', email: 'admin@tenant-a.com', password }).expect(200);
      } finally {
        for (const { name, configValue, envValue } of originals) {
          config.set(name, configValue);
          if (envValue === undefined) delete process.env[name];
          else process.env[name] = envValue;
        }
      }
    });

    it('reuses a Customer Admin on retry and only rotates the link on explicit resend', async () => {
      const credentials = `Bearer ${tenantAdminTokenA}`;
      const path = '/users/customer-representative';
      const body = { email: 'representative@customer.test', fullName: 'Representative' };
      const first = await http().post(path).set('Authorization', credentials).send(body).expect(201);
      const replay = await http().post(path).set('Authorization', credentials).send(body).expect(201);
      expect(replay.body.user.id).toBe(first.body.user.id);
      expect(replay.body).not.toHaveProperty('activationToken');
      await http().post(path).set('Authorization', `Bearer ${customerAdminTokenA}`).send(body).expect(403);
      const resend = await http().post(`${path}/${first.body.user.id}/resend`)
        .set('Authorization', credentials).send(body).expect(201);
      expect(resend.body.user.id).toBe(first.body.user.id);
      expect(resend.body.activationToken).not.toBe(first.body.activationToken);
      await http().post('/users/activate').send({ token: first.body.activationToken, password: PASSWORD }).expect(422);
      await http().post('/users/activate').send({ token: resend.body.activationToken, password: PASSWORD }).expect(200);
    });

    it('prevents a Tenant Admin from changing their own roles', async () => {
      await http()
        .patch(`/users/${adminUserIdA}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: [] })
        .expect(403);
    });

    it('invites a Tenant Admin and activates the account', async () => {
      const invited = await http()
        .post(`/platform/tenants/${tenantA}/admins`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ email: 'new.admin@tenant-a.com', fullName: 'New Admin' })
        .expect(201);
      expect(invited.body.user).toMatchObject({
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        status: 'INVITED',
        roles: ['TENANT_ADMIN'],
      });
      await http()
        .post('/users/activate')
        .send({ token: invited.body.activationToken, password: PASSWORD })
        .expect(200);
      const login = await http()
        .post('/auth/login')
        .send({
          tenantCode: 'TENANT-A',
          email: 'new.admin@tenant-a.com',
          password: PASSWORD,
        })
        .expect(200);
      expect(login.body.user.roles).toContain('TENANT_ADMIN');
    });

    it('reinvites an INVITED Tenant Admin with the same account and rotates its token', async () => {
      const path = `/platform/tenants/${tenantA}/admins`;
      const body = {
        email: 'repeat.admin@tenant-a.com',
        fullName: 'Repeat Admin',
      };
      const first = await http()
        .post(path)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send(body)
        .expect(201);
      const second = await http()
        .post(path)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send(body)
        .expect(201);
      expect(second.body.user.id).toBe(first.body.user.id);
      expect(second.body.activationToken).not.toBe(first.body.activationToken);
      await http()
        .post('/users/activate')
        .send({ token: first.body.activationToken, password: PASSWORD })
        .expect(422);
      await http()
        .post('/users/activate')
        .send({ token: second.body.activationToken, password: PASSWORD })
        .expect(200);
      await http()
        .post(path)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send(body)
        .expect(409);
    });

    it('omits activation token from invitation responses when exposure is disabled', async () => {
      const config = app.get(ConfigService);
      config.set('IDENTITY_EXPOSE_ACTIVATION_TOKEN', false);
      try {
        const invited = await http()
          .post(`/platform/tenants/${tenantA}/admins`)
          .set('Authorization', `Bearer ${platformAdminToken}`)
          .send({
            email: 'hidden.admin@tenant-a.com',
            fullName: 'Hidden Admin',
          })
          .expect(201);
        expect(invited.body.user.status).toBe('INVITED');
        expect(invited.body).not.toHaveProperty('activationToken');
      } finally {
        config.set('IDENTITY_EXPOSE_ACTIVATION_TOKEN', true);
      }
    });

    it('rejects unknown or inactive tenants and non-platform callers', async () => {
      await http()
        .post(`/platform/tenants/${tenantA}/admins`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ email: 'forbidden@tenant-a.com', fullName: 'Forbidden' })
        .expect(403);
      await http()
        .post('/platform/tenants/00000000-0000-4000-8000-000000000999/admins')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ email: 'missing@tenant-a.com', fullName: 'Missing' })
        .expect(404);
      await prisma.tenantDirectory.update({
        where: { tenantId: tenantB },
        data: { status: 'SUSPENDED' },
      });
      await http()
        .post(`/platform/tenants/${tenantB}/admins`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ email: 'inactive@tenant-b.com', fullName: 'Inactive' })
        .expect(409);
    });

    it('protects the last active Tenant Admin and permits platform recovery', async () => {
      await http()
        .post(`/users/${adminUserIdA}/status`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'SUSPENDED' })
        .expect(403);
      const protectedResult = await http()
        .post(`/platform/tenants/${tenantA}/admins/${adminUserIdA}/status`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ status: 'SUSPENDED' })
        .expect(409);
      expect(protectedResult.body.code).toBe('LAST_ACTIVE_TENANT_ADMIN');

      const secondAdmin = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'second.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['TENANT_ADMIN'],
      });
      await http()
        .post(`/users/${secondAdmin}/status`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'SUSPENDED' })
        .expect(403);
      await http()
        .post(`/platform/tenants/${tenantA}/admins/${secondAdmin}/status`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ status: 'SUSPENDED' })
        .expect(200);
      await http()
        .post(`/platform/tenants/${tenantA}/admins/${secondAdmin}/status`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ status: 'ACTIVE' })
        .expect(200);
    });

    it('keeps one active Tenant Admin during concurrent suspensions', async () => {
      const secondAdmin = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'concurrent.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['TENANT_ADMIN'],
      });
      const results = await Promise.all(
        [adminUserIdA, secondAdmin].map((id) =>
          http()
            .post(`/platform/tenants/${tenantA}/admins/${id}/status`)
            .set('Authorization', `Bearer ${platformAdminToken}`)
            .send({ status: 'SUSPENDED' }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
      expect(
        await prisma.user.count({
          where: {
            tenantId: tenantA,
            status: 'ACTIVE',
            roles: { some: { role: { code: 'TENANT_ADMIN' } } },
          },
        }),
      ).toBe(1);
    });

    it('reserves Tenant Admin role changes for Platform Admin and protects the last admin', async () => {
      const path = `/platform/tenants/${tenantA}/admins/${adminUserIdA}/roles`;
      await http()
        .patch(path)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: [] })
        .expect(403);
      const last = await http()
        .patch(path)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ roles: [] })
        .expect(409);
      expect(last.body.code).toBe('LAST_ACTIVE_TENANT_ADMIN');
      const secondAdmin = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'role.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['TENANT_ADMIN'],
      });
      const removed = await http()
        .patch(`/platform/tenants/${tenantA}/admins/${secondAdmin}/roles`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ roles: [] })
        .expect(200);
      expect(removed.body.roles).toEqual([]);
      await http()
        .patch(`/platform/tenants/${tenantA}/admins/${secondAdmin}/roles`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ roles: ['TENANT_ADMIN'] })
        .expect(404);
      expect(await prisma.userRole.count({ where: { userId: secondAdmin } })).toBe(0);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 1. Invite User
  // ─────────────────────────────────────────────────────────────────────────
  describe('POST /users (invite)', () => {
    it('Tenant Admin invites a Technician successfully', async () => {
      const res = await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'tech1@tenant-a.com',
          fullName: 'Tech One',
          userType: 'TENANT_STAFF',
          roles: ['TECHNICIAN'],
        })
        .expect(201);

      expect(res.body.user).toMatchObject({
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'tech1@tenant-a.com',
        fullName: 'Tech One',
        status: 'INVITED',
        roles: ['TECHNICIAN'],
      });
      expect(typeof res.body.activationToken).toBe('string');
      expect(res.body.activationToken.length).toBeGreaterThan(20);

      // Verify DB record
      const dbUser = await prisma.user.findUnique({
        where: { id: res.body.user.id },
      });
      expect(dbUser?.status).toBe('INVITED');
      expect(dbUser?.passwordHash).toBeNull();
    });

    it('Tenant Admin invites a Customer User successfully', async () => {
      const res = await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'cust1@client.com',
          fullName: 'Customer User 1',
          userType: 'CUSTOMER',
          roles: ['CUSTOMER_USER'],
        })
        .expect(201);

      expect(res.body.user).toMatchObject({
        tenantId: tenantA,
        userType: 'CUSTOMER',
        email: 'cust1@client.com',
        status: 'INVITED',
        roles: ['CUSTOMER_USER'],
      });
    });

    it('rejects invitation when role does not match userType', async () => {
      const res = await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'cust_mismatch@client.com',
          fullName: 'Mismatch User',
          userType: 'CUSTOMER',
          roles: ['TECHNICIAN'],
        })
        .expect(400);

      expect(res.body.code).toBe('ROLE_USER_TYPE_MISMATCH');
    });

    it('rejects invitation with PLATFORM_ADMIN role', async () => {
      await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'fake_platform@tenant-a.com',
          fullName: 'Fake Admin',
          userType: 'PLATFORM_STAFF',
          roles: ['PLATFORM_ADMIN'],
        })
        .expect(403);
    });

    it('rejects duplicate email within the same tenant', async () => {
      await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'duplicate@tenant-a.com',
          fullName: 'User 1',
          userType: 'TENANT_STAFF',
        })
        .expect(201);

      const dup = await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'duplicate@tenant-a.com',
          fullName: 'User 2',
          userType: 'TENANT_STAFF',
        })
        .expect(409);

      expect(dup.body.code).toBe('EMAIL_ALREADY_EXISTS');
    });

    it('allows only one invitation for the same email across tenants, including simultaneous requests', async () => {
      const invite = (token: string, email: string) => http()
        .post('/users')
        .set('Authorization', `Bearer ${token}`)
        .send({ email, fullName: 'New employee', userType: 'TENANT_STAFF' });
      const results = await Promise.all([
        invite(tenantAdminTokenA, 'shared@example.com'),
        invite(tenantAdminTokenB, 'SHARED@example.com'),
      ]);
      expect(results.map(result => result.status).sort()).toEqual([201, 409]);
      expect(results.find(result => result.status === 409)?.body.code).toBe('EMAIL_ALREADY_EXISTS');
      expect(await prisma.user.count({
        where: { email: { equals: 'shared@example.com', mode: 'insensitive' } },
      })).toBe(1);
    });

    it('rejects managed invitations that reuse a platform account email', async () => {
      const response = await http()
        .post(`/platform/tenants/${tenantA}/admins`)
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ email: 'platform.admin@pbl6.local', fullName: 'New tenant administrator' })
        .expect(409);
      expect(response.body.code).toBe('EMAIL_ALREADY_EXISTS');
    });

    it('Customer Admin cannot invite staff', async () => {
      await http()
        .post('/users')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({
          email: 'tech2@tenant-a.com',
          fullName: 'Tech Two',
          userType: 'TENANT_STAFF',
          roles: ['TECHNICIAN'],
        })
        .expect(403);
    });

    it('Customer Admin can invite a Customer User for membership linking', async () => {
      const res = await http()
        .post('/users')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({
          email: 'new.customer@tenant-a.com',
          fullName: 'New Customer User',
          userType: 'CUSTOMER',
          roles: ['CUSTOMER_USER'],
        })
        .expect(201);
      expect(res.body.user.roles).toEqual(['CUSTOMER_USER']);
      expect(res.body.user.customerId).toBeNull();
    });

    it('queues the activation email when a Customer Admin invites an employee', async () => {
      const config = app.get(ConfigService);
      const key = 'a'.repeat(64);
      const settings = {
        IDENTITY_ACTIVATION_ENCRYPTION_KEY: key,
        IDENTITY_ACTIVATION_URL_BASE: 'http://localhost:5173/activate#token=',
        SMTP_HOST: '127.0.0.1',
      };
      const originals = Object.keys(settings).map(name => ({ name, config: config.get(name), env: process.env[name] }));
      try {
        for (const [name, value] of Object.entries(settings)) config.set(name, value);
        const email = 'site.employee@example.test';
        const response = await http().post('/users').set('Authorization', `Bearer ${customerAdminTokenA}`)
          .send({ email, fullName: 'Chi nhánh Đà Nẵng', userType: 'CUSTOMER', roles: ['CUSTOMER_USER'] }).expect(201);
        const delivery = await prisma.activationDelivery.findFirstOrThrow({
          where: { token: { userId: response.body.user.id, purpose: 'ACCOUNT_ACTIVATION' } },
        });
        expect(delivery).toMatchObject({ email, status: 'PENDING' });
        expect(decryptActivationUrl(delivery.ciphertext!, key)).toMatch(/^http:\/\/localhost:5173\/activate#token=[a-f0-9]+$/);
      } finally {
        for (const setting of originals) {
          config.set(setting.name, setting.config);
          if (setting.env === undefined) delete process.env[setting.name];
          else process.env[setting.name] = setting.env;
        }
      }
    });

    it('Tenant Admin cannot grant TENANT_ADMIN through the tenant API', async () => {
      await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'another.admin@tenant-a.com',
          fullName: 'Another Admin',
          userType: 'TENANT_STAFF',
          roles: ['TENANT_ADMIN'],
        })
        .expect(403);
    });

    it('rejects inviting a PLATFORM_STAFF account from a tenant', async () => {
      await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: 'platform@tenant-a.com',
          fullName: 'Invalid Platform Account',
          userType: 'PLATFORM_STAFF',
          roles: [],
        })
        .expect(403);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 2. Activate Account & Set Password
  // ─────────────────────────────────────────────────────────────────────────
  it('lists staff email and activation separately, and revokes only a pending invitation in the tenant', async () => {
    const ownAdmin = `Bearer ${tenantAdminTokenA}`;
    const otherAdmin = `Bearer ${tenantAdminTokenB}`;
    const technician = `Bearer ${techTokenA}`;
    const invite = (email: string, authorization: string) => http().post('/users')
      .set('Authorization', authorization)
      .send({ email, fullName: 'Invited staff', userType: 'TENANT_STAFF', roles: ['TECHNICIAN'] })
      .expect(201);
    const pending = (await invite('pending-staff@example.com', ownAdmin)).body;
    const accepted = (await invite('accepted-staff@example.com', ownAdmin)).body;
    await invite('other-tenant-staff@example.com', otherAdmin);
    const token = await prisma.accountToken.findFirstOrThrow({ where: { userId: pending.user.id } });
    await prisma.activationDelivery.create({ data: {
      tokenId: token.id, email: pending.user.email, status: 'SENT', sentAt: new Date(),
    } });
    await http().post('/users/activate').send({ token: accepted.activationToken, password: PASSWORD }).expect(200);

    const list = '/users/staff-invitations';
    await http().get(list).set('Authorization', technician).expect(403);
    const response = await http().get(list).set('Authorization', ownAdmin).expect(200);
    expect(response.body.total).toBe(2);
    expect(response.body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: pending.user.id, status: 'INVITED', activatedAt: null,
        invitation: expect.objectContaining({ activationDelivery: expect.objectContaining({ status: 'SENT' }) }) }),
      expect.objectContaining({ id: accepted.user.id, status: 'ACTIVE', activatedAt: expect.any(String) }),
    ]));
    const filtered = async (invitation: string) => {
      const { body } = await http().get(list).query({ invitation, pageSize: 1 })
        .set('Authorization', ownAdmin).expect(200);
      return body;
    };
    expect(await filtered('VALID')).toMatchObject({ total: 1, items: [{ id: pending.user.id }] });
    expect(await filtered('EXPIRED')).toMatchObject({ total: 0 });
    expect(await filtered('FAILED')).toMatchObject({ total: 0 });
    await prisma.activationDelivery.updateMany({
      where: { tokenId: token.id }, data: { lastError: 'Delivery failed' },
    });
    expect(await filtered('FAILED')).toMatchObject({ total: 1, items: [{ id: pending.user.id }] });
    await prisma.accountToken.update({
      where: { id: token.id },
      data: { createdAt: new Date(Date.now() - 120_000), expiresAt: new Date(Date.now() - 60_000) },
    });
    expect(await filtered('EXPIRED')).toMatchObject({ total: 1, items: [{ id: pending.user.id }] });
    expect(await filtered('VALID')).toMatchObject({ total: 0 });
    expect(await filtered('FAILED')).toMatchObject({ total: 0 });
    const path = (id: string) => `/internal/users/${id}/staff-invitation`;
    await http().delete(path(pending.user.id)).set('Authorization', otherAdmin).expect(204);
    expect(await prisma.user.findUnique({ where: { id: pending.user.id } })).toMatchObject({ status: 'INVITED' });
    await http().delete(path(pending.user.id)).set('Authorization', technician).expect(403);
    await http().delete(path(adminUserIdA)).set('Authorization', ownAdmin).expect(404);
    await http().delete(path(accepted.user.id)).set('Authorization', ownAdmin).expect(409);
    await http().delete(path(pending.user.id)).set('Authorization', ownAdmin).expect(204);
    await http().delete(path(pending.user.id)).set('Authorization', ownAdmin).expect(204);
    await http().post('/users/activate').send({ token: pending.activationToken, password: PASSWORD }).expect(422);
    expect(await prisma.activationDelivery.count({ where: { tokenId: token.id } })).toBe(0);
    const remaining = await http().get(list).set('Authorization', ownAdmin).expect(200);
    expect(remaining.body.items.map((row: { id: string }) => row.id)).toEqual([accepted.user.id]);
  });

  describe('POST /users/activate', () => {
    let activationToken: string;
    let invitedEmail: string;

    beforeEach(async () => {
      invitedEmail = 'invited@tenant-a.com';
      const inviteRes = await http()
        .post('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({
          email: invitedEmail,
          fullName: 'Invited Tech',
          userType: 'TENANT_STAFF',
          roles: ['TECHNICIAN'],
        })
        .expect(201);

      activationToken = inviteRes.body.activationToken;
    });

    it('activates account with valid token and password, then allows login', async () => {
      const newPassword = 'New#Password123';

      const activateRes = await http()
        .post('/users/activate')
        .send({
          token: activationToken,
          password: newPassword,
        })
        .expect(200);

      expect(activateRes.body).toMatchObject({
        tokenType: 'Bearer',
        user: {
          email: invitedEmail,
          status: 'ACTIVE',
        },
      });
      expect(activateRes.body.accessToken).toBeTruthy();

      // Verify login with newly set password works
      const loginRes = await http()
        .post('/auth/login')
        .send({
          tenantCode: 'TENANT-A',
          email: invitedEmail,
          password: newPassword,
        })
        .expect(200);

      expect(loginRes.body.user.email).toBe(invitedEmail);
      expect(loginRes.body.user.status).toBe('ACTIVE');
    });

    it('rejects reuse of activation token', async () => {
      await http()
        .post('/users/activate')
        .send({
          token: activationToken,
          password: 'New#Password123',
        })
        .expect(200);

      const res = await http()
        .post('/users/activate')
        .send({
          token: activationToken,
          password: 'Another#Password456',
        })
        .expect(422);

      expect(res.body.code).toBe('INVALID_ACTIVATION_TOKEN');
    });

    it('consumes an activation token only once under concurrent requests', async () => {
      const attempts = await Promise.all(
        Array.from({ length: 2 }, () =>
          http().post('/users/activate').send({
            token: activationToken,
            password: 'New#Password123',
          }),
        ),
      );
      expect(attempts.map((attempt) => attempt.status).sort()).toEqual([
        200, 422,
      ]);
    });

    it('rejects invalid or malformed activation token', async () => {
      const res = await http()
        .post('/users/activate')
        .send({
          token: 'invalid-nonexistent-token-1234567890',
          password: 'New#Password123',
        })
        .expect(422);

      expect(res.body.code).toBe('INVALID_ACTIVATION_TOKEN');
    });

    it('rejects weak password on activation', async () => {
      await http()
        .post('/users/activate')
        .send({
          token: activationToken,
          password: 'weak',
        })
        .expect(400);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 3. Assign Roles
  // ─────────────────────────────────────────────────────────────────────────
  describe('PATCH /users/:id/roles', () => {
    let staffUserId: string;
    let customerUserId: string;

    beforeEach(async () => {
      staffUserId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'staff1@tenant-a.com',
        password: PASSWORD,
        roles: ['TECHNICIAN'],
      });

      customerUserId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'CUSTOMER',
        email: 'customer1@client.com',
        password: PASSWORD,
        roles: ['CUSTOMER_USER'],
      });
    });

    it('Tenant Admin assigns valid roles to a staff user', async () => {
      const res = await http()
        .patch(`/users/${staffUserId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: ['SERVICE_MANAGER', 'TECHNICIAN'] })
        .expect(200);

      expect(res.body.roles.sort()).toEqual(['SERVICE_MANAGER', 'TECHNICIAN']);

      // Check DB
      const userRoles = await prisma.userRole.findMany({
        where: { userId: staffUserId },
        include: { role: true },
      });
      const codes = userRoles.map((r) => r.role.code).sort();
      expect(codes).toEqual(['SERVICE_MANAGER', 'TECHNICIAN']);
    });

    it('rejects assigning the retired Dispatcher role to a new holder', async () => {
      const result = await http()
        .patch(`/users/${staffUserId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: ['DISPATCHER'] })
        .expect(403);
      expect(result.body.code).toBe('ROLE_RETIRED');
    });

    it('Tenant Admin assigns CUSTOMER_ADMIN to a CUSTOMER account', async () => {
      const res = await http()
        .patch(`/users/${customerUserId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: ['CUSTOMER_ADMIN'] })
        .expect(200);

      expect(res.body.roles).toEqual(['CUSTOMER_ADMIN']);
    });

    it('Tenant Admin cannot remove TENANT_ADMIN from another admin', async () => {
      const anotherAdminId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'other.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['TENANT_ADMIN'],
      });
      await http()
        .patch(`/users/${anotherAdminId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: [] })
        .expect(403);
    });

    it('Customer Admin cannot manage a staff account', async () => {
      await http()
        .patch(`/users/${staffUserId}/roles`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({ roles: ['SERVICE_MANAGER'] })
        .expect(404);
    });

    it('Customer Admin can assign CUSTOMER_USER only within its own customer', async () => {
      await prisma.userCustomerLink.create({
        data: {
          userId: customerUserId,
          tenantId: tenantA,
          customerId: CUSTOMER_A,
          membershipId: '00000000-0000-4000-8000-000000000202',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      await http()
        .patch(`/users/${customerUserId}/roles`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({ roles: ['CUSTOMER_USER'] })
        .expect(200);
      await http()
        .patch(`/users/${customerUserId}/roles`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({ roles: ['CUSTOMER_ADMIN'] })
        .expect(403);
    });

    it('Customer Admin gets 404 for a user linked to another customer', async () => {
      await prisma.userCustomerLink.create({
        data: {
          userId: customerUserId,
          tenantId: tenantA,
          customerId: CUSTOMER_OTHER,
          membershipId: '00000000-0000-4000-8000-000000000203',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      await http()
        .patch(`/users/${customerUserId}/roles`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({ roles: ['CUSTOMER_USER'] })
        .expect(404);
    });

    it('rejects role assignment when role userType does not match user', async () => {
      const res = await http()
        .patch(`/users/${customerUserId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: ['TECHNICIAN'] })
        .expect(400);

      expect(res.body.code).toBe('ROLE_USER_TYPE_MISMATCH');
    });

    it('returns 404 when target user is in another tenant', async () => {
      await http()
        .patch(`/users/${staffUserId}/roles`)
        .set('Authorization', `Bearer ${tenantAdminTokenB}`)
        .send({ roles: ['DISPATCHER'] })
        .expect(404);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 4. Lock & Unlock Account (Status)
  // ─────────────────────────────────────────────────────────────────────────
  describe('POST /users/:id/status', () => {
    let staffUserId: string;

    beforeEach(async () => {
      staffUserId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'lockable@tenant-a.com',
        password: PASSWORD,
        status: 'ACTIVE',
      });
    });

    it('locks user (ACTIVE -> SUSPENDED), revoking active sessions, then unlocks', async () => {
      // 1. Log in to create an active session
      const login1 = await http()
        .post('/auth/login')
        .send({
          tenantCode: 'TENANT-A',
          email: 'lockable@tenant-a.com',
          password: PASSWORD,
        })
        .expect(200);

      // Verify active session exists
      const sessionBefore = await prisma.authSession.findFirst({
        where: { userId: staffUserId, revokedAt: null },
      });
      expect(sessionBefore).not.toBeNull();

      // 2. Lock the user
      const lockRes = await http()
        .post(`/users/${staffUserId}/status`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'SUSPENDED' })
        .expect(200);

      expect(lockRes.body.status).toBe('SUSPENDED');

      // Verify session was revoked
      const sessionAfter = await prisma.authSession.findFirst({
        where: { userId: staffUserId, revokedAt: null },
      });
      expect(sessionAfter).toBeNull();

      // 3. User cannot log in while SUSPENDED
      const loginBlocked = await http()
        .post('/auth/login')
        .send({
          tenantCode: 'TENANT-A',
          email: 'lockable@tenant-a.com',
          password: PASSWORD,
        })
        .expect(403);

      expect(loginBlocked.body.code).toBe('ACCOUNT_NOT_ACTIVE');

      // 4. Token refresh also fails
      await http()
        .post('/auth/refresh')
        .send({ refreshToken: login1.body.refreshToken })
        .expect(401);

      // 5. Unlock the user
      const unlockRes = await http()
        .post(`/users/${staffUserId}/status`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'ACTIVE' })
        .expect(200);

      expect(unlockRes.body.status).toBe('ACTIVE');

      // 6. User can log in again
      await http()
        .post('/auth/login')
        .send({
          tenantCode: 'TENANT-A',
          email: 'lockable@tenant-a.com',
          password: PASSWORD,
        })
        .expect(200);
    });

    it('rejects invalid status transitions', async () => {
      // Trying to transition ACTIVE to ACTIVE (not in allowed map)
      await http()
        .post(`/users/${staffUserId}/status`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'ACTIVE' })
        .expect(400);
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 5. List Users of Tenant
  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /users', () => {
    beforeEach(async () => {
      await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'tech_a@tenant-a.com',
        password: PASSWORD,
        roles: ['TECHNICIAN'],
      });
      await createUser(prisma, {
        tenantId: tenantB,
        userType: 'TENANT_STAFF',
        email: 'tech_b@tenant-b.com',
        password: PASSWORD,
        roles: ['TECHNICIAN'],
      });
    });

    it('returns only users belonging to the caller tenant', async () => {
      const res = await http()
        .get('/users')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .expect(200);

      expect(res.body.items).toBeInstanceOf(Array);
      const emails = res.body.items.map((u: { email: string }) => u.email);
      expect(emails).toContain('admin@tenant-a.com');
      expect(emails).toContain('tech_a@tenant-a.com');
      expect(emails).not.toContain('tech_b@tenant-b.com');
    });

    it('filters users by role', async () => {
      const res = await http()
        .get('/users?role=TECHNICIAN')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .expect(200);

      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      for (const item of res.body.items) {
        expect(item.roles).toContain('TECHNICIAN');
      }
    });

    it('Customer Admin lists only users linked to its own customer', async () => {
      const ownUserId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'CUSTOMER',
        email: 'own.customer@tenant-a.com',
        password: PASSWORD,
        roles: ['CUSTOMER_USER'],
      });
      await prisma.userCustomerLink.create({
        data: {
          userId: ownUserId,
          tenantId: tenantA,
          customerId: CUSTOMER_A,
          membershipId: '00000000-0000-4000-8000-000000000204',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      const res = await http()
        .get('/users')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(200);
      const emails = res.body.items.map(
        (item: { email: string }) => item.email,
      );
      expect(emails).toContain('own.customer@tenant-a.com');
      expect(emails).not.toContain('tech_a@tenant-a.com');
      expect(emails).not.toContain('tech_b@tenant-b.com');
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 6. Internal Users API (Service-to-Service)
  // ─────────────────────────────────────────────────────────────────────────
  describe('Internal Users API', () => {
    let techId: string;

    beforeEach(async () => {
      techId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        email: 'assigned.tech@tenant-a.com',
        password: PASSWORD,
        roles: ['TECHNICIAN'],
        status: 'ACTIVE',
      });
    });

    it('GET /internal/users/:id returns user snapshot for same tenant', async () => {
      const res = await http()
        .get(`/internal/users/${techId}`)
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .expect(200);

      expect(res.body).toEqual({
        id: techId,
        tenantId: tenantA,
        userType: 'TENANT_STAFF',
        status: 'ACTIVE',
        roles: ['TECHNICIAN'],
        email: 'assigned.tech@tenant-a.com',
        fullName: 'assigned.tech',
      });
    });

    it('GET /internal/users/:id can be called by another role (e.g. Technician or Dispatcher token)', async () => {
      const res = await http()
        .get(`/internal/users/${techId}`)
        .set('Authorization', `Bearer ${techTokenA}`)
        .expect(200);

      expect(res.body.id).toBe(techId);
    });

    it('GET /internal/users/:id returns 404 if user is in another tenant', async () => {
      await http()
        .get(`/internal/users/${techId}`)
        .set('Authorization', `Bearer ${tenantAdminTokenB}`)
        .expect(404);
    });

    it('does not expose staff or list users to Customer Admin', async () => {
      await http()
        .get(`/internal/users/${techId}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);
      await http()
        .get('/internal/users?role=TECHNICIAN')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(403);
    });

    it('lets Customer Admin manage only its own invited or linked Customer Users', async () => {
      const invited = await http()
        .post('/users')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .send({
          email: 'invited.by.customer@tenant-a.com',
          fullName: 'Invited Customer User',
          userType: 'CUSTOMER',
          roles: ['CUSTOMER_USER'],
        })
        .expect(201);
      const id: string = invited.body.user.id;
      await http()
        .get(`/users/${id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(200);
      await http()
        .get(`/internal/users/${id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(200);
      const list = await http()
        .get('/users?q=invited.by.customer')
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(200);
      expect(list.body.items.map((item: { id: string }) => item.id)).toContain(
        id,
      );

      const peerAdminId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'CUSTOMER',
        email: 'peer.customer.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['CUSTOMER_ADMIN'],
      });
      await prisma.userCustomerLink.create({
        data: {
          userId: peerAdminId,
          tenantId: tenantA,
          customerId: CUSTOMER_A,
          membershipId: '00000000-0000-4000-8000-000000000207',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      const peerToken = signTestAccessToken({
        role: 'CUSTOMER_ADMIN',
        tenantId: tenantA,
        customerId: CUSTOMER_A,
        userId: peerAdminId,
      });
      const peerInvite = await http()
        .post('/users')
        .set('Authorization', `Bearer ${peerToken}`)
        .send({
          email: 'peer.invitee@tenant-a.com',
          fullName: 'Peer Invitee',
          userType: 'CUSTOMER',
          roles: ['CUSTOMER_USER'],
        })
        .expect(201);
      await http()
        .get(`/users/${peerInvite.body.user.id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);
      await http()
        .get(`/internal/users/${peerInvite.body.user.id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);
      await http()
        .get(`/users/${peerAdminId}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);

      const otherAdminId = await createUser(prisma, {
        tenantId: tenantA,
        userType: 'CUSTOMER',
        email: 'other.customer.admin@tenant-a.com',
        password: PASSWORD,
        roles: ['CUSTOMER_ADMIN'],
      });
      await prisma.userCustomerLink.create({
        data: {
          userId: otherAdminId,
          tenantId: tenantA,
          customerId: CUSTOMER_OTHER,
          membershipId: '00000000-0000-4000-8000-000000000205',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      const otherToken = signTestAccessToken({
        role: 'CUSTOMER_ADMIN',
        tenantId: tenantA,
        customerId: CUSTOMER_OTHER,
        userId: otherAdminId,
      });
      await http()
        .get(`/internal/users/${id}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(404);

      await prisma.userCustomerLink.create({
        data: {
          userId: id,
          tenantId: tenantA,
          customerId: CUSTOMER_A,
          membershipId: '00000000-0000-4000-8000-000000000206',
          status: 'ACTIVE',
          sourceChangedAt: new Date(),
        },
      });
      await http()
        .get(`/internal/users/${id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(200);
      await prisma.userCustomerLink.update({
        where: { userId: id },
        data: { customerId: CUSTOMER_OTHER },
      });
      await http()
        .get(`/internal/users/${id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);
      await http()
        .get(`/users/${id}`)
        .set('Authorization', `Bearer ${customerAdminTokenA}`)
        .expect(404);
    });

    it('validates UUID path parameters', async () => {
      for (const path of ['/users/not-a-uuid', '/internal/users/not-a-uuid']) {
        await http()
          .get(path)
          .set('Authorization', `Bearer ${tenantAdminTokenA}`)
          .expect(400);
      }
      await http()
        .patch('/users/not-a-uuid/roles')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ roles: [] })
        .expect(400);
      await http()
        .post('/users/not-a-uuid/status')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .send({ status: 'SUSPENDED' })
        .expect(400);
      await http()
        .post('/platform/tenants/not-a-uuid/admins')
        .set('Authorization', `Bearer ${platformAdminToken}`)
        .send({ email: 'bad@tenant-a.com', fullName: 'Bad' })
        .expect(400);
    });

    it('GET /internal/users?role=TECHNICIAN&status=ACTIVE returns list in tenant', async () => {
      const res = await http()
        .get('/internal/users?role=TECHNICIAN&status=ACTIVE')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .expect(200);

      expect(res.body.items).toBeInstanceOf(Array);
      expect(res.body.items.length).toBeGreaterThanOrEqual(1);
      const found = res.body.items.find((u: { id: string }) => u.id === techId);
      expect(found).toEqual({
        id: techId,
        email: 'assigned.tech@tenant-a.com',
        fullName: 'assigned.tech',
        roles: ['TECHNICIAN'],
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────────────
  // 7. Roles catalog endpoint
  // ─────────────────────────────────────────────────────────────────────────
  describe('GET /roles', () => {
    it('returns fixed role catalog', async () => {
      const res = await http()
        .get('/roles')
        .set('Authorization', `Bearer ${tenantAdminTokenA}`)
        .expect(200);

      expect(res.body.items).toBeInstanceOf(Array);
      expect(res.body.items.length).toBeGreaterThan(0);
      const codes = res.body.items.map((r: { code: string }) => r.code);
      expect(codes).toContain('TECHNICIAN');
      expect(codes).toContain('CUSTOMER_USER');
      expect(codes).toContain('TENANT_ADMIN');
    });
  });
});
