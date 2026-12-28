import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { type INestApplication } from '@nestjs/common';
import { BranchAccessClient } from '@pbl6/auth';
import { fixtureBranchContext, signTestAccessToken } from '@pbl6/testing';
import { configureApp,ServiceHttpClient } from '@pbl6/service-kit';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { EventsService } from '../src/events/events.service';
import { RegistrationService } from '../src/registrations/registration.service';
import { ORGANIZATION_CLIENT } from '../src/organization/organization-client';
import { PublicQrTenantConsumer } from '../src/events/public-qr-tenant.consumer';

describe('Minh UX Asset — real HTTP and PostgreSQL; Organization is an explicit fixture', () => {
  const tenantId = randomUUID(),
    customerId = randomUUID(),
    siteId = randomUUID(),
    secondCustomerId = randomUUID(),
    secondSiteId = randomUUID(),
    unallocatedSiteId = randomUUID(),
    branchId = randomUUID(),
    actorId = randomUUID();
  const manager = signTestAccessToken({
    role: 'SERVICE_MANAGER',
    tenantId,
    userId: actorId,
  });
  const admin = signTestAccessToken({ role: 'TENANT_ADMIN', tenantId });
  const foreign = signTestAccessToken({
    role: 'SERVICE_MANAGER',
    tenantId: randomUUID(),
  });
  const otherBranchUser = randomUUID(),
    otherBranch = signTestAccessToken({
      role: 'SERVICE_MANAGER',
      tenantId,
      userId: otherBranchUser,
    });
  let app: INestApplication,
    db: PrismaService,
    modelId: string,
    equipmentId: string,
    token: string;
  const headers = (token = manager) => ({ authorization: `Bearer ${token}` });
  const batch = () => ({
    customerId,
    customerSiteId: siteId,
    deliveryMethod: 'CUSTOMER_SITE',
    defaultModelId: modelId,
    csv: `assetCode,serialNumber\n${randomUUID()},${randomUUID()}\n${randomUUID()},${randomUUID()}`,
  });
  const excelBatch = () => ({
    customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE',
    rows: [1, 2].map(() => ({
      modelId, assetCode: randomUUID(), serialNumber: randomUUID(),
      serviceCommitment: {
        source: 'SELLER_WORKBOOK', batchCode: 'TEST-QR', sellerHandoverStatus: 'PENDING',
        warranty: { status: 'UNKNOWN' }, maintenance: { status: 'NO' },
      },
    })),
  });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EventsService)
      .useValue({})
      .overrideProvider(BranchAccessClient)
      .useValue({
        context: async (
          p: Parameters<ReturnType<typeof fixtureBranchContext>['context']>[0],
        ) =>
          fixtureBranchContext(
            p.userId === otherBranchUser ? randomUUID() : branchId,
          ).context(p),
      })
      .overrideProvider(ORGANIZATION_CLIENT)
      .useValue({
        equipmentSites: async (id: string) => ({ assigned: id === branchId ? [siteId, secondSiteId] : [], unassigned: [unallocatedSiteId] }),
        getCustomer: async (id: string, p: { tenantId: string }) =>
          (id === customerId || id === secondCustomerId) && p.tenantId === tenantId
            ? { id, status: 'ACTIVE', code: 'TEST', name: 'Test customer' }
            : null,
        getSite: async (
          c: string,
          s: string,
          _l: unknown,
          p: { tenantId: string },
        ) =>
          ((c === customerId && (s === siteId || s === unallocatedSiteId)) || (c === secondCustomerId && s === secondSiteId)) && p.tenantId === tenantId
            ? {
                customerId: c,
                siteId: s,
                siteStatus: 'ACTIVE',
                locationId: null,
                defaultServicingBranchId: s === unallocatedSiteId ? null : branchId,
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
          manufacturer: 'Test',
          modelCode: randomUUID(),
          name: 'Public model',
        },
      })
    ).id;
    await db.catalogueWarranty.create({ data: {
      tenantId, modelId, code: 'TEST', revision: '1', isCurrent: true,
      body: { status: 'NO' }, createdBy: actorId,
    } });
    equipmentId = (
      await db.equipment.create({
        data: {
          tenantId,
          modelId,
          customerId,
          customerSiteId: siteId,
          assetCode: randomUUID(),
          serialNumber: 'PRIVATE-SERIAL',
          displayName: 'PRIVATE-LOCATION-NAME',
        },
      })
    ).id;
    const issued = await request(app.getHttpServer())
      .post(`/equipment/${equipmentId}/qr-codes`)
      .set(headers())
      .expect(201);
    token = issued.body.token;
  });
  afterAll(async () => {
    await app?.close();
  });
  it('applies equipment responsibility before pagination, dossier, writes, warranty and QR access', async () => {
    const http = request(app.getHttpServer());
    const path = '/equipment/' + equipmentId;
    for (const suffix of ['', '/dossier', '/responsibility', '/history', '/warranties',
      '/warranty-status', '/qr-codes', '/qr-codes/public', '/applied-policies', '/service-entitlements']) {
      await http.get(path + suffix).set(headers(otherBranch)).expect(404);
    }
    await http.patch(path).set(headers(otherBranch)).send({ displayName: 'Blocked', reason: 'Wrong branch' }).expect(404);
    await http.post(path + '/qr-codes').set(headers(otherBranch)).expect(404);
    await http.delete(path + '/qr-codes').set(headers(otherBranch)).expect(404);
    await http.get('/qr/' + token).set(headers(otherBranch)).expect(404);
    for (const actor of [manager, admin]) {
      await http.get(path).set(headers(actor)).expect(200);
      const result = await http.get(path + '/qr-codes/public').set(headers(actor)).expect(200);
      expect(result.body.hasQr).toBe(true);
    }
    await http.post(path + '/qr-codes').set(headers()).set('If-None-Match', '*').expect(412);
    const current = await http.get(path + '/qr-codes').set(headers()).expect(200);
    expect(current.body.code.token).toBe(token);
    const search = '/equipment?q=PRIVATE-SERIAL&pageSize=1';
    const denied = await http.get(search).set(headers(otherBranch)).expect(200);
    expect(denied.body).toMatchObject({ items: [], total: 0, summary: { active: 0 } });
    const allowed = await http.get(search).set(headers()).expect(200);
    expect(allowed.body.items[0].id).toBe(equipmentId);
  });
  it('prefers an explicit branch, then the site, then the sale, and leaves unallocated equipment to admins', async () => {
    const another = randomUUID();
    const http = request(app.getHttpServer());
    for (const [site, service, sold, allowed] of [
      [siteId, another, branchId, false],
      [siteId, null, another, true],
      [unallocatedSiteId, branchId, another, true],
      [unallocatedSiteId, null, branchId, true],
      [unallocatedSiteId, null, null, false],
    ] as const) {
      const item = await db.equipment.create({ data: {
        tenantId, customerId, modelId, assetCode: randomUUID(), serialNumber: randomUUID(),
        customerSiteId: site, serviceBranchId: service, soldBranchId: sold,
      } });
      const path = '/equipment/' + item.id;
      await http.get(path).set(headers()).expect(allowed ? 200 : 404);
      await http.get(path + '/qr-codes/public').set(headers()).expect(allowed ? 200 : 404);
      await http.get(path).set(headers(admin)).expect(200);
      const list = await http.get('/equipment?q=' + item.assetCode).set(headers()).expect(200);
      expect(list.body.total).toBe(allowed ? 1 : 0);
    }
  });
  it('previews without writes and imports an atomic batch of drafts with replay', async () => {
    const input = excelBatch();
    const key = randomUUID(),
      before = await db.equipment.count({ where: { tenantId } });
    const preview = await request(app.getHttpServer())
      .post('/bulk-handovers/preview')
      .set(headers())
      .send(input)
      .expect(201);
    expect(preview.body).toMatchObject({ valid: true });
    expect(await db.equipment.count({ where: { tenantId } })).toBe(before);
    const created = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(headers())
      .set('Idempotency-Key', key)
      .send(input)
      .expect(201);
    expect(created.body.registrations).toHaveLength(2);
    const path = '/equipment/' + created.body.registrations[0].equipmentId;
    const settings = await request(app.getHttpServer()).get(path + '/qr-codes/public').set(headers()).expect(200);
    expect(settings.body).toMatchObject({ hasQr: true, enabled: true, acceptingInquiries: true });
    const ids = created.body.registrations.map((r: { equipmentId: string }) => r.equipmentId);
    const where = { tenantId, equipmentId: { in: ids } };
    const codes = () => db.equipmentQrCode.findMany({ where, orderBy: { equipmentId: 'asc' } });
    const issued = await codes();
    expect(issued).toHaveLength(2);
    expect(new Set(issued.map(qr => qr.token)).size).toBe(2);
    for (const qr of issued) {
      expect(qr.publicBranchId).toBe(branchId);
      expect(JSON.stringify(created.body)).not.toContain(qr.token);
      await request(app.getHttpServer()).get('/public/equipment-by-qr/' + qr.token).expect(200);
    }
    await request(app.getHttpServer()).get('/equipment-registrations/' + created.body.registrations[0].id)
      .set(headers(otherBranch)).expect(404);
    expect(
      created.body.registrations.every(
        (r: { status: string }) => r.status === 'DRAFT',
      ),
    ).toBe(true);
    const replay = await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(headers())
      .set('Idempotency-Key', key)
      .send(input)
      .expect(201);
    expect(replay.body).toEqual(created.body);
    expect(await codes()).toEqual(issued);
    const http = request(app.getHttpServer());
    await http.put(path + '/qr-codes/public').set(headers()).send({ enabled: false }).expect(200);
    await http.delete('/equipment/' + ids[1] + '/qr-codes').set(headers()).expect(204);
    const beforeReimport = await codes();
    await http.post('/bulk-handovers').set(headers()).set('Idempotency-Key', randomUUID()).send(input).expect(201);
    expect(await codes()).toEqual(beforeReimport);
    expect(await db.equipmentHistory.count({ where: { ...where, eventType: 'QR_CREATED' } })).toBe(2);
    expect(await db.warranty.count({ where: { tenantId } })).toBe(0);
    await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(headers())
      .set('Idempotency-Key', key)
      .send(batch())
      .expect(409);
    await request(app.getHttpServer())
      .get(`/bulk-handovers/${key}`)
      .set(headers(foreign))
      .expect(404);
  });
  it('issues QR only for the successful delivered row of a partial workbook', async () => {
    const input = excelBatch();
    const rows = input.rows.map((row, index) => ({
      ...row,
      handoverDate: index === 0 ? '2025-10-01' : '2099-10-01',
      serviceCommitment: { ...row.serviceCommitment, sellerHandoverStatus: 'DELIVERED' },
    }));
    const beforeQr = await db.equipmentQrCode.count({ where: { tenantId } });
    const result = await request(app.getHttpServer()).post('/bulk-handovers')
      .set(headers()).set('Idempotency-Key', randomUUID())
      .send({ ...input, rows, allowPartial: true }).expect(201);
    expect(result.body.status).toBe('PARTIAL');
    expect(result.body.registrations).toHaveLength(1);
    const [registration] = result.body.registrations;
    expect(registration.status).toBe('COMPLETED');
    expect(await db.equipmentQrCode.count({ where: { tenantId } })).toBe(beforeQr + 1);
    const path = '/equipment/' + registration.equipmentId + '/qr-codes';
    const qr = await request(app.getHttpServer()).get(path).set(headers()).expect(200);
    expect(qr.body).toMatchObject({ state: 'ACTIVE', canPrint: true });
    const landing = await request(app.getHttpServer()).get('/public/equipment-by-qr/' + qr.body.code.token).expect(200);
    expect(landing.body.formToken).toBeTruthy();
  });
  it('rolls back every row when a later registration fails', async () => {
    const registrations = app.get(RegistrationService),
      original = registrations.create.bind(registrations);
    const before = await db.equipment.count({ where: { tenantId } });
    const beforeQr = await db.equipmentQrCode.count({ where: { tenantId } });
    const spy = jest
      .spyOn(registrations, 'create')
      .mockImplementationOnce(original)
      .mockRejectedValueOnce(new Error('fixture failure in second row'));
    await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(headers())
      .set('Idempotency-Key', randomUUID())
      .send(excelBatch())
      .expect(500);
    spy.mockRestore();
    expect(await db.equipmentQrCode.count({ where: { tenantId } })).toBe(beforeQr);
    expect(await db.equipment.count({ where: { tenantId } })).toBe(before);
  });
  it('serializes simultaneous retries of the same batch without creating extra machines', async () => {
    const input = excelBatch(),
      key = randomUUID();
    const before = await db.equipment.count({ where: { tenantId } });
    const values = await Promise.all(
      [1, 2].map(() =>
        request(app.getHttpServer())
          .post('/bulk-handovers')
          .set(headers())
          .set('Idempotency-Key', key)
          .send(input)
          .expect(201),
      ),
    );
    expect(values[0].body).toEqual(values[1].body);
    expect(await db.equipment.count({ where: { tenantId } })).toBe(before + 2);
  });
  it('rejects invalid ownership, duplicate rows and future actual dates before writes', async () => {
    const input = batch();
    const invalid = await request(app.getHttpServer())
      .post('/bulk-handovers/preview')
      .set(headers())
      .send({ ...input, customerId: randomUUID() })
      .expect(201);
    expect(invalid.body.valid).toBe(false);
    await request(app.getHttpServer())
      .post('/bulk-handovers')
      .set(headers())
      .set('Idempotency-Key', randomUUID())
      .send({ ...input, csv: 'assetCode,serialNumber\nA,S\nA,S' })
      .expect(422);
    const future = await request(app.getHttpServer())
      .post('/bulk-handovers/preview')
      .set(headers())
      .send({
        ...input,
        csv: 'assetCode,serialNumber,handoverDate\nA,S,2999-01-01',
      })
      .expect(201);
    expect(future.body.valid).toBe(false);
  });
  const postBatch = (body: object, key = randomUUID()) => request(app.getHttpServer())
    .post('/bulk-handovers').set(headers()).set('Idempotency-Key', key).send(body);
  const row = () => ({ modelId, assetCode: randomUUID(), serialNumber: randomUUID(), sheet: 'Thiết bị bàn giao', sourceRow: 8 });
  it('imports valid rows, retains field diagnostics, corrects and reloads without duplicate registrations or benefits', async () => {
    const good = row(), bad = { ...row(), sourceRow: 12, serialNumber: '' };
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE', allowPartial: true, rows: [good, bad] };
    const key = randomUUID();
    const first = await postBatch(input, key).expect(201);
    expect(first.body.status).toBe('PARTIAL');
    expect(first.body.registrations).toHaveLength(1);
    expect(first.body.rows[1]).toMatchObject({ sheet: 'Thiết bị bàn giao', row: 12, column: 'serialNumber', classification: 'MISSING_INFORMATION', suggestion: expect.any(String) });
    // Response lost after commit: the exact command replays the durable snapshot.
    expect((await postBatch(input, key).expect(201)).body).toEqual(first.body);
    const corrected = { ...input, rows: [good, { ...bad, serialNumber: 'fixed-' + randomUUID() }] };
    const retry = await postBatch(corrected).expect(201);
    expect(retry.body.rows.map((r: { classification: string }) => r.classification)).toEqual(['EXISTING', 'NEW']);
    expect(retry.body.registrations[0].id).toBe(first.body.registrations[0].id);
    expect(await db.equipment.count({ where: { tenantId, assetCode: { in: corrected.rows.map(r => r.assetCode) } } })).toBe(2);
    expect(await db.equipmentRegistration.count({ where: { tenantId, equipmentId: { in: retry.body.registrations.map((r: { equipmentId: string }) => r.equipmentId) } } })).toBe(2);
    expect(await db.warranty.count({ where: { tenantId } })).toBe(0);
  });
  it('keeps a successful row when another fails and resumes only the missing Asset part on reupload', async () => {
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE', allowPartial: true, rows: [row(), { ...row(), sourceRow: 15 }] };
    const service = app.get(RegistrationService), original = service.create.bind(service);
    const spy = jest.spyOn(service, 'create').mockImplementationOnce(original).mockRejectedValueOnce(new Error('upstream connection lost'));
    let result;
    try { result = await postBatch(input).expect(201); } finally { spy.mockRestore(); }
    expect(result.body.status).toBe('PARTIAL');
    expect(result.body.registrations).toHaveLength(1);
    const resumed = await postBatch(input).expect(201);
    expect(resumed.body.rows.map((r: { classification: string }) => r.classification)).toEqual(['EXISTING', 'NEW']);
    expect(resumed.body.registrations[0].id).toBe(result.body.registrations[0].id);
  });
  it('handles two customers in one workbook; blocks duplicate and foreign-owner code OR serial independently', async () => {
    const first = row(), second = { ...row(), sourceRow: 20, customerId: secondCustomerId, customerSiteId: secondSiteId };
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE', allowPartial: true, rows: [first, second] };
    const created = await postBatch(input).expect(201);
    expect(created.body.registrations).toHaveLength(2);
    const conflict = await postBatch({ ...input, rows: [
      { ...first, customerId: secondCustomerId, customerSiteId: secondSiteId },
      { ...row(), assetCode: first.assetCode },
      { ...row(), serialNumber: second.serialNumber },
      second,
    ] }).expect(201);
    expect(conflict.body.rows.map((r: { classification: string }) => r.classification)).toEqual(['CONFLICT', 'CONFLICT', 'CONFLICT', 'CONFLICT']);
    expect(conflict.body.registrations).toHaveLength(0);
    // Same serial with a different asset code is also a conflict, never a new machine.
    const serial = await postBatch({ ...input, rows: [{ ...first, assetCode: randomUUID(), customerId: secondCustomerId, customerSiteId: secondSiteId }] }).expect(201);
    expect(serial.body.rows[0].classification).toBe('CONFLICT');
    await postBatch({ ...input, rows: [{ ...row(), customerId: randomUUID() }] }).expect(201).then(r => expect(r.body.registrations).toHaveLength(0));
  });
  it('blocks both workbook rows when the same identity is assigned to two customers', async () => {
    const machine = row();
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE', allowPartial: true,
      rows: [machine, { ...machine, sourceRow: 9, customerId: secondCustomerId, customerSiteId: secondSiteId }] };
    const value = await postBatch(input).expect(201);
    expect(value.body.rows.map((r: { classification: string }) => r.classification)).toEqual(['CONFLICT', 'CONFLICT']);
    expect(value.body.registrations).toHaveLength(0);
  });
  it('reuses Equipment with a missing Registration and keeps its existing Warranty unique on later reupload', async () => {
    const code = randomUUID(), serial = randomUUID();
    const existing = await db.equipment.create({ data: { tenantId, modelId, customerId, customerSiteId: siteId, assetCode: code, serialNumber: serial, handoverDate: new Date('2026-11-01') } });
    const warranty = await db.warranty.create({ data: { tenantId, equipmentId: existing.id, startDate: new Date('2026-11-01'), endDate: new Date('2027-11-01'), warrantyType: 'SELLER_COMMITMENT' } });
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'STORE', allowPartial: true,
      rows: [{ ...row(), assetCode: code, serialNumber: serial, deliveryMethod: 'STORE', handoverDate: '2026-11-01',
        warranty: { mode: 'KEEP', warrantyId: warranty.id },
        maintenance: { mode: 'NONE', reason: 'No maintenance included' } }] };
    const created = await postBatch(input).expect(201);
    expect(created.body.registrations[0].equipmentId).toBe(existing.id);
    const id = created.body.registrations[0].id;
    expect(await db.warranty.count({ where: { tenantId, equipmentId: existing.id } })).toBe(1);
    const reloaded = await postBatch(input).expect(201);
    expect(reloaded.body.registrations[0].id).toBe(id);
    expect(await db.warranty.count({ where: { tenantId, equipmentId: existing.id } })).toBe(1);
  });
  it('serializes overlapping uploads under different batch keys', async () => {
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'CUSTOMER_SITE', allowPartial: true, rows: [row()] };
    const responses = await Promise.all([postBatch(input).expect(201), postBatch(input).expect(201)]);
    expect(responses[0].body.registrations[0].id).toBe(responses[1].body.registrations[0].id);
  });
  it('creates the workbook catalog and stores warranty dates from the file without a model policy', async () => {
    const modelCatalog = {
      manufacturerCode: 'MFG-FILE', manufacturerName: 'File Brand', categoryCode: 'CAT-FILE',
      categoryName: 'File Type', modelCode: 'MODEL-FILE', modelName: 'File Model',
    };
    const machines = ['2026-11-03', '2026-11-10'].map((startDate, index) => {
      const endDate = startDate.replace('2026', '2027');
      return {
        sourceRow: index + 2, assetCode: randomUUID(), serialNumber: randomUUID(), modelCatalog, handoverDate: startDate,
        warranty: { mode: 'CREATE', startDate, endDate, warrantyType: 'SELLER_COMMITMENT', terms: 'Seller terms' },
        serviceCommitment: { source: 'SELLER_WORKBOOK', sellerHandoverStatus: 'DELIVERED', policyCode: 'FILE-BH', policyVersion: '1',
          warranty: { status: 'YES', snapshot: { scope: 'Seller terms', effectiveDate: startDate, endDate } }, maintenance: { status: 'NO' } },
      };
    });
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'STORE', rows: machines };
    const catalogPreview = await request(app.getHttpServer()).post('/bulk-handovers/catalog-preview').set(headers())
      .send({ rows: machines.map(({ sourceRow, modelCatalog }) => ({ sourceRow, modelCatalog })) }).expect(201);
    expect(catalogPreview.body.rows[0]).toMatchObject({ valid: true, createManufacturer: true, createCategory: true, createModel: true });
    expect(await db.equipmentModel.count({ where: { tenantId, modelCode: modelCatalog.modelCode } })).toBe(0);

    const first = await postBatch(input).expect(201);
    expect(first.body.rows.map((entry: { classification: string }) => entry.classification)).toEqual(['NEW', 'NEW']);
    expect(first.body.catalogChanges).toEqual({
      manufacturers: [expect.objectContaining({ code: 'MFG-FILE', name: 'File Brand' })],
      categories: [expect.objectContaining({ code: 'CAT-FILE', name: 'File Type' })],
      models: [expect.objectContaining({ code: 'MODEL-FILE', name: 'File Model' })], linkedModels: [],
    });
    expect(first.body.createdWarranties).toMatchObject(machines.map(machine => ({
      serialNumber: machine.serialNumber, startDate: machine.handoverDate, endDate: machine.warranty.endDate,
    })));
    const models = await db.equipmentModel.findMany({ where: { tenantId, modelCode: modelCatalog.modelCode }, include: { manufacturerRef: true, categoryRef: true } });
    expect(models).toMatchObject([{ manufacturerRef: { code: 'MFG-FILE' }, categoryRef: { code: 'CAT-FILE' } }]);
    expect(await db.modelWarrantyRevision.count({ where: { tenantId, modelId: models[0].id } })).toBe(0);
    const catalogPath = `/equipment-models?manufacturerId=${models[0].manufacturerId}&categoryId=${models[0].categoryId}`;
    const filtered = await request(app.getHttpServer()).get(catalogPath).set(headers()).expect(200);
    expect(filtered.body.items).toMatchObject([{ id: models[0].id }]);
    const filteredForeign = await request(app.getHttpServer()).get(catalogPath).set(headers(foreign)).expect(200);
    expect(filteredForeign.body.items).toEqual([]);
    const equipmentIds = first.body.registrations.map((entry: { equipmentId: string }) => entry.equipmentId);
    const replay = await postBatch(input).expect(201);
    expect(replay.body.rows.map((entry: { classification: string }) => entry.classification)).toEqual(['EXISTING', 'EXISTING']);
    expect(replay.body.catalogChanges).toEqual({ manufacturers: [], categories: [], models: [], linkedModels: [] });
    expect(replay.body.createdWarranties).toEqual([]);
    const warranties = await db.warranty.findMany({ where: { equipmentId: { in: equipmentIds } }, orderBy: { startDate: 'asc' } });
    expect(warranties).toMatchObject(machines.map(machine => ({
      policyVersionId: null, endDate: new Date(machine.warranty.endDate),
      policySnapshot: { terms: { scope: 'Seller terms', effectiveDate: machine.handoverDate } },
    })));
  });
  it('excludes catalog additions from a row rolled back during a partial import', async () => {
    const create = app.get(RegistrationService);
    const spy = jest.spyOn(create, 'create').mockRejectedValueOnce(new Error('Failed registration'));
    const { modelId: _modelId, ...machine } = row();
    try {
      const result = await postBatch({ customerId, customerSiteId: siteId, deliveryMethod: 'STORE', allowPartial: true, rows: [{
        ...machine, modelCatalog: { manufacturerCode: 'ROLLBACK-BRAND', manufacturerName: 'Rollback Brand',
          categoryCode: 'ROLLBACK-TYPE', categoryName: 'Rollback Type', modelCode: 'ROLLBACK-MODEL', modelName: 'Rollback Model' },
      }] }).expect(201);
      expect(result.body.status).toBe('PARTIAL');
      expect(result.body.catalogChanges).toEqual({ manufacturers: [], categories: [], models: [], linkedModels: [] });
      expect(await db.equipmentManufacturer.count({ where: { tenantId, code: 'ROLLBACK-BRAND' } })).toBe(0);
      expect(await db.equipmentModel.count({ where: { tenantId, modelCode: 'ROLLBACK-MODEL' } })).toBe(0);
    } finally { spy.mockRestore(); }
  });
  it('imports the previewed model warranty once, preserves its revision on replay and rejects a stale preview', async () => {
    const body = { mode: 'APPLY', name: 'Servio Demo', terms: 'Defects only', reason: '', durationMonths: 12,
      coveredCauses: ['MANUFACTURING_DEFECT'], exclusions: [] };
    const policy = (await request(app.getHttpServer()).post(`/equipment-models/${modelId}/warranty-policies`)
      .set(headers()).send({ activate: true, body }).expect(201)).body;
    const customerAdmin = { name: 'Nguyễn An', email: 'nguyen.an@example.test' };
    const machine = { ...row(), modelWarrantyRevisionId: policy.id, purchaseDate: '2026-11-01', handoverDate: '2026-11-10',
      serviceCommitment: { source: 'SELLER_WORKBOOK', sellerHandoverStatus: 'DELIVERED', customerAdmin,
        warranty: { status: 'UNKNOWN' }, maintenance: { status: 'NO' } } };
    const input = { customerId, customerSiteId: siteId, deliveryMethod: 'STORE', allowPartial: true, rows: [machine] };
    const first = await postBatch(input).expect(201);
    expect(first.body.rows[0]).toMatchObject({ classification: 'NEW', valid: true });
    const { equipmentId, status } = first.body.registrations[0];
    expect(status).toBe('COMPLETED');
    expect(await db.warranty.findFirst({ where: { equipmentId } })).toMatchObject({ policyVersionId: policy.id,
      policySnapshot: body, startDate: new Date('2026-11-10'), endDate: new Date('2027-11-09') });
    const path = `/seller-intake/customers/${customerId}/representative`;
    await request(app.getHttpServer()).get(path).set(headers()).expect(200, { imported: true, customerAdmin });
    await request(app.getHttpServer()).get(path).set(headers(foreign)).expect(404);

    await db.modelWarrantyRevision.update({ where: { id: policy.id }, data: { isDefault: false } });
    const updated = await db.modelWarrantyRevision.create({ data: { tenantId, modelId, revision: 2,
      createdBy: actorId, status: 'PUBLISHED', isDefault: true, body: { ...body, durationMonths: 24 } } });
    const fresh = { ...machine, ...row() };
    const stale = await postBatch({ ...input, rows: [fresh] }).expect(201);
    expect(stale.body.rows[0]).toMatchObject({ valid: false, column: 'warranty' });
    const replay = await postBatch({ ...input, rows: [{ ...machine, modelWarrantyRevisionId: updated.id }] }).expect(201);
    expect(replay.body.rows[0]).toMatchObject({ classification: 'EXISTING', valid: true });
    expect(await db.warranty.findMany({ where: { equipmentId } })).toEqual([expect.objectContaining({ policyVersionId: policy.id })]);
    const next = await postBatch({ ...input, rows: [{ ...fresh, modelWarrantyRevisionId: updated.id }] }).expect(201);
    expect(await db.warranty.findFirst({ where: { equipmentId: next.body.registrations[0].equipmentId } }))
      .toMatchObject({ policyVersionId: updated.id, endDate: new Date('2028-11-09') });
  });
  it('groups independent QR reports, limits repeat browsers and hides contacts', async () => {
    const http=request(app.getHttpServer());
    const path='/public/equipment-by-qr/'+token;
    const submit=async(browserId:string,description:string)=>{
      const landing=await http.get(path).expect(200);
      return http.post(path+'/inquiries').send({browserId,issueType:'Không hoạt động',
        formToken:landing.body.formToken,contactName:'Private reporter',contactPhone:'0901234567',description,consent:true});
    };
    const browser=randomUUID();
    const first=await submit(browser,'Stopped working today');
    expect(first.status).toBe(201);
    try {
      expect((await submit(browser,'Still not working')).status).toBe(429);
      expect((await submit(randomUUID(),'Same issue today')).status).toBe(201);
      const result=await http.get(path).expect(200);
      expect(result.body.openIssues).toContain('Không hoạt động');
      expect(JSON.stringify(result.body)).not.toContain('Private reporter');
      const visitor=randomUUID();
      const quick=await http.post(path+'/inquiries').send({browserId:visitor,issueType:'Không hoạt động',
        formToken:result.body.formToken,action:'CONFIRM'}).expect(201);
      expect(quick.body.reference).toMatch(/^QR-([A-F0-9]{4}-){3}[A-F0-9]{4}$/);
      const tracked=await http.post(path+'/track').send({code:quick.body.reference}).expect(201);
      expect(tracked.body).toEqual({issueType:'Không hoạt động',status:'NEW',resolvedAt:null});
      const refresh=await http.get(path).set('x-qr-browser',visitor).expect(200);
      expect(refresh.body.cooldowns['Không hoạt động']).toBeGreaterThan(0);
      expect(await db.publicQrReport.count({where:{inquiryId:first.body.reference}})).toBe(2);
    } finally {
      await db.publicQrInquiry.delete({where:{id:first.body.reference}});
    }
  });
  it('defaults a newly issued code to the public projection and preserves a manual opt-out on replacement', async () => {
    await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .put(`/equipment/${equipmentId}/qr-codes/public`)
      .set(headers(foreign))
      .send({ enabled: true })
      .expect(404);
    await request(app.getHttpServer())
      .put(`/equipment/${equipmentId}/qr-codes/public`)
      .set(headers(otherBranch))
      .send({ enabled: true })
      .expect(404);
    const publicResult = await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(200);
    expect(Object.keys(publicResult.body).sort()).toEqual(
      [
        'issueTypes', 'openIssues',
        'formExpiresAt',
        'formToken',
        'model',
        'name',
        'notice',
        'warrantyStatus',
      ].sort(),
    );
    expect(JSON.stringify(publicResult.body)).not.toContain('PRIVATE');
    await request(app.getHttpServer()).get(`/qr/${token}`).expect(401);
    await request(app.getHttpServer())
      .put(`/equipment/${equipmentId}/qr-codes/public`)
      .set(headers())
      .send({ enabled: false })
      .expect(200);
    const replaced = await request(app.getHttpServer())
      .post(`/equipment/${equipmentId}/qr-codes`).set(headers()).expect(201);
    token = replaced.body.token;
    await request(app.getHttpServer()).get(`/public/equipment-by-qr/${token}`).expect(404);
    await request(app.getHttpServer())
      .put(`/equipment/${equipmentId}/qr-codes/public`)
      .set(headers())
      .send({ enabled: true })
      .expect(200);
  });
  it('opens public lookup for equipment without a servicing branch and omits the inquiry form', async () => {
    const item = await db.equipment.create({
      data: { tenantId, modelId, customerId, customerSiteId: unallocatedSiteId,
        assetCode: randomUUID(), serialNumber: randomUUID() },
    });
    const { body: issued } = await request(app.getHttpServer())
      .post(`/equipment/${item.id}/qr-codes`).set(headers(admin)).expect(201);
    const url = `/public/equipment-by-qr/${issued.token}`;
    const { body } = await request(app.getHttpServer()).get(url).expect(200);
    expect(body).toMatchObject({ name: 'Public model', formToken: null, formExpiresAt: null });
    await request(app.getHttpServer()).post(`${url}/inquiries`).send({
      formToken: 'old-form', contactName: 'Customer', contactPhone: '0901234567',
      description: 'Equipment has stopped operating', consent: true,
    }).expect(404);
  });
  it('records a pending inquiry once; protects contact details, customer and site access and the form capability', async () => {
    const landing = await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(200);
    const body = {
      formToken: landing.body.formToken,
      contactName: 'Customer',
      contactPhone: '0901234567',
      description: 'Equipment has stopped operating',
      consent: true,
    };
    await request(app.getHttpServer())
      .post(`/public/equipment-by-qr/${token}/inquiries`)
      .send({ ...body, consent: false })
      .expect(400);
    const responses = await Promise.all(
      [1, 2].map(() =>
        request(app.getHttpServer())
          .post(`/public/equipment-by-qr/${token}/inquiries`)
          .send(body)
          .expect(201),
      ),
    );
    expect(responses[0].body).toEqual(responses[1].body);
    expect(Object.keys(responses[0].body).sort()).toEqual([
      'reference',
      'status',
    ]);
    const id = responses[0].body.reference;
    const freshLanding = await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(200);
    const duplicate = await request(app.getHttpServer())
      .post(`/public/equipment-by-qr/${token}/inquiries`)
      .send({ ...body, formToken: freshLanding.body.formToken })
      .expect(409);
    expect(duplicate.body.code).toBe('PUBLIC_QR_DUPLICATE_OPEN_INQUIRY');
    await request(app.getHttpServer())
      .post(`/public/equipment-by-qr/${token}/inquiries`)
      .send({ ...body, description: 'Different report under same token' })
      .expect(409);
    await request(app.getHttpServer()).get('/public-qr-inquiries').expect(401);
    const reviewer=signTestAccessToken({role:'CUSTOMER_ADMIN',tenantId,customerId});
    const otherCustomer=signTestAccessToken({role:'CUSTOMER_ADMIN',tenantId,customerId:secondCustomerId});
    await request(app.getHttpServer()).get('/public-qr-inquiries').set(headers()).expect(403);
    await request(app.getHttpServer()).post(`/public-qr-inquiries/${id}/decision`).set(headers(otherCustomer))
      .send({status:'REJECTED',note:'Outside customer scope'}).expect(404);
    const userId=randomUUID();
    const asManager=(customerSiteId:string)=>signTestAccessToken({role:'CUSTOMER_SITE_MANAGER',tenantId,customerId,userId,customerSiteId,assignmentRevision:1});
    const assignment=jest.spyOn(ServiceHttpClient.prototype,'get');
    try{
      for(const assigned of [siteId,secondSiteId]){
        assignment.mockResolvedValue({tenantId,customerId,userId,customerSiteId:assigned,revision:1});
        const visible=await request(app.getHttpServer()).get('/public-qr-inquiries').set(headers(asManager(assigned))).expect(200);
        expect(visible.body.items.some((i:{id:string})=>i.id===id)).toBe(assigned===siteId);
        if(assigned!==siteId)await request(app.getHttpServer()).post(`/public-qr-inquiries/${id}/decision`).set(headers(asManager(assigned)))
          .send({status:'REJECTED',note:'Outside site scope'}).expect(404);
      }
    }finally{assignment.mockRestore()}
    const listed = await request(app.getHttpServer())
      .get('/public-qr-inquiries')
      .set(headers(reviewer))
      .expect(200);
    expect(listed.body.items.some((r: { id: string }) => r.id === id)).toBe(
      true,
    );
    expect(JSON.stringify(listed.body)).not.toContain('tokenHash');
    expect(
      (
        await request(app.getHttpServer())
          .get('/public-qr-inquiries')
          .set(headers(otherCustomer))
          .expect(200)
      ).body.total,
    ).toBe(0);
    await request(app.getHttpServer())
      .post(`/public-qr-inquiries/${id}/decision`)
      .set(headers(reviewer))
      .send({
        status: 'ACKNOWLEDGED',
        note: 'Called contact and verified machine',
      })
      .expect(201);
    await request(app.getHttpServer())
      .post(`/public-qr-inquiries/${id}/decision`)
      .set(headers(reviewer))
      .send({ status: 'REJECTED', note: 'Cannot overwrite prior decision' })
      .expect(409);
    const serviceRequestId=randomUUID();
    const post=jest.spyOn(ServiceHttpClient.prototype,'post').mockRejectedValueOnce(new Error('timeout')).mockResolvedValue({serviceRequestId});
    const forward=()=>request(app.getHttpServer()).post(`/public-qr-inquiries/${id}/decision`).set(headers(reviewer))
      .send({status:'FORWARD',note:'Please repair this machine',priority:'HIGH'});
    try{
      await forward().expect(503);
      const context=await request(app.getHttpServer()).get(`/public-qr-inquiries/${id}/forward-context`).set(headers(reviewer)).expect(200);
      expect(context.body).not.toHaveProperty('contactPhone');
      expect(context.body.resolutionNote).toBe('Please repair this machine');
      for(let n=0;n<2;n++) expect((await forward().expect(201)).body.serviceRequestId).toBe(serviceRequestId);
      expect(post).toHaveBeenCalledTimes(2);
    }finally{post.mockRestore()}
  });
  it('invalidates public access on equipment movement and QR revocation', async () => {
    await db.equipment.update({
      where: { id: equipmentId },
      data: { snapshotVersion: { increment: 1 } },
    });
    await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(404);
    await request(app.getHttpServer())
      .put(`/equipment/${equipmentId}/qr-codes/public`)
      .set(headers())
      .send({ enabled: true })
      .expect(200);
    const landing = await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${token}`)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/equipment/${equipmentId}/qr-codes`)
      .set(headers())
      .expect(204);
    await request(app.getHttpServer())
      .post(`/public/equipment-by-qr/${token}/inquiries`)
      .send({
        formToken: landing.body.formToken,
        contactName: 'Customer',
        contactPhone: '0901234567',
        description: 'Equipment stopped',
        consent: true,
      })
      .expect(404);
  });
  it('rejects malformed and expired form capabilities; suspension closes public access idempotently', async () => {
    const testToken = randomBytes(32).toString('base64url');
    await db.equipmentQrCode.create({
      data: {
        tenantId,
        equipmentId,
        token: testToken,
        publicEnabled: true,
        publicEquipmentVersion: 1,
        publicBranchId: branchId,
      },
    });
    const landing = await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${testToken}`)
      .expect(200);
    const body = {
      contactName: 'Customer',
      contactPhone: '0901234567',
      description: 'Please inspect equipment',
      consent: true,
    };
    for (const formToken of [
      'x.' + 'é'.repeat(43),
      landing.body.formToken.slice(0, -2) + '**',
    ]) {
      await request(app.getHttpServer())
        .post(`/public/equipment-by-qr/${testToken}/inquiries`)
        .send({ ...body, formToken })
        .expect(404);
    }
    const expired = Buffer.from(
      JSON.stringify({
        qrId: (
          await db.equipmentQrCode.findUniqueOrThrow({
            where: { token: testToken },
          })
        ).id,
        exp: 1,
        nonce: 'expired',
      }),
    ).toString('base64url');
    const signature = createHmac(
      'sha256',
      app.get(ConfigService).getOrThrow<string>('JWT_ACCESS_SECRET'),
    )
      .update(`pbl6.public-qr-intake.v1:${expired}`)
      .digest('base64url');
    await request(app.getHttpServer())
      .post(`/public/equipment-by-qr/${testToken}/inquiries`)
      .send({ ...body, formToken: `${expired}.${signature}` })
      .expect(404);
    const e = {
      eventId: randomUUID(),
      eventType: 'TenantStatusChanged',
      eventVersion: 1,
      producer: 'organization-service',
      tenantId,
      aggregateType: 'Tenant',
      aggregateId: tenantId,
      occurredAt: new Date().toISOString(),
      correlationId: null,
      payload: {
        tenantId,
        code: 'TEST',
        status: 'SUSPENDED',
        previousStatus: 'ACTIVE',
        changedAt: new Date().toISOString(),
      },
    };
    await app.get(PublicQrTenantConsumer).handle(e);
    await app.get(PublicQrTenantConsumer).handle(e);
    await request(app.getHttpServer())
      .get(`/public/equipment-by-qr/${testToken}`)
      .expect(404);
  });
});
