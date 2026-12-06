import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { BranchAccessClient } from '@pbl6/auth';
import { fixtureBranchContext, signTestAccessToken } from '@pbl6/testing';
import { configureApp } from '@pbl6/service-kit';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EventsService } from '../src/events/events.service';
import { ORGANIZATION_CLIENT } from '../src/organization/organization-client';
import { HandoverAuthorization } from '../src/handovers/handover-authorization';
import {
  maintenanceCommitment,
  sellerTerms,
} from '../src/registrations/seller-terms';

describe('H4–H7 seller intake HTTP and owning PostgreSQL; explicit upstream API fixtures', () => {
  const tenantId = randomUUID(),
    customerId = randomUUID(),
    otherCustomer = randomUUID(),
    siteId = randomUUID(),
    actorId = randomUUID(),
    recipientId = randomUUID();
  const staff = signTestAccessToken({
    role: ['TENANT_ADMIN', 'SERVICE_MANAGER'],
    tenantId,
    userId: actorId,
  });
  const customer = signTestAccessToken({
    role: 'CUSTOMER_ADMIN',
    tenantId,
    customerId,
    userId: recipientId,
  });
  const outsider = signTestAccessToken({
    role: 'CUSTOMER_ADMIN',
    tenantId,
    customerId: otherCustomer,
  });
  const foreign = signTestAccessToken({
    role: 'TENANT_ADMIN',
    tenantId: randomUUID(),
  });
  let app: INestApplication,
    upstream: Server,
    db: PrismaService,
    modelId: string,
    ready = false;
  let recipientStatus = 'ACTIVE',
    membershipStatus = 'ACTIVE',
    contactEmail: string | null = null,
    upstreamFailure = false;
  const header = (token = staff) => ({ authorization: `Bearer ${token}` });
  beforeAll(async () => {
    upstream = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (upstreamFailure) {
        res.statusCode = 503;
        res.end(
          JSON.stringify({ message: 'Invitation directory unavailable' }),
        );
        return;
      }
      const path = new URL(req.url!, 'http://fixture.test').pathname;
      const value = path === '/lookups/batch'
        ? {
            customers: [{ id: customerId, code: 'BUYER' }],
            sites: [{ id: siteId, customerCode: 'BUYER', code: 'SITE' }],
            locations: [],
          }
        : path.endsWith('/memberships')
        ? ready
          ? [{ userId: recipientId, status: membershipStatus }]
          : []
        : path.endsWith('/contacts')
          ? contactEmail
            ? [{ email: contactEmail }]
            : []
          : path === '/internal/users'
            ? {
                items:
                  contactEmail &&
                  new URL(req.url!, 'http://fixture.test').searchParams.get(
                    'status',
                  ) === recipientStatus
                    ? [{ id: recipientId, email: contactEmail }]
                    : [],
                total: contactEmail ? 1 : 0,
              }
            : path.startsWith('/internal/users/')
              ? {
                  id: recipientId,
                  tenantId,
                  userType: 'CUSTOMER',
                  status: recipientStatus,
                  roles: ['CUSTOMER_ADMIN'],
                }
              : {
                  id: siteId,
                  name: 'Frozen site',
                  address: 'Frozen address',
                  status: 'ACTIVE',
                };
      res.end(JSON.stringify(value));
    });
    await new Promise<void>((resolve) =>
      upstream.listen(0, '127.0.0.1', resolve),
    );
    const address = upstream.address();
    if (!address || typeof address === 'string')
      throw Error('Fixture server not running');
    const url = `http://127.0.0.1:${address.port}`;
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(
        new ConfigService({
          ...process.env,
          ORGANIZATION_SERVICE_URL: url,
          IDENTITY_SERVICE_URL: url,
        }),
      )
      .overrideProvider(EventsService)
      .useValue({})
      .overrideProvider(BranchAccessClient)
      .useValue(fixtureBranchContext())
      .overrideProvider(HandoverAuthorization)
      .useValue({ check: async () => undefined })
      .overrideProvider(ORGANIZATION_CLIENT)
      .useValue({
        getCustomer: async (id: string, p: { tenantId: string }) =>
          p.tenantId === tenantId &&
          [customerId, otherCustomer].some((c) => c === id)
            ? { id, name: 'Buyer', status: 'ACTIVE' }
            : null,
        getSite: async (
          c: string,
          s: string,
          _l: unknown,
          p: { tenantId: string },
        ) =>
          p.tenantId === tenantId && c === customerId && s === siteId
            ? {
                customerId: c,
                siteId: s,
                siteStatus: 'ACTIVE',
                locationId: null,
              }
            : null,
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    db = app.get(PrismaService);
    modelId = (
      await db.equipmentModel.create({
        data: {
          tenantId,
          manufacturer: 'H4 fixture',
          modelCode: randomUUID(),
          name: 'Shared model',
        },
      })
    ).id;
  });
  beforeEach(() => {
    recipientStatus = 'ACTIVE';
    membershipStatus = 'ACTIVE';
    contactEmail = null;
    upstreamFailure = false;
  });
  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve) => upstream?.close(() => resolve()));
  });
  const terms = (w = 'YES', m = 'UNKNOWN') => ({
    source: 'SELLER_WORKBOOK',
    documentNo: 'SIGNED-42',
    documentDate: '2026-11-01',
    deliveryEvidence: 'Signed paper checked',
    warranty: { status: w, snapshot: { scope: 'Private terms per serial' } },
    maintenance: {
      status: m,
      snapshot:
        m === 'YES'
          ? {
              maintenanceCount: '2',
              fixedDates: '2026-12-01;2027-01-01',
              effectiveDate: '2026-11-01',
            }
          : {},
    },
  });
  async function fixture(
    method = 'STORE',
    w = 'YES',
    m = 'UNKNOWN',
    handoverDate: string | null = '2026-11-01',
    sourceDetails: Record<string, unknown> = {},
  ) {
    const payload = {
      deliveryMethod: method,
      serviceCommitment: { ...terms(w, m), ...sourceDetails },
      warranty:
        w === 'YES'
          ? {
              mode: 'CREATE',
              startDate: '2026-11-01',
              endDate: '2027-11-01',
              warrantyType: 'SELLER_COMMITMENT',
              terms: 'Serial-specific scope',
            }
          : w === 'NO'
            ? { mode: 'NONE', reason: 'Not included' }
            : { mode: 'UNCONFIRMED' },
      maintenance:
        m === 'NO'
          ? { mode: 'NONE', reason: 'Not included' }
          : { mode: 'UNCONFIRMED' },
      equipment: {
        mode: 'NEW',
        data: {
          modelId,
          customerId,
          customerSiteId: siteId,
          assetCode: randomUUID(),
          serialNumber: randomUUID(),
          ...(handoverDate ? { handoverDate } : {}),
        },
      },
    };
    const response = await request(app.getHttpServer())
      .post('/equipment-registrations')
      .set(header())
      .set('Idempotency-Key', randomUUID())
      .send(payload)
      .expect(201);
    return response.body;
  }
  const submit = (id: string, expectedVersion = 1, extra = {}) =>
    request(app.getHttpServer())
      .post(`/seller-intake/${id}/submit`)
      .set(header())
      .send({
        expectedVersion,
        reason: 'Verified original seller document',
        sellerName: 'Equipment vendor',
        ...extra,
      });
  it('previews a new hierarchy without writing, creates it once with two devices, and safely replays the upload', async () => {
    const code = randomUUID().slice(0, 8).toUpperCase();
    const modelCatalog = {
      manufacturerCode: `MFG-${code}`, manufacturerName: `Hãng ${code}`,
      categoryCode: `CAT-${code}`, categoryName: `Loại ${code}`,
      modelCode: `MODEL-${code}`, modelName: `Model ${code}`,
    };
    const catalog = await request(app.getHttpServer()).post('/bulk-handovers/catalog-preview').set(header())
      .send({ rows: [{ sourceRow: 2, modelCatalog }] }).expect(201);
    expect(catalog.body.rows[0]).toMatchObject({ valid: true, createManufacturer: true, createCategory: true, createModel: true });
    expect(await db.equipmentManufacturer.count({ where: { tenantId, code: modelCatalog.manufacturerCode } })).toBe(0);
    const rows = [2, 3].map(sourceRow => ({
      sourceRow, modelCatalog, assetCode: `${code}-${sourceRow}`, serialNumber: `00${sourceRow}`,
      serviceCommitment: { ...terms('NO', 'NO'), customerAdmin: { name: 'Đại diện mẫu', email: 'representative@example.test' } },
    }));
    const resolved = await request(app.getHttpServer()).post('/seller-intake/resolve-codes').set(header())
      .send({ rows: rows.map(row => ({ sourceRow: row.sourceRow, customerCode: 'BUYER', siteCode: 'SITE', data: row })) }).expect(201);
    expect(resolved.body.errors).toEqual([]);
    expect(resolved.body.rows[0]).toMatchObject({ modelCatalog, customerId, customerSiteId: siteId });
    const batch = { customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows: resolved.body.rows };
    const importKey = randomUUID();
    const imported = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', importKey).send(batch).expect(201);
    expect(imported.body.registrations).toHaveLength(2);
    expect(imported.body.registrations).toMatchObject([{ status: 'DRAFT' }, { status: 'DRAFT' }]);
    const queue = await request(app.getHttpServer()).get('/seller-intake')
      .query({ state: 'ACCOUNT_CANDIDATES', customerId, pageSize: 1 }).set(header()).expect(200);
    expect(queue.body.accountTasks).toEqual([expect.objectContaining({
      customerId, count: 2, customerAdmin: { name: 'Đại diện mẫu', email: 'representative@example.test' },
    })]);
    const models = await db.equipmentModel.findMany({ where: { tenantId, modelCode: modelCatalog.modelCode },
      include: { manufacturerRef: true, categoryRef: true, equipments: true, auditHistory: true } });
    expect(models).toHaveLength(1);
    expect(models[0]).toMatchObject({
      manufacturerRef: { code: modelCatalog.manufacturerCode }, categoryRef: { code: modelCatalog.categoryCode },
      auditHistory: [{ eventType: 'MODEL_CREATED' }],
    });
    expect(models[0].equipments).toHaveLength(2);
    const retry = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', importKey).send(batch).expect(201);
    expect(retry.body).toEqual(imported.body);
    const rerun = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send(batch).expect(201);
    expect(rerun.body.rows).toEqual(rows.map(row => expect.objectContaining({ row: row.sourceRow, classification: 'EXISTING' })));
    const alerts = await db.outboxEvent.findMany({ where: {
      eventType: 'CustomerRepresentativeRequested', tenantId, aggregateId: customerId,
    } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].payload).toMatchObject({ data: { customerId, assetCode: rows[0].assetCode } });
    expect((alerts[0].payload as { data: object }).data).not.toHaveProperty('customerAdmin');
    const otherTenant = await request(app.getHttpServer()).post('/bulk-handovers/catalog-preview').set(header(foreign))
      .send({ rows: [{ sourceRow: 2, modelCatalog }] }).expect(201);
    expect(otherTenant.body.rows[0]).toMatchObject({ valid: true, createManufacturer: true, createCategory: true, createModel: true });
  });

  it('records delivered devices in both delivery modes, with warranty but without generating a handover', async () => {
    const code = randomUUID().slice(0, 8);
    const warranty = { mode: 'CREATE', startDate: '2026-11-01', endDate: '2027-11-01', warrantyType: 'SELLER_COMMITMENT', terms: 'Scope from seller' };
    const delivered = {
      modelId, handoverDate: '2026-11-01', warranty,
      serviceCommitment: { ...terms('YES', 'YES'), sellerHandoverStatus: 'DELIVERED' },
    };
    const pending = { modelId, assetCode: `${code}-pending`, serialNumber: `${code}-three`, serviceCommitment: { ...terms('UNKNOWN', 'UNKNOWN'), sellerHandoverStatus: 'PENDING' } };
    const rows = [
      { ...delivered, assetCode: `${code}-store`, serialNumber: `${code}-one`, deliveryMethod: 'STORE' },
      { ...delivered, assetCode: `${code}-site`, serialNumber: `${code}-two`, deliveryMethod: 'CUSTOMER_SITE' },
      pending,
    ];
    const batch = { customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows, allowPartial: true };
    const upload = () => request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send(batch).expect(201);
    const response = await upload();
    expect(response.body.rows.filter((row: { valid: boolean }) => !row.valid)).toEqual([]);
    expect(response.body).toMatchObject({ status: 'IMPORTED', registrations: [{status:'COMPLETED'}, {status:'COMPLETED'}, {status:'DRAFT'}] });
    const equipmentIds = response.body.registrations.map((row: { equipmentId: string }) => row.equipmentId);
    const records = await db.equipment.findMany({ where: { id: { in: equipmentIds } }, include: { warranties: true, registration: true } });
    for (const eq of records) {
      if (eq.assetCode === pending.assetCode) {
        expect(eq).toMatchObject({ status: 'OUT_OF_SERVICE', handoverDate: null, warranties: [] });
      } else {
        expect(eq).toMatchObject({ status: 'ACTIVE', handoverRequired: false, currentHandoverId: null,
          warranties: [{ policySnapshot: { schema: 'seller-warranty.v1', startDate: warranty.startDate } }],
          registration: { handoverId: null, sellerWorkflow: null, maintenancePlanId: null } });
      }
    }
    const detail = await request(app.getHttpServer()).get(`/equipment/${equipmentIds[1]}`).set(header()).expect(200);
    expect(detail.body.sellerImport).toMatchObject({ handoverStatus: 'DELIVERED', deliveryMethod: 'CUSTOMER_SITE', warrantyStatus: 'YES', maintenanceStatus: 'YES' });
    const listing = await request(app.getHttpServer()).get('/equipment').query({ q: code, deliveryMethod: 'CUSTOMER_SITE', sellerHandoverStatus: 'DELIVERED' }).set(header()).expect(200);
    expect(listing.body.items.map((eq: { id: string }) => eq.id)).toEqual([equipmentIds[1]]);
    const entitlements = await request(app.getHttpServer()).get(`/equipment/${equipmentIds[1]}/service-entitlements`).set(header()).expect(200);
    expect(entitlements.body).toMatchObject({ handoverDate: '2026-11-01', warrantyEndDate: '2027-11-01', status: 'COMPLETED' });
    const repeat = await upload();
    expect(repeat.body.registrations.map((row: { equipmentId: string }) => row.equipmentId)).toEqual(equipmentIds);
    expect(await db.warranty.count({ where: { equipmentId: { in: equipmentIds } } })).toBe(2);
    expect(await db.equipmentHandover.count({ where: { equipmentId: { in: equipmentIds } } })).toBe(0);
  });

  it('upgrades a pristine prior import when the identical legacy file is uploaded again', async () => {
    const draft = await fixture();
    const equipment = await db.equipment.findUniqueOrThrow({ where: { id: draft.equipmentId } });
    const response = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send({ customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows: [{
        modelId, assetCode: equipment.assetCode, serialNumber: equipment.serialNumber, handoverDate: '2026-11-01',
        serviceCommitment: draft.importedCommitment, warranty: draft.warranty, maintenance: draft.maintenance,
      }] }).expect(201);
    expect(response.body).toMatchObject({ status: 'IMPORTED', rows: [{ valid: true, classification: 'EXISTING' }], registrations: [{
      id: draft.id, equipmentId: equipment.id, status: 'COMPLETED', importedCommitment: { sellerHandoverStatus: 'DELIVERED' },
    }] });
    expect(await db.warranty.count({ where: { equipmentId: equipment.id } })).toBe(1);
  });

  it('rolls back newly created catalog entries if equipment registration fails for that row', async () => {
    const code = randomUUID().slice(0, 8).toUpperCase();
    const modelCatalog = {
      manufacturerCode: `MFG-${code}`, manufacturerName: 'Hãng khi nhập lỗi',
      categoryCode: `CAT-${code}`, categoryName: 'Loại khi nhập lỗi',
      modelCode: `MODEL-${code}`, modelName: 'Model khi nhập lỗi',
    };
    const result = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send({
        customerId, customerSiteId: siteId, deliveryMethod: 'STORE', allowPartial: true,
        rows: [{ sourceRow: 2, modelCatalog, assetCode: code, serialNumber: code, handoverDetails: {} }],
      }).expect(201);
    expect(result.body).toMatchObject({ status: 'PARTIAL', rows: [{ row: 2, valid: false }], registrations: [] });
    expect(await db.equipmentManufacturer.count({ where: { tenantId, code: modelCatalog.manufacturerCode } })).toBe(0);
    expect(await db.equipmentCategory.count({ where: { tenantId, code: modelCatalog.categoryCode } })).toBe(0);
    expect(await db.equipmentModel.count({ where: { tenantId, modelCode: modelCatalog.modelCode } })).toBe(0);
  });

  it('fills in a legacy model hierarchy without duplicating the model', async () => {
    const code = randomUUID().slice(0, 8).toUpperCase();
    const modelCatalog = {
      manufacturerCode: `MFG-${code}`, manufacturerName: `Hãng cũ ${code}`,
      categoryCode: `CAT-${code}`, categoryName: `Loại mới ${code}`,
      modelCode: `OLD-${code}`, modelName: `Model cũ ${code}`,
    };
    const previous = await db.equipmentModel.create({ data: {
      tenantId, manufacturer: modelCatalog.manufacturerName, modelCode: modelCatalog.modelCode, name: modelCatalog.modelName,
    } });
    const row = { sourceRow: 2, modelCatalog, assetCode: `LEGACY-${code}`, serialNumber: '00023' };
    const preview = await request(app.getHttpServer()).post('/bulk-handovers/catalog-preview').set(header())
      .send({ rows: [{ sourceRow: row.sourceRow, modelCatalog }] }).expect(201);
    expect(preview.body.rows[0]).toMatchObject({ modelId: previous.id, linkModel: true, createModel: false });
    await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send({ customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows: [row] }).expect(201);
    const current = await db.equipmentModel.findUniqueOrThrow({ where: { id: previous.id }, include: { manufacturerRef: true, categoryRef: true } });
    expect(current).toMatchObject({
      manufacturerRef: { code: modelCatalog.manufacturerCode }, categoryRef: { code: modelCatalog.categoryCode },
    });
    expect(await db.equipmentModel.count({ where: { tenantId, modelCode: modelCatalog.modelCode } })).toBe(1);
    expect(await db.equipmentModelHistory.count({ where: { tenantId, modelId: previous.id, eventType: 'MODEL_UPDATED' } })).toBe(1);
  });

  it('completes verified warranty while maintenance is unknown, without a Model policy or Maintenance write', async () => {
    const row = await fixture();
    const saved = await submit(row.id).expect(201);
    expect(saved.body.status).toBe('COMPLETED');
    const warranties = await db.warranty.findMany({
      where: { equipmentId: row.equipmentId },
    });
    expect(warranties).toHaveLength(1);
    expect(warranties[0].startDate.toISOString().slice(0, 10)).toBe(
      '2026-11-01',
    );
    expect(saved.body.sellerWorkflow.frozen.maintenance.planning).toBe(
      'NEEDS_RECONCILIATION',
    );
    await submit(row.id).expect(409);
    expect(
      await db.warranty.count({ where: { equipmentId: row.equipmentId } }),
    ).toBe(1);
    expect(
      await db.outboxEvent.count({
        where: {
          aggregateId: row.id,
          eventType: 'SellerEquipmentHandoverCompleted',
        },
      }),
    ).toBe(1);
  });
  it('accepts no-service, maintenance-only and both-service machines on the same Model and queues bounded dates for Maintenance', async () => {
    for (const [w, m] of [
      ['NO', 'NO'],
      ['NO', 'YES'],
      ['YES', 'YES'],
      ['UNKNOWN', 'NO'],
    ]) {
      const row = await fixture('STORE', w, m);
      const value = await submit(row.id).expect(201);
      expect(value.body.status).toBe('COMPLETED');
      expect(
        await db.warranty.count({ where: { equipmentId: row.equipmentId } }),
      ).toBe(w === 'YES' ? 1 : 0);
      if (m === 'YES')
        expect(value.body.sellerWorkflow.frozen.maintenance.fixedDates).toEqual(
          ['2026-12-01', '2027-01-01'],
        );
    }
    const queue = await request(app.getHttpServer())
      .get('/seller-intake?state=UNKNOWN_WARRANTY')
      .set(header())
      .expect(200);
    expect(queue.body.total).toBeGreaterThan(0);
  });
  it('verifies signed CUSTOMER_SITE evidence and keeps a verifier audit instead of requiring a Model template', async () => {
    const customerAdmin = { name: 'Nguyễn An', email: 'admin@example.test' };
    const row = await fixture('CUSTOMER_SITE', 'YES', 'UNKNOWN', '2026-11-01', { sellerHandoverStatus: 'DELIVERED', customerAdmin });
    expect(row.importedCommitment).toMatchObject({ sellerHandoverStatus: 'DELIVERED', customerAdmin });
    const atCustomer = await request(app.getHttpServer()).get('/equipment-registrations?deliveryMethod=CUSTOMER_SITE')
      .set(header()).expect(200);
    expect(atCustomer.body.items).toContainEqual(expect.objectContaining({ id: row.id, deliveryMethod: 'CUSTOMER_SITE', status: 'DRAFT' }));
    const atStore = await request(app.getHttpServer()).get('/equipment-registrations?deliveryMethod=STORE')
      .set(header()).expect(200);
    expect(atStore.body.items).not.toContainEqual(expect.objectContaining({ id: row.id }));
    const refused = await submit(row.id).expect(400);
    expect(refused.body.message).toContain('biên bản ký sẵn');
    expect(await db.equipmentHandover.count({ where: { equipmentId: row.equipmentId } })).toBe(0);
    await db.equipment.update({
      where: { id: row.equipmentId },
      data: {
        installationDate: new Date('2026-11-02T00:00:00Z'),
        commissionedDate: new Date('2026-11-03T00:00:00Z'),
      },
    });
    const saved = await submit(row.id, 1, { signedDocument: true }).expect(201);
    expect(saved.body.status).toBe('COMPLETED');
    const handover = await db.equipmentHandover.findUniqueOrThrow({ where: { id: saved.body.handoverId } });
    expect(handover.snapshot).toMatchObject({
      installationDate: '2026-11-02',
      commissionedDate: '2026-11-03',
    });
    expect(
      await db.equipmentHandoverAudit.count({
        where: {
          handoverId: saved.body.handoverId,
          action: 'SIGNED_DOCUMENT_VERIFIED',
          actorId,
        },
      }),
    ).toBe(1);
    expect(
      (await db.equipment.findUniqueOrThrow({ where: { id: row.equipmentId } }))
        .status,
    ).toBe('ACTIVE');
  });
  it('keeps expected delivery inactive and allows reasoned reopening before actual delivery', async () => {
    const row = await fixture('STORE', 'YES', 'UNKNOWN', null, { sellerHandoverStatus: 'PENDING' });
    const saved = await submit(row.id, 1, {
      plannedDeliveryDate: '2026-12-01',
    }).expect(201);
    expect(saved.body.sellerWorkflow.phase).toBe('EXPECTED');
    expect(
      await db.warranty.count({ where: { equipmentId: row.equipmentId } }),
    ).toBe(0);
    await request(app.getHttpServer())
      .patch(`/equipment-registrations/${row.id}`)
      .set(header())
      .send({
        expectedVersion: saved.body.version,
        displayName: 'Changed',
        serviceCommitmentReason: 'Correction',
      })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/seller-intake/${row.id}/reopen`)
      .set(header())
      .send({
        expectedVersion: saved.body.version,
        reason: 'Actual date arrived',
      })
      .expect(201);
  });
  it('creates one account task for many Equipment and dispatches when the existing membership APIs become ready', async () => {
    ready = false;
    const rows = [
      await fixture('CUSTOMER_SITE'),
      await fixture('CUSTOMER_SITE'),
    ];
    const saved = [];
    for (const row of rows) saved.push((await submit(row.id).expect(201)).body);
    const q = await request(app.getHttpServer())
      .get('/seller-intake?state=WAITING_RECIPIENT')
      .set(header())
      .expect(200);
    expect(q.body.accountTasks).toHaveLength(1);
    expect(q.body.accountTasks[0].count).toBe(2);
    ready = true;
    for (const row of saved) {
      const dispatched = await request(app.getHttpServer())
        .post(`/seller-intake/${row.id}/dispatch`)
        .set(header())
        .send({ expectedVersion: row.version })
        .expect(201);
      expect(dispatched.body.status).toBe('PENDING_CUSTOMER_CONFIRMATION');
      const h = await db.equipmentHandover.findUniqueOrThrow({
        where: { id: dispatched.body.handoverId },
      });
      expect(h.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86400000);
    }
  });
  it('distinguishes invitation, missing membership and readiness; upstream failures never send a waiting receipt', async () => {
    ready = false;
    contactEmail = 'recipient@test.local';
    recipientStatus = 'INVITED';
    let response = await request(app.getHttpServer())
      .get(`/seller-intake/customers/${customerId}/readiness`)
      .set(header())
      .expect(200);
    expect(response.body.state).toBe('INVITED_PENDING_ACTIVATION');
    recipientStatus = 'ACTIVE';
    response = await request(app.getHttpServer())
      .get(`/seller-intake/customers/${customerId}/readiness`)
      .set(header())
      .expect(200);
    expect(response.body.state).toBe('MISSING_MEMBERSHIP');
    ready = true;
    membershipStatus = 'INACTIVE';
    contactEmail = null;
    response = await request(app.getHttpServer())
      .get(`/seller-intake/customers/${customerId}/readiness`)
      .set(header())
      .expect(200);
    expect(response.body.state).toBe('MISSING_MEMBERSHIP');
    recipientStatus = 'INVITED';
    response = await request(app.getHttpServer())
      .get(`/seller-intake/customers/${customerId}/readiness`)
      .set(header())
      .expect(200);
    expect(response.body.state).toBe('INVITED_PENDING_ACTIVATION');
    const row = await fixture('CUSTOMER_SITE');
    const waiting = (await submit(row.id).expect(201)).body;
    upstreamFailure = true;
    await request(app.getHttpServer())
      .post(`/seller-intake/${row.id}/dispatch`)
      .set(header())
      .send({ expectedVersion: waiting.version })
      .expect(502);
    expect(
      await db.equipmentHandover.count({
        where: { equipmentId: row.equipmentId },
      }),
    ).toBe(0);
    upstreamFailure = false;
    recipientStatus = 'ACTIVE';
    membershipStatus = 'ACTIVE';
    const sent = await request(app.getHttpServer())
      .post(`/seller-intake/${row.id}/dispatch`)
      .set(header())
      .send({ expectedVersion: waiting.version })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/seller-intake/${row.id}/dispatch`)
      .set(header())
      .send({ expectedVersion: waiting.version })
      .expect(409);
    expect(
      await db.equipmentHandover.count({
        where: { equipmentId: row.equipmentId },
      }),
    ).toBe(1);
    expect(sent.body.status).toBe('PENDING_CUSTOMER_CONFIRMATION');
  });
  it('checks viewed version, preserves rejected snapshots, resends and accepts late using original effective dates', async () => {
    ready = true;
    const row = await fixture('CUSTOMER_SITE');
    const sent = (await submit(row.id).expect(201)).body;
    const h = sent.handoverId;
    await request(app.getHttpServer())
      .post(`/my/equipment-handovers/${h}/accept`)
      .set(header(customer))
      .send({ expectedVersion: 99 })
      .expect(409);
    await request(app.getHttpServer())
      .post(`/my/equipment-handovers/${h}/reject`)
      .set(header(customer))
      .send({ expectedVersion: 1, reason: 'Serial needs review' })
      .expect(200);
    const reopened = await db.equipmentRegistration.findUniqueOrThrow({
      where: { id: row.id },
    });
    const again = (await submit(row.id, reopened.version).expect(201)).body;
    expect(again.handoverId).not.toBe(h);
    expect(
      (await db.equipmentHandover.findUniqueOrThrow({ where: { id: h } }))
        .supersededById,
    ).toBe(again.handoverId);
    await request(app.getHttpServer())
      .post(`/my/equipment-handovers/${again.handoverId}/accept`)
      .set(header(customer))
      .send({ expectedVersion: 1 })
      .expect(200);
    expect(
      (
        await db.warranty.findFirstOrThrow({
          where: { equipmentId: row.equipmentId },
        })
      ).startDate
        .toISOString()
        .slice(0, 10),
    ).toBe('2026-11-01');
  });
  it('exports read-only customer-separated snapshots and rejects foreign tenant/customer IDs', async () => {
    const before = await db.equipmentHandover.findMany({
      where: { tenantId },
      select: { id: true, version: true, status: true },
    });
    const receipt = await request(app.getHttpServer())
      .get(`/seller-receipts?customerId=${customerId}&documentNo=SIGNED-42`)
      .set(header(customer))
      .expect(200);
    expect(receipt.body.items.length).toBeGreaterThan(0);
    expect(
      receipt.body.items.every(
        (r: { snapshot: { customerId: string } }) =>
          r.snapshot.customerId === customerId,
      ),
    ).toBe(true);
    await request(app.getHttpServer())
      .get(`/seller-receipts?customerId=${customerId}`)
      .set(header(outsider))
      .expect(404);
    const foreignReceipt = await request(app.getHttpServer())
      .get(`/seller-receipts?customerId=${customerId}`)
      .set(header(foreign))
      .expect(200);
    expect(foreignReceipt.body.items).toHaveLength(0);
    expect(
      await db.equipmentHandover.findMany({
        where: { tenantId },
        select: { id: true, version: true, status: true },
      }),
    ).toEqual(before);
  });
});

describe('Seller finite maintenance terms', () => {
  it('does not silently manufacture schedules for unknown commitments', () => {
    const raw = {
      source: 'SELLER_WORKBOOK',
      warranty: { status: 'NO' },
      maintenance: { status: 'UNKNOWN' },
    };
    expect(maintenanceCommitment(sellerTerms(raw), null).planning).toBe(
      'NEEDS_RECONCILIATION',
    );
  });
  it('rejects duplicate dates and mismatched promised counts', () => {
    const raw = {
      source: 'SELLER_WORKBOOK',
      warranty: { status: 'NO' },
      maintenance: {
        status: 'YES',
        snapshot: { maintenanceCount: '2', fixedDates: '2027-01-01' },
      },
    };
    expect(() => maintenanceCommitment(sellerTerms(raw), '2026-11-01')).toThrow(
      'maintenanceCount',
    );
  });
});
