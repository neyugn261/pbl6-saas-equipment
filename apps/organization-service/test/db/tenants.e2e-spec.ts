import { INestApplication } from '@nestjs/common';
import {
  type EventEnvelope,
  OutboxRelay,
  parseEnvelope,
} from '@pbl6/event-contracts';
import { App } from 'supertest/types';
import request from 'supertest';
import { DEMO_PLATFORM_ADMIN, DEMO_TENANT, seedDemoData } from '../../prisma/seed/demo-data';
const { administration } = require('../../../../scripts/demo/catalog.cjs');
import { PRODUCER } from '../../src/events/outbox-publisher';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  api,
  bearer,
  createTenant,
  createTestApp,
  resetDatabase,
} from './support/test-app';

describe('Tenants and outbox (e2e, organization_test_db)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const platform = () => api(app, bearer('PLATFORM_ADMIN'));
  const outbox = () =>
    prisma.outboxEvent.findMany({ orderBy: { occurredAt: 'asc' } });

  it('keeps customer details tenant-scoped and retires the platform directory', async () => {
    const tenant = await createTenant(prisma, 'DIRECTORY-A');
    const otherTenant = await createTenant(prisma, 'DIRECTORY-B');
    const customer = await prisma.customer.create({ data: { tenantId: tenant, code: 'C-A', name: 'Customer Alpha' } });
    const foreign = await prisma.customer.create({ data: { tenantId: otherTenant, code: 'C-B', name: 'Customer Beta' } });
    await prisma.customer.create({ data: { tenantId: tenant, code: 'C-DELETED', name: 'Deleted', deletedAt: new Date() } });
    await prisma.customer.create({ data: { tenantId: tenant, code: 'C-INACTIVE', name: 'Inactive', status: 'INACTIVE' } });
    const path = `/tenants/${tenant}/customers`;
    const manager = api(app, bearer('SERVICE_MANAGER', tenant));
    const all = await manager.get('/customers').expect(200);
    expect(all.body.total).toBe(2);
    expect(all.body.items.some((row: { id: string }) => row.id === foreign.id)).toBe(false);
    const filtered = await manager.get('/customers?q=Alpha&pageSize=1').expect(200);
    expect(filtered.body.total).toBe(1);
    expect(filtered.body.items[0].id).toBe(customer.id);
    await manager.get(`/customers/${customer.id}`).expect(200);
    await manager.get(`/customers/${foreign.id}`).expect(404);
    await platform().get(path).expect(404);
    await platform().get(`${path}/${customer.id}`).expect(404);
    await platform().get(`${path}/${foreign.id}`).expect(404);
    await platform().get('/tenants/00000000-0000-4000-8000-000000000999/customers').expect(404);
    await request(app.getHttpServer()).get(path).expect(404);
    for (const role of ['TENANT_ADMIN', 'SERVICE_MANAGER', 'CUSTOMER_ADMIN', 'CUSTOMER_USER'] as const) {
      const caller = api(app, bearer(role, tenant, role.startsWith('CUSTOMER') ? customer.id : undefined));
      await caller.get(path).expect(404);
      await caller.get(`${path}/${customer.id}`).expect(404);
    }
  });

  beforeAll(async () => {
    ({ app, prisma } = await createTestApp());
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
  });

  it('creates a tenant and writes TenantCreated in the same transaction', async () => {
    const res = await platform()
      .post('/tenants', { code: 'ACME', name: 'Acme Equipment' })
      .set('x-correlation-id', 'it-tenant-1')
      .expect(201);
    expect(res.body).toMatchObject({ code: 'ACME', name: 'Acme Equipment', status: 'ACTIVE', plan: 'BASIC' });

    const events = await outbox();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      tenantId: res.body.id,
      aggregateType: 'Tenant',
      aggregateId: res.body.id,
      eventType: 'TenantCreated',
      eventVersion: 1,
      status: 'PENDING',
      payload: {
        data: { tenantId: res.body.id, code: 'ACME', name: 'Acme Equipment', status: 'ACTIVE' },
        meta: { correlationId: 'it-tenant-1' },
      },
    });
  });

  it('writes no event when the tenant is not created', async () => {
    await platform().post('/tenants', { code: 'ACME', name: 'Acme' }).expect(201);
    const dup = await platform().post('/tenants', { code: 'ACME', name: 'Again' }).expect(409);
    expect(dup.body.code).toBe('UNIQUE_VIOLATION');
    await platform().post('/tenants', { code: 'acme corp', name: 'x' }).expect(400);
    expect(await outbox()).toHaveLength(1);
  });

  it('changes the status with TenantStatusChanged and refuses a no-op change', async () => {
    const tenant = (await platform().post('/tenants', { code: 'ACME', name: 'Acme' }).expect(201)).body;
    const res = await platform()
      .post(`/tenants/${tenant.id}/status`, { status: 'SUSPENDED', reason: 'Unpaid' })
      .expect(200);
    expect(res.body.status).toBe('SUSPENDED');

    const same = await platform().post(`/tenants/${tenant.id}/status`, { status: 'SUSPENDED', reason: 'Still unpaid' }).expect(409);
    expect(same.body.code).toBe('INVALID_STATE_TRANSITION');

    const events = await outbox();
    expect(events.map((e) => e.eventType)).toEqual(['TenantCreated', 'TenantStatusChanged']);
    expect(events[1].payload).toMatchObject({
      data: { tenantId: tenant.id, code: 'ACME', status: 'SUSPENDED', previousStatus: 'ACTIVE' },
    });
  });

  it('lists, reads and renames tenants but never changes the code', async () => {
    const tenant = (await platform().post('/tenants', { code: 'ACME', name: 'Acme' }).expect(201)).body;
    await platform().post('/tenants', { code: 'BETA', name: 'Beta' }).expect(201);

    const list = await platform().get('/tenants?q=acm').expect(200);
    expect(list.body).toMatchObject({ total: 1, items: [{ code: 'ACME' }] });
    const renamed = await platform().patch(`/tenants/${tenant.id}`, { name: 'Acme JSC', plan: 'PRO' }).expect(200);
    expect(renamed.body).toMatchObject({ code: 'ACME', name: 'Acme JSC', plan: 'PRO' });
    await platform().patch(`/tenants/${tenant.id}`, { code: 'NEW' }).expect(400);
    await platform().get('/tenants/00000000-0000-4000-8000-000000000999').expect(404);
  });

  it('is reserved to the Platform Admin', async () => {
    const tenantId = await createTenant(prisma, 'ACME');
    await api(app, bearer('TENANT_ADMIN', tenantId)).get('/tenants').expect(403);
    await api(app, bearer('TENANT_ADMIN', tenantId)).post('/tenants', { code: 'X1', name: 'x' }).expect(403);
    await api(app, bearer('TENANT_ADMIN', tenantId)).get(`/tenants/${tenantId}`).expect(403);
  });

  it('retains legal profiles and versions confidential contracts', async () => {
    const tenantId = await createTenant(prisma, 'ACME');
    const otherId = await createTenant(prisma, 'OTHER');
    const profile = {
      legalName: 'Acme JSC', taxCode: '001122', address: 'Da Nang',
      email: 'contact@example.com', phone: '0123456789', contactName: 'Jane',
    };
    await platform().patch(`/tenants/${tenantId}`, profile).expect(200);
    expect((await platform().get(`/tenants/${tenantId}`).expect(200)).body).toMatchObject(profile);
    const contractPath = `/tenants/${tenantId}/contracts`;
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });
    const terms = {
      platformRepresentative: 'Platform Admin', vendorRepresentative: 'Jane',
      signedOn: today, startsOn: today, endsOn: today, plan: 'PRO', scope: 'Maintenance',
    };
    const creation = request(app.getHttpServer()).post(contractPath)
      .set('authorization', bearer('PLATFORM_ADMIN')).field('number', 'HD-001');
    for (const [key, value] of Object.entries(terms)) creation.field(key, value);
    const first = await creation.attach('file', Buffer.from('%PDF-1.4\n'), 'contract.pdf').expect(201);
    const id = first.body.id;
    const download = await platform().get(`${contractPath}/${id}/attachment`).expect(200);
    expect(download.headers['content-type']).toMatch('application/pdf');
    await platform().get(`/tenants/${otherId}/contracts/${id}/attachment`).expect(404);
    await api(app, bearer('TENANT_ADMIN', tenantId)).get(`${contractPath}/${id}/attachment`).expect(403);
    expect((await platform().get('/tenant-contracts?status=EXPIRING').expect(200)).body.total).toBe(1);
    const endsOn = new Date(Date.parse(today) + 60 * 86_400_000).toISOString().slice(0, 10);
    const renewed = await platform().post(`${contractPath}/${id}/renew`, {
      ...terms, endsOn, reason: 'Renewal signed',
    }).expect(201);
    await platform().post(`${contractPath}/${id}/renew`, { ...terms, endsOn, reason: 'Stale version' }).expect(409);
    expect((await platform().get(`${contractPath}/${id}/history`).expect(200)).body).toMatchObject([
      { revision: 2, id: renewed.body.id, reason: 'Renewal signed', attachment: { name: 'contract.pdf' } },
      { revision: 1, id, current: false },
    ]);
    await platform().post(`${contractPath}/${renewed.body.id}/terminate`, { reason: 'Agreement ended' }).expect(201);
    expect((await platform().get('/tenant-contracts?status=TERMINATED').expect(200)).body.total).toBe(1);
    expect((await platform().get(`/tenants/${tenantId}`).expect(200)).body.status).toBe('ACTIVE');
  });

  it('preserves imported locations, edited parents and extra contacts on reseed', async () => {
    await seedDemoData(prisma, new Map());
    const tenantId = DEMO_TENANT.id;
    const building = await prisma.location.findFirstOrThrow({ where: { tenantId, type: 'BUILDING' } });
    const site = await prisma.customerSite.findUniqueOrThrow({ where: { id: building.customerSiteId } });
    const parent = await prisma.location.update({ where: { id: building.id }, data: { code: 'EDITED' } });
    const room = await prisma.location.create({ data: {
      tenantId, customerSiteId: site.id, parentId: parent.id, type: 'ROOM', name: 'Phòng bổ sung', code: 'EXTRA',
    } });
    const contact = await prisma.customerContact.create({ data: {
      tenantId, customerId: site.customerId, customerSiteId: site.id, name: 'Liên hệ bổ sung',
    } });
    await seedDemoData(prisma, new Map());
    for (const row of [parent, room])
      expect(await prisma.location.findUnique({ where: { id: row.id } })).toEqual(row);
    expect(await prisma.customerContact.findUnique({ where: { id: contact.id } })).toEqual(contact);
  });

  it('seeds the demo contract once and preserves changes during later seeds', async () => {
    const actor = '00000000-0000-4000-8000-000000000777';
    const users = new Map([[DEMO_PLATFORM_ADMIN.email, actor]]);
    await seedDemoData(prisma, users);
    const first = await prisma.tenantContract.findFirstOrThrow({ where: { tenantId: DEMO_TENANT.id } });
    expect(first).toMatchObject({ number: 'PBL6-DEMO-MP', revision: 1, recordedBy: actor });
    const vendorPath = `/tenants/${administration.vendor.id}`;
    expect((await platform().get(vendorPath).expect(200)).body).toMatchObject({
      code: 'TD-TECH', taxCode: administration.vendor.taxCode, contactName: administration.vendor.contactName,
    });
    const expiring = await platform().get(`${vendorPath}/contracts?status=EXPIRING`).expect(200);
    const renewed = expiring.body.items[0];
    expect(renewed).toMatchObject({ number: 'TD-001', revision: 2 });
    await platform().get(`${vendorPath}/contracts/${renewed.id}/attachment`).expect(200);
    await prisma.tenantContract.update({ where: { id: first.id }, data: { scope: 'Updated scope' } });
    await prisma.tenantContract.update({ where: { id: renewed.id }, data: { support: 'Updated support' } });
    await seedDemoData(prisma, users);
    expect(await prisma.tenantContract.findMany({ where: { tenantId: DEMO_TENANT.id } }))
      .toMatchObject([{ id: first.id, scope: 'Updated scope' }]);
    expect(await prisma.tenantContract.count({ where: { tenantId: administration.vendor.id } })).toBe(6);
    expect(await prisma.tenantContract.findUnique({ where: { id: renewed.id } }))
      .toMatchObject({ support: 'Updated support' });
  });

  it('publishes pending rows through the outbox relay as valid envelopes', async () => {
    await platform().post('/tenants', { code: 'ACME', name: 'Acme' }).expect(201);
    const published: EventEnvelope[] = [];
    const relay = new OutboxRelay({
      db: prisma,
      publisher: { publish: async (envelope) => void published.push(envelope) },
      producer: PRODUCER,
    });

    await expect(relay.runOnce()).resolves.toMatchObject({ published: 1, failed: 0 });
    expect(published).toHaveLength(1);
    // What a consumer does with the broker message: parse and check it against the catalog.
    expect(() => parseEnvelope(JSON.stringify(published[0]))).not.toThrow();
    expect(published[0]).toMatchObject({ eventType: 'TenantCreated', producer: 'organization-service' });
    expect((await outbox())[0].status).toBe('PUBLISHED');
    await expect(relay.runOnce()).resolves.toMatchObject({ published: 0 });
  });
});
