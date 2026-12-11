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
    userId = randomUUID();
  let app: INestApplication,
    maintenance: INestApplication,
    organization: Server,
    db: PrismaService,
    plans: MaintenanceDb,
    modelId: string;
  const header = (
    role: 'SERVICE_MANAGER' | 'CUSTOMER_USER' = 'SERVICE_MANAGER',
    tenant = tenantId,
  ) => ({
    authorization: `Bearer ${signTestAccessToken({ role, tenantId: tenant, userId, ...(role === 'CUSTOMER_USER' ? { customerId } : {}) })}`,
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
        getCustomer: async (id: string, p: { tenantId: string }) =>
          id === customerId && p.tenantId === tenantId
            ? { id, status: 'ACTIVE' }
            : null,
        getSite: async (
          c: string,
          s: string,
          _location: unknown,
          p: { tenantId: string },
        ) =>
          p.tenantId === tenantId && c === customerId && s === siteId
            ? { customerId, siteId, siteStatus: 'ACTIVE', locationId: null }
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
});
