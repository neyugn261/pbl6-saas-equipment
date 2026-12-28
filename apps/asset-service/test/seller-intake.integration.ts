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
      .overrideProvider(ORGANIZATION_CLIENT)
      .useValue({
        equipmentSites: async () => ({ assigned: [siteId], unassigned: [] }),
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
  beforeAll(async()=>{
    await db.catalogueWarranty.create({data:{tenantId,modelId,code:'BH-01',revision:'1',isCurrent:true,createdBy:actorId,
      body:{status:'YES',startBasis:'HANDOVER',durationMonths:'12',scope:'Private terms per serial'}}});
  });
  async function importModel(model:object){
    const response=await request(app.getHttpServer()).post('/service-catalogue/import').set(header())
      .send({rows:[{...model,policyCode:'BH-TEST',policyVersion:'1',warranty:{status:'NO'}}]}).expect(201);
    expect(response.body.imported).toBe(1);
  }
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
    source: 'SELLER_WORKBOOK', batchCode:'TEST-SELLER',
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
    await importModel(modelCatalog);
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
      serviceCommitment: { ...terms('YES', 'NO'), sellerHandoverStatus: 'DELIVERED' },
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
        expect(eq).toMatchObject({ status: 'ACTIVE',
          warranties: [{ policySnapshot: { schema: 'seller-warranty.v1', startDate: warranty.startDate } }],
          registration: { sellerWorkflow: null, maintenancePlanId: null } });
      }
    }
    const detail = await request(app.getHttpServer()).get(`/equipment/${equipmentIds[1]}`).set(header()).expect(200);
    expect(detail.body.sellerImport).toMatchObject({ handoverStatus: 'DELIVERED', deliveryMethod: 'CUSTOMER_SITE', warrantyStatus: 'YES', maintenanceStatus: 'NO' });
    const listing = await request(app.getHttpServer()).get('/equipment').query({ q: code, deliveryMethod: 'CUSTOMER_SITE', sellerHandoverStatus: 'DELIVERED' }).set(header()).expect(200);
    expect(listing.body.items.map((eq: { id: string }) => eq.id)).toEqual([equipmentIds[1]]);
    const entitlements = await request(app.getHttpServer()).get(`/equipment/${equipmentIds[1]}/service-entitlements`).set(header()).expect(200);
    expect(entitlements.body).toMatchObject({ handoverDate: '2026-11-01', warrantyEndDate: '2027-10-31', status: 'COMPLETED' });
    const repeat = await upload();
    expect(repeat.body.registrations.map((row: { equipmentId: string }) => row.equipmentId)).toEqual(equipmentIds);
    expect(await db.warranty.count({ where: { equipmentId: { in: equipmentIds } } })).toBe(2);
    expect(await db.$queryRaw`SELECT to_regclass('equipment_handovers')::text AS forms, to_regclass('equipment_handover_audit')::text AS audit`).toEqual([{ forms: null, audit: null }]);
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
    const row = { serviceCommitment:{...terms('NO','NO'),sellerHandoverStatus:'PENDING'}, sourceRow: 2, modelCatalog, assetCode: `LEGACY-${code}`, serialNumber: '00023' };
    const preview = await request(app.getHttpServer()).post('/bulk-handovers/catalog-preview').set(header())
      .send({ rows: [{ sourceRow: row.sourceRow, modelCatalog }] }).expect(201);
    expect(preview.body.rows[0]).toMatchObject({ modelId: previous.id, linkModel: true, createModel: false });
    await importModel(modelCatalog);
    await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send({ customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows: [row] }).expect(201);
    const current = await db.equipmentModel.findUniqueOrThrow({ where: { id: previous.id }, include: { manufacturerRef: true, categoryRef: true } });
    expect(current).toMatchObject({
      manufacturerRef: { code: modelCatalog.manufacturerCode }, categoryRef: { code: modelCatalog.categoryCode },
    });
    expect(await db.equipmentModel.count({ where: { tenantId, modelCode: modelCatalog.modelCode } })).toBe(1);
    expect(await db.equipmentModelHistory.count({ where: { tenantId, modelId: previous.id, eventType: 'MODEL_UPDATED' } })).toBe(1);
  });

  it('does not expose form submission and acceptance endpoints', async () => {
    await request(app.getHttpServer()).post(`/seller-intake/${randomUUID()}/submit`).set(header()).expect(404);
    await request(app.getHttpServer()).post(`/my/equipment-handovers/${randomUUID()}/accept`).set(header()).expect(404);
  });
});

describe('Seller finite maintenance terms', () => {
  it('does not silently manufacture schedules for unknown commitments', () => {
    const raw = {
      source: 'SELLER_WORKBOOK', batchCode:'TEST-SELLER',
      warranty: { status: 'NO' },
      maintenance: { status: 'UNKNOWN' },
    };
    expect(maintenanceCommitment(sellerTerms(raw), null).planning).toBe(
      'NEEDS_RECONCILIATION',
    );
  });
  it('rejects duplicate dates and mismatched promised counts', () => {
    const raw = {
      source: 'SELLER_WORKBOOK', batchCode:'TEST-SELLER',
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
