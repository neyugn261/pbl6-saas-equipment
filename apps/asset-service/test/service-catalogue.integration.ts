import { randomUUID } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import type { INestApplication } from '@nestjs/common';
import { BranchAccessClient } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import {
  fixtureBranchContext,
  FIXTURE_BRANCH,
  requireTestDatabaseUrl,
  signTestAccessToken,
  testJwtEnv,
} from '@pbl6/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { ORGANIZATION_CLIENT } from '../src/organization/organization-client';
import { AppModule as MaintenanceModule } from '../../maintenance-service/src/app.module';
import { PrismaService as MaintenanceDb } from '../../maintenance-service/src/prisma/prisma.service';

describe('Model catalogue → selected package → actual service schedules (two owning PostgreSQL databases)', () => {
  const tenantId = randomUUID(),
    customerId = randomUUID(),
    siteId = randomUUID(),
    secondSiteId = randomUUID(),
    oldLocationId = randomUUID(),
    newLocationId = randomUUID(),
    userId = randomUUID();
  let app: INestApplication,
    maintenance: INestApplication,
    organization: Server,
    db: PrismaService,
    plans: MaintenanceDb,
    modelId: string;
  const header = (
    role: 'SERVICE_MANAGER' | 'CUSTOMER_USER' | 'CUSTOMER_ADMIN' = 'SERVICE_MANAGER',
    tenant = tenantId,
  ) => ({
    authorization: `Bearer ${signTestAccessToken({ role, tenantId: tenant, userId, ...(role !== 'SERVICE_MANAGER' ? { customerId } : {}) })}`,
  });
  const catalogueRow = (_serialNumber?: string) => ({
    manufacturerCode: 'TEST-MFG',
    manufacturerName: 'Catalogue test',
    categoryCode: 'TEST-TYPE',
    categoryName: 'Test pump',
    modelCode: 'TEST-100',
    modelName: 'Catalogue pump',
    policyCode: 'BH-TEST',
    policyVersion: '1',
    warranty: {
      status: 'YES',
      startBasis: 'HANDOVER',
      durationMonths: '24',
      scope: 'Lỗi sản xuất',
    },
  });
  const packageBody = () => ({
    name: 'Gói chăm sóc 12 tháng',
    durationMonths: 12,
    frequencyUnit: 'MONTH',
    frequencyValue: 3,
    occurrenceCount: 4,
    price: '1200000',
    currency: 'VND',
    plans: [
      {
        id: randomUUID(),
        name: 'Cơ bản',
        occurrences: [1, 3],
        checklist: [
          {
            id: randomUUID(),
            title: 'Vệ sinh',
            action: 'CLEAN',
            instructions: 'Vệ sinh bộ lọc',
            required: true,
            allowNotApplicable: false,
          },
        ],
      },
      {
        id: randomUUID(),
        name: 'Chuyên sâu',
        occurrences: [2, 4],
        checklist: [
          {
            id: randomUUID(),
            title: 'Đo thông số',
            action: 'MEASURE',
            instructions: 'Ghi áp suất',
            required: true,
            allowNotApplicable: false,
          },
        ],
      },
    ],
  });
  const reception = (serialNumber: string) => ({
    customerId,
    customerSiteId: siteId,
    deliveryMethod: 'STORE',
    rows: [
      {
        modelId,
        serialNumber,
        assetCode: `CAT-${serialNumber}`,
        purchaseDate: '2026-12-01',
        handoverDate: '2026-12-10',
        serviceCommitment: {
          source: 'SELLER_WORKBOOK',
          batchCode: 'TEST-BATCH',
          sellerHandoverStatus: 'DELIVERED',
          warranty: { status: 'UNKNOWN' },
          maintenance: {
            status: 'YES',
            snapshot: { packageCode: 'BT-TEST', packageRevision: '1' },
          },
        },
      },
    ],
  });
  beforeAll(async () => {
    const assetTest = requireTestDatabaseUrl('ASSET_TEST_DATABASE_URL'),
      maintenanceTest = requireTestDatabaseUrl('MAINTENANCE_TEST_DATABASE_URL');
    execFileSync(
      process.execPath,
      ['node_modules/prisma/build/index.js', 'migrate', 'deploy'],
      {
        cwd: resolve('../maintenance-service'),
        env: { ...process.env, MAINTENANCE_DATABASE_URL: maintenanceTest },
        stdio: 'pipe',
      },
    );
    organization = createServer((req, res) => {
      res.setHeader('content-type', 'application/json');
      if (req.url?.startsWith('/internal/branches/'))
        res.end(JSON.stringify({ id: FIXTURE_BRANCH, status: 'ACTIVE' }));
      else if (req.url?.startsWith('/lookups/'))
        res.end(
          JSON.stringify({ items: [], customers: [], sites: [], branches: [] }),
        );
      else {
        res.statusCode = 404;
        res.end('{}');
      }
    });
    await new Promise<void>((done) =>
      organization.listen(0, '127.0.0.1', done),
    );
    const organizationUrl = `http://127.0.0.1:${(organization.address() as { port: number }).port}`;
    const config = (extra: object) =>
      new ConfigService({
        ...process.env,
        ...testJwtEnv(),
        NODE_ENV: 'test',
        RABBITMQ_URL: '',
        MAINTENANCE_SCHEDULER_ENABLED: 'false',
        ORGANIZATION_SERVICE_URL: organizationUrl,
        ...extra,
      });
    const ac = config({
      ASSET_DATABASE_URL: assetTest,
      MAINTENANCE_SERVICE_URL: 'http://not-started.test',
    });
    const am = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ConfigService)
      .useValue(ac)
      .overrideProvider(BranchAccessClient)
      .useValue(fixtureBranchContext())
      .overrideProvider(ORGANIZATION_CLIENT)
      .useValue({
        equipmentSites: async () => ({ assigned: [siteId, secondSiteId], unassigned: [] }),
        getCustomer: async (id: string, p: { tenantId: string }) =>
          id === customerId && p.tenantId === tenantId
            ? { id, status: 'ACTIVE' }
            : null,
        getSite: async (
          c: string,
          s: string,
          location: string | undefined,
          p: { tenantId: string },
        ) =>
          p.tenantId === tenantId && c === customerId && [siteId, secondSiteId].includes(s) &&
            (!location || (s === siteId ? location === oldLocationId : location === newLocationId))
            ? { customerId, siteId: s, siteStatus: 'ACTIVE', locationId: location ?? null }
            : null,
      })
      .compile();
    app = am.createNestApplication({ logger: false });
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    const mc = config({
      MAINTENANCE_DATABASE_URL: maintenanceTest,
      ASSET_SERVICE_URL: await app.getUrl(),
    });
    const mm = await Test.createTestingModule({ imports: [MaintenanceModule] })
      .overrideProvider(ConfigService)
      .useValue(mc)
      .overrideProvider(BranchAccessClient)
      .useValue(fixtureBranchContext())
      .compile();
    maintenance = mm.createNestApplication({ logger: false });
    configureApp(maintenance);
    await maintenance.listen(0, '127.0.0.1');
    ac.set('MAINTENANCE_SERVICE_URL', await maintenance.getUrl());
    db = app.get(PrismaService);
    plans = maintenance.get(MaintenanceDb);
    const imported = await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({ rows: [catalogueRow()] })
      .expect(201);
    expect(imported.body.imported).toBe(1);
    expect(imported.body.newModelBatchId).toEqual(expect.any(String));
    expect(
      await db.outboxEvent.count({
        where: { tenantId, eventType: 'ModelCatalogueImported' },
      }),
    ).toBe(1);
    expect(imported.body.summary).toEqual({
      manufacturersCreated: 1,
      categoriesCreated: 1,
      modelsCreated: 1,
      modelsExisting: 0,
      warrantiesCreated: 1,
      warrantiesUpdated: 0,
      warrantiesUnchanged: 0,
    });
    modelId = (
      await db.equipmentModel.findFirstOrThrow({ where: { tenantId } })
    ).id;
    await request(maintenance.getHttpServer())
      .post(`/maintenance-packages/models/${modelId}`)
      .set(header())
      .send({ code: 'BT-TEST', expectedRevision: 0, body: packageBody() })
      .expect(201);
  }, 60000);
  afterAll(async () => {
    if (plans) {
      await plans.maintenanceHistory.deleteMany({ where: { tenantId } });
      await plans.maintenancePlan.deleteMany({ where: { tenantId } });
      await plans.maintenanceCommitment.deleteMany({ where: { tenantId } });
      await plans.equipmentSnapshot.deleteMany({ where: { tenantId } });
      await plans.modelPolicyAudit.deleteMany({ where: { tenantId } });
      await plans.maintenancePackage.deleteMany({ where: { tenantId } });
    }
    if (db) {
      await db.catalogueDevice.deleteMany({ where: { tenantId } });
      await db.catalogueWarranty.deleteMany({ where: { tenantId } });
      await db.equipmentRegistration.deleteMany({ where: { tenantId } });
      await db.equipmentHistory.deleteMany({ where: { tenantId } });
      await db.warranty.deleteMany({ where: { tenantId } });
      await db.equipmentQrCode.deleteMany({ where: { tenantId } });
      await db.equipment.deleteMany({ where: { tenantId } });
      await db.equipmentModelHistory.deleteMany({ where: { tenantId } });
      await db.equipmentModel.deleteMany({ where: { tenantId } });
      await db.equipmentManufacturer.deleteMany({ where: { tenantId } });
      await db.equipmentCategory.deleteMany({ where: { tenantId } });
      await db.outboxEvent.deleteMany({ where: { tenantId } });
      await db.bulkHandover.deleteMany({ where: { tenantId } });
    }
    await maintenance?.close();
    await app?.close();
    if (organization)
      await new Promise<void>((done) => organization.close(() => done()));
  });
  it('imports the registry idempotently without starting warranty; rejects conflicting policy versions', async () => {
    expect(await db.equipment.count({ where: { tenantId } })).toBe(0);
    expect(await db.catalogueDevice.count({ where: { tenantId } })).toBe(0);
    expect(await db.warranty.count({ where: { tenantId } })).toBe(0);
    const replay = await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({ rows: [catalogueRow('000001')] })
      .expect(201);
    expect(replay.body.existing).toBe(1);
    expect(replay.body.newModelBatchId).toBeNull();
    expect(
      await db.outboxEvent.count({
        where: { tenantId, eventType: 'ModelCatalogueImported' },
      }),
    ).toBe(1);
    expect(replay.body.summary).toEqual({
      manufacturersCreated: 0,
      categoriesCreated: 0,
      modelsCreated: 0,
      modelsExisting: 1,
      warrantiesCreated: 0,
      warrantiesUpdated: 0,
      warrantiesUnchanged: 1,
    });
    expect(replay.body.results[0]).toMatchObject({
      modelStatus: 'EXISTING',
      warrantyStatus: 'UNCHANGED',
    });
    await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({
        rows: [
          {
            ...catalogueRow('000001'),
            warranty: {
              ...catalogueRow('000001').warranty,
              durationMonths: '12',
            },
          },
        ],
      })
      .expect(400);
  });
  it('creates actual warranty and alternating work plans, replays safely after price revision, and accepts new serials against configured models', async () => {
    const input = reception('000001'),
      key = randomUUID();
    const first = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(header())
      .set('Idempotency-Key', key)
      .send(input)
      .expect(201);
    expect(first.body.status).toBe('IMPORTED');
    expect(first.body.autoPlanning).toMatchObject({
      status: 'READY',
      planned: 2,
      pending: [],
    });
    const equipmentId = first.body.registrations[0].equipmentId;
    const warranty = await db.warranty.findFirstOrThrow({
      where: { tenantId, equipmentId },
    });
    expect(warranty.startDate.toISOString().slice(0, 10)).toBe('2026-12-10');
    expect(warranty.endDate.toISOString().slice(0, 10)).toBe('2028-12-09');
    const actualPlans = await plans.maintenancePlan.findMany({
      where: { tenantId, equipmentId },
      orderBy: { nextDueDate: 'asc' },
    });
    expect(actualPlans).toHaveLength(2);
    expect(actualPlans.map((plan) => plan.fixedDates)).toEqual([
      ['2027-03-10', '2027-09-10'],
      ['2027-06-10', '2027-12-10'],
    ]);
    expect(actualPlans[0].checklist).toEqual(
      expect.arrayContaining([expect.objectContaining({ title: 'Vệ sinh' })]),
    );
    await request(maintenance.getHttpServer())
      .post(`/maintenance-packages/models/${modelId}`)
      .set(header())
      .send({
        code: 'BT-TEST',
        expectedRevision: 1,
        body: { ...packageBody(), price: '2400000' },
      })
      .expect(201);
    const replay = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(header())
      .set('Idempotency-Key', key)
      .send(input)
      .expect(201);
    expect(replay.body.registrations[0].equipmentId).toBe(equipmentId);
    const reimport = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(header())
      .set('Idempotency-Key', randomUUID())
      .send(input)
      .expect(201);
    expect(reimport.body.rows[0].classification).toBe('EXISTING');
    expect(
      await plans.maintenancePlan.count({ where: { tenantId, equipmentId } }),
    ).toBe(2);
    const saved = await db.equipmentRegistration.findFirstOrThrow({
      where: { tenantId, equipmentId },
    });
    expect(JSON.stringify(saved.importedCommitment)).toContain('1200000');
    await request(app.getHttpServer())
      .post('/bulk-handovers/preview')
      .set(header())
      .send(reception('000002'))
      .expect(201)
      .expect((result) => expect(result.body.valid).toBe(false));
    const next = reception('000002');
    next.rows[0].serviceCommitment.maintenance.snapshot.packageRevision = '2';
    const updated = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(header())
      .set('Idempotency-Key', randomUUID())
      .send(next)
      .expect(201);
    expect(updated.body.autoPlanning).toMatchObject({
      status: 'READY',
      planned: 2,
    });
    const second = await db.equipmentRegistration.findFirstOrThrow({
      where: {
        tenantId,
        equipmentId: updated.body.registrations[0].equipmentId,
      },
    });
    expect(JSON.stringify(second.importedCommitment)).toContain('2400000');
    const freshSerial = reception('never-preloaded');
    freshSerial.rows[0].serviceCommitment.maintenance = {
      status: 'NO',
      snapshot: { packageCode: '', packageRevision: '' },
    };
    await request(app.getHttpServer())
      .post('/bulk-handovers/preview')
      .set(header())
      .send(freshSerial)
      .expect(201)
      .expect((result) => expect(result.body.valid).toBe(true));
    await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({
        rows: [
          {
            ...catalogueRow(),
            policyVersion: '2',
            warranty: { ...catalogueRow().warranty, durationMonths: '36' },
          },
        ],
      })
      .expect(201);
    const newTerms = await request(app.getHttpServer())
      .post('/service-catalogue/resolve')
      .set(header())
      .send({
        rows: [
          {
            ...Object.fromEntries(
              Object.entries(catalogueRow()).filter(([key]) =>
                ['manufacturerCode', 'categoryCode', 'modelCode'].includes(key),
              ),
            ),
            sourceRow: 2,
            serialNumber: 'never-preloaded',
            handoverDate: '2026-12-10',
          },
        ],
      })
      .expect(201);
    expect(
      newTerms.body.rows[0].serviceCommitment.warranty.snapshot.durationMonths,
    ).toBe('36');
    const originalTerms = await request(app.getHttpServer())
      .post('/service-catalogue/resolve')
      .set(header())
      .send({
        rows: [
          {
            manufacturerCode: 'TEST-MFG',
            categoryCode: 'TEST-TYPE',
            modelCode: 'TEST-100',
            sourceRow: 2,
            serialNumber: '000001',
            handoverDate: '2026-12-10',
            maintenancePackageCode: 'BT-TEST',
            maintenancePackageRevision: '1',
          },
        ],
      })
      .expect(201);
    expect(
      originalTerms.body.rows[0].serviceCommitment.warranty.snapshot
        .durationMonths,
    ).toBe('24');
    const unknown = await request(app.getHttpServer())
      .post('/service-catalogue/resolve')
      .set(header())
      .send({
        rows: [
          {
            manufacturerCode: 'TEST-MFG',
            categoryCode: 'TEST-TYPE',
            modelCode: 'UNKNOWN',
            sourceRow: 2,
            serialNumber: 'new',
          },
        ],
      })
      .expect(201);
    expect(unknown.body.rows[0].valid).toBe(false);
  }, 30000);
  it('filters received equipment by lot and canonical model taxonomy, preserves selected package revisions, and scopes filter options', async () => {
    const model = await db.equipmentModel.findUniqueOrThrow({ where: { id: modelId } });
    const query = { batchCode: ' test-batch ', modelId, manufacturerId: model.manufacturerId!, categoryId: model.categoryId!, page: 1, pageSize: 20 };
    const listed = await request(app.getHttpServer()).get('/equipment').query(query).set(header()).expect(200);
    expect(listed.body.total).toBe(2);
    expect(listed.body.items.every((row: { batchCode: string; modelId: string }) => row.batchCode === 'TEST-BATCH' && row.modelId === modelId)).toBe(true);
    expect(listed.body.items.map((row: { maintenanceChoice: { packageRevision: string } }) => row.maintenanceChoice.packageRevision).sort()).toEqual(['1', '2']);
    expect(listed.body.items[0].maintenanceChoice).toMatchObject({ packageCode: 'BT-TEST', frequencyUnit: 'MONTH', frequencyValue: '3' });
    expect(listed.body.items[0].maintenanceChoice).not.toHaveProperty('price');
    for (const mismatch of [{ batchCode: 'OTHER-LOT' }, { manufacturerId: randomUUID() }, { categoryId: randomUUID() }, { modelId: randomUUID() }]) {
      const empty = await request(app.getHttpServer()).get('/equipment').query({ ...query, ...mismatch }).set(header()).expect(200);
      expect(empty.body.total).toBe(0);
      expect(empty.body.summary.active).toBe(0);
    }
    const options = await request(app.getHttpServer()).get('/equipment/filter-options').set(header()).expect(200);
    expect(options.body.models.map((row: { id: string }) => row.id)).toContain(modelId);
    const customerView = await request(app.getHttpServer()).get('/equipment').query({ ...query, customerId: randomUUID() }).set(header('CUSTOMER_ADMIN')).expect(200);
    expect(customerView.body.total).toBe(2);
    expect(customerView.body.items[0]).not.toHaveProperty('registrationId');
    expect(customerView.body.items[0].maintenanceChoice.packageCode).toBe('BT-TEST');
    const outsider = { authorization: `Bearer ${signTestAccessToken({ role: 'CUSTOMER_ADMIN', tenantId, userId, customerId: randomUUID() })}` };
    const hidden = await request(app.getHttpServer()).get('/equipment/filter-options').query({ customerId }).set(outsider).expect(200);
    expect(hidden.body.models).toEqual([]);
    const foreign = await request(app.getHttpServer()).get('/equipment/filter-options').set(header('SERVICE_MANAGER', randomUUID())).expect(200);
    expect(foreign.body.models).toEqual([]);
    await request(app.getHttpServer()).get('/equipment').query({ modelId: 'invalid' }).set(header()).expect(400);
  });

  it('reports actual directory additions once and distinguishes updated from unchanged warranties on existing models', async () => {
    const base = {
      ...catalogueRow(),
      manufacturerCode: 'SUMMARY-A',
      manufacturerName: 'Hãng A',
      categoryCode: 'SUMMARY-TYPE-A',
      categoryName: 'Loại A',
      modelCode: 'SUMMARY-01',
      modelName: 'Model 1',
    };
    const unchanged = {
      ...base,
      modelCode: 'SUMMARY-02',
      modelName: 'Model 2',
    };
    const first = await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({ rows: [base, unchanged] })
      .expect(201);
    expect(first.body.summary).toEqual({
      manufacturersCreated: 1,
      categoriesCreated: 1,
      modelsCreated: 2,
      modelsExisting: 0,
      warrantiesCreated: 2,
      warrantiesUpdated: 0,
      warrantiesUnchanged: 0,
    });
    const rows = [
      {
        ...base,
        policyVersion: '2',
        warranty: { ...base.warranty, durationMonths: '36' },
      },
      unchanged,
      { ...base, modelCode: 'SUMMARY-03', modelName: 'Model 3' },
      {
        ...base,
        manufacturerCode: 'SUMMARY-B',
        manufacturerName: 'Hãng B',
        categoryCode: 'SUMMARY-TYPE-B',
        categoryName: 'Loại B',
        modelCode: 'SUMMARY-04',
        modelName: 'Model 4',
      },
    ];
    const mixed = await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({ rows })
      .expect(201);
    expect(mixed.body.summary).toEqual({
      manufacturersCreated: 1,
      categoriesCreated: 1,
      modelsCreated: 2,
      modelsExisting: 2,
      warrantiesCreated: 2,
      warrantiesUpdated: 1,
      warrantiesUnchanged: 1,
    });
    expect(mixed.body.results[0]).toMatchObject({
      row: 2,
      modelCode: 'SUMMARY-01',
      modelStatus: 'EXISTING',
      warrantyStatus: 'UPDATED',
      policyVersion: '2',
      previousPolicy: { code: base.policyCode, version: '1' },
    });
    expect(mixed.body.results[1]).toMatchObject({
      modelStatus: 'EXISTING',
      warrantyStatus: 'UNCHANGED',
    });
    const replay = await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send({ rows })
      .expect(201);
    expect(replay.body.summary).toEqual({
      manufacturersCreated: 0,
      categoriesCreated: 0,
      modelsCreated: 0,
      modelsExisting: 4,
      warrantiesCreated: 0,
      warrantiesUpdated: 0,
      warrantiesUnchanged: 4,
    });
    const conflict = await request(app.getHttpServer())
      .post('/service-catalogue/preview')
      .set(header())
      .send({
        rows: [
          { ...rows[0], warranty: { ...base.warranty, durationMonths: '48' } },
        ],
      })
      .expect(201);
    expect(conflict.body.valid).toBe(false);
    expect(conflict.body.errors).toContainEqual({
      row: 2,
      message: expect.stringContaining('Tăng phiên bản bảo hành'),
    });
  });
  it('keeps zero-device models in setup until an active package exists and counts newly received equipment', async () => {
    const row = {
      ...catalogueRow(),
      modelCode: 'SETUP-PENDING',
      modelName: 'Model cần cấu hình',
    };
    const input = { rows: [row] };
    await request(app.getHttpServer())
      .post('/service-catalogue/import')
      .set(header())
      .send(input)
      .expect(201);
    const pendingModel = await db.equipmentModel.findFirstOrThrow({
      where: { tenantId, modelCode: row.modelCode },
    });
    const getQueue = () =>
      request(app.getHttpServer())
        .get(
          '/service-catalogue/setup-queue?q=SETUP-PENDING&page=1&pageSize=20',
        )
        .set(header())
        .expect(200);
    expect((await getQueue()).body.items).toEqual([
      expect.objectContaining({ id: pendingModel.id, equipmentCount: 0 }),
    ]);
    const delivered = reception('SETUP-SERIAL');
    delivered.rows[0].modelId = pendingModel.id;
    delivered.rows[0].serviceCommitment.maintenance = {
      status: 'NO',
      snapshot: { packageCode: '', packageRevision: '' },
    };
    await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(header())
      .set('Idempotency-Key', randomUUID())
      .send(delivered)
      .expect(201);
    expect((await getQueue()).body.items[0].equipmentCount).toBe(1);
    const created = await request(maintenance.getHttpServer())
      .post(`/maintenance-packages/models/${pendingModel.id}`)
      .set(header())
      .send({ code: 'BT-SETUP', expectedRevision: 0, body: packageBody() })
      .expect(201);
    expect((await getQueue()).body.total).toBe(0);
    await request(maintenance.getHttpServer())
      .post(`/maintenance-packages/${created.body.id}/retire`)
      .set(header())
      .expect(201);
    expect((await getQueue()).body.total).toBe(1);
  });
  it('rejects invalid package mappings without creating equipment, warranties, registrations or schedules', async () => {
    const count = async () => Promise.all([
      db.equipment.count({ where: { tenantId } }), db.equipmentRegistration.count({ where: { tenantId } }),
      db.warranty.count({ where: { tenantId } }), plans.maintenancePlan.count({ where: { tenantId } }),
    ]);
    const before = await count();
    const invalid = reception('REJECT-PACKAGE');
    invalid.rows[0].serviceCommitment.maintenance.snapshot.packageCode = 'WRONG';
    const preview = await request(app.getHttpServer()).post('/bulk-handovers/preview').set(header()).send(invalid).expect(201);
    expect(preview.body.rows[0]).toMatchObject({ valid: false, column: 'maintenancePackageCode,maintenancePackageRevision' });
    await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID()).send(invalid).expect(422);
    expect(await count()).toEqual(before);
    const good = reception('ACCEPT-GOOD');
    good.rows[0].serviceCommitment.maintenance = { status: 'NO', snapshot: { packageCode: '', packageRevision: '' } };
    const partial = await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID())
      .send({ ...invalid, allowPartial: true, rows: [...invalid.rows, ...good.rows] }).expect(201);
    expect(partial.body.status).toBe('PARTIAL');
    expect(partial.body.registrations).toHaveLength(1);
    expect(await db.equipment.findFirst({ where: { tenantId, assetCode: 'CAT-REJECT-PACKAGE' } })).toBeNull();
    const after = await count();
    expect(after).toEqual([before[0] + 1, before[1] + 1, before[2] + 1, before[3]]);

    const conflictingDocuments = { ...good, rows: ['2026-12-01', '2026-12-02'].map((documentDate, index) => ({
      ...good.rows[0], assetCode: `DOC-CONFLICT-${index}`, serialNumber: `DOC-CONFLICT-${index}`,
      serviceCommitment: { ...good.rows[0].serviceCommitment, batchCode: 'DOC-CONFLICT', documentNo: 'BB-CONFLICT', documentDate },
    })) };
    const documentPreview = await request(app.getHttpServer()).post('/bulk-handovers/preview').set(header()).send(conflictingDocuments).expect(201);
    expect(documentPreview.body.rows).toHaveLength(2);
    expect(documentPreview.body.rows.every((row: { valid: boolean; column: string }) => !row.valid && row.column === 'batchCode,documentNo,documentDate')).toBe(true);
    await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID()).send(conflictingDocuments).expect(422);
    expect(await count()).toEqual(after);

    const { policyCode: _code, policyVersion: _version, warranty: _warranty, ...model } = catalogueRow();
    const diagnostics = await request(app.getHttpServer()).post('/service-catalogue/resolve').set(header()).send({ rows: [
      { ...model, sourceRow: 2, serialNumber: '000009', manufacturerName: 'Hãng sai', handoverDate: '2026-12-10', maintenancePackageCode: 'WRONG' },
      { ...model, sourceRow: 3, serialNumber: '', handoverDate: '2026-02-31' },
    ] }).expect(201);
    expect(diagnostics.body.rows[0].issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: 'manufacturerName' }), expect.objectContaining({ column: 'maintenancePackageCode,maintenancePackageRevision' }),
    ]));
    expect(diagnostics.body.rows[1].issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ column: 'serialNumber' }), expect.objectContaining({ column: 'handoverDate' }),
    ]));
    expect(await count()).toEqual(after);
  });
  it('isolates catalogue and packages by tenant and keeps customer accounts out of management', async () => {
    const other = header('SERVICE_MANAGER', randomUUID());
    const list = await request(app.getHttpServer())
      .get('/service-catalogue')
      .set(other)
      .expect(200);
    expect(list.body.total).toBe(0);
    await request(maintenance.getHttpServer())
      .post('/maintenance-packages/resolve')
      .set(other)
      .send({ modelId, code: 'BT-TEST' })
      .expect(404);
    await request(app.getHttpServer())
      .get('/service-catalogue')
      .set(header('CUSTOMER_USER'))
      .expect(403);
  });
  it('returns exact tenant catalogue totals and refreshes only actual additions after import', async () => {
    const totals = async (headers = header()) => (await request(app.getHttpServer()).get('/equipment-catalog/summary').set(headers).expect(200)).body;
    const before = await totals();
    const row = { ...catalogueRow(), manufacturerCode: 'TOTAL-MFG', manufacturerName: 'Hãng thống kê',
      categoryCode: 'TOTAL-TYPE', categoryName: 'Loại thống kê', modelCode: 'TOTAL-MODEL', modelName: 'Model thống kê' };
    await request(app.getHttpServer()).post('/service-catalogue/import').set(header()).send({ rows: [row] }).expect(201);
    const expected = { manufacturers: before.manufacturers + 1, categories: before.categories + 1, models: before.models + 1 };
    expect(await totals()).toEqual(expected);
    await request(app.getHttpServer()).post('/service-catalogue/import').set(header()).send({ rows: [row] }).expect(201);
    expect(await totals()).toEqual(expected);
    expect(await totals(header('SERVICE_MANAGER', randomUUID()))).toEqual({ manufacturers: 0, categories: 0, models: 0 });
    await request(app.getHttpServer()).get('/equipment-catalog/summary').set(header('CUSTOMER_USER')).expect(403);
  });
  it('moves the same serial through Excel, audits once, preserves frozen rights and schedules, and rejects conflicting receipts', async () => {
    const input = reception('MOVE-SERIAL');
    input.rows[0].serviceCommitment.maintenance.snapshot.packageRevision = '2';
    const original = { ...input, rows: [{ ...input.rows[0], locationId: oldLocationId }] };
    const imported = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send(original).expect(201);
    const equipmentId = imported.body.registrations[0].equipmentId;
    const before = await db.equipment.findUniqueOrThrow({ where: { id: equipmentId } });
    const registration = await db.equipmentRegistration.findFirstOrThrow({ where: { tenantId, equipmentId } });
    const warranty = await db.warranty.findMany({ where: { tenantId, equipmentId } });
    const schedules = await plans.maintenancePlan.findMany({ where: { tenantId, equipmentId }, orderBy: { id: 'asc' } });
    const moved = { ...original, customerSiteId: secondSiteId, rows: [{ ...original.rows[0], locationId: newLocationId }] };
    const preview = await request(app.getHttpServer()).post('/bulk-handovers/preview').set(header()).send(moved).expect(201);
    expect(preview.body.rows[0]).toMatchObject({ valid: true, classification: 'UPDATED' });
    // Preview never writes.
    expect((await db.equipment.findUniqueOrThrow({ where: { id: equipmentId } })).locationId).toBe(oldLocationId);
    const key = randomUUID();
    const changed = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', key).send(moved).expect(201);
    expect(changed.body.rows[0].classification).toBe('UPDATED');
    expect(changed.body.registrations[0].equipmentId).toBe(equipmentId);
    expect(await db.equipment.count({ where: { tenantId, modelId, serialNumber: 'MOVE-SERIAL' } })).toBe(1);
    expect(await db.equipment.findUniqueOrThrow({ where: { id: equipmentId } })).toMatchObject({
      customerSiteId: secondSiteId, locationId: newLocationId, snapshotVersion: before.snapshotVersion + 1,
    });
    await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', key).send(moved).expect(201);
    const repeat = await request(app.getHttpServer()).post('/bulk-handovers').set(header())
      .set('Idempotency-Key', randomUUID()).send(moved).expect(201);
    expect(repeat.body.rows[0].classification).toBe('EXISTING');
    const histories = await db.equipmentHistory.findMany({ where: { tenantId, equipmentId, eventType: 'MOVED' } });
    expect(histories).toHaveLength(1);
    expect(histories[0].metadata).toMatchObject({ fromSiteId: siteId, toSiteId: secondSiteId,
      fromLocationId: oldLocationId, toLocationId: newLocationId });
    expect(await db.outboxEvent.count({ where: { tenantId, aggregateId: equipmentId, eventType: 'EquipmentMoved' } })).toBe(1);
    expect((await db.equipmentRegistration.findUniqueOrThrow({ where: { id: registration.id } })).importedCommitment).toEqual(registration.importedCommitment);
    expect(await db.warranty.findMany({ where: { tenantId, equipmentId } })).toEqual(warranty);
    const finalPlans = await plans.maintenancePlan.findMany({ where: { tenantId, equipmentId }, orderBy: { id: 'asc' } });
    expect(finalPlans.map(({ id, fixedDates, checklist }) => ({ id, fixedDates, checklist }))).toEqual(
      schedules.map(({ id, fixedDates, checklist }) => ({ id, fixedDates, checklist })));
    // Clearing detailed location is explicit via an empty path; the site is retained.
    const cleared = { ...moved, rows: [{ ...input.rows[0] }] };
    await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID()).send(cleared).expect(201);
    expect((await db.equipment.findUniqueOrThrow({ where: { id: equipmentId } })).locationId).toBeNull();
    for (const invalid of [
      { ...moved, rows: [{ ...moved.rows[0], assetCode: 'ANOTHER-ASSET' }] },
      { ...moved, customerId: randomUUID() },
      { ...moved, rows: [{ ...moved.rows[0], locationId: oldLocationId }] },
      { ...moved, rows: [{ ...moved.rows[0], handoverDate: '2026-12-09' }] },
      { ...moved, rows: [{ ...moved.rows[0], serviceCommitment: { ...moved.rows[0].serviceCommitment, batchCode: 'OTHER-LOT' } }] },
      { ...moved, rows: [{ ...moved.rows[0], serviceCommitment: { ...moved.rows[0].serviceCommitment,
        maintenance: { status: 'YES', snapshot: { packageCode: 'WRONG' } } } }] },
    ]) {
      await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID()).send(invalid).expect(422);
      expect((await db.equipment.findUniqueOrThrow({ where: { id: equipmentId } })).locationId).toBeNull();
    }
    await db.equipment.update({ where: { id: equipmentId }, data: { status: 'RETIRED' } });
    await request(app.getHttpServer()).post('/bulk-handovers').set(header()).set('Idempotency-Key', randomUUID()).send(moved).expect(422);
  }, 30000);

});
