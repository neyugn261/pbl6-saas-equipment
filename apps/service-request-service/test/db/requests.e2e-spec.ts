import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { FIXTURE_BRANCH } from '@pbl6/testing';
import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import type { RoleCode } from '@pbl6/auth';
import type {
  EventEnvelope,
  WorkOrderCancelledV2,
  WorkOrderCompletedV2,
  WorkOrderCreatedV1,
} from '@pbl6/event-contracts';
import { signTestAccessToken } from '@pbl6/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { FakeAssetClient } from '../../src/asset/fake-asset.client';
import { FakeInventoryClient } from '../../src/inventory/fake-inventory.client';
import { WorkOrderEventsConsumer } from '../../src/events/work-order-events.consumer';
import { PrismaService } from '../../src/prisma/prisma.service';
import { ServiceRequestsService } from '../../src/service-requests/service-requests.service';
import { Prisma } from '../../src/generated/prisma/client';
import { createTestApp, resetDatabase } from './support/test-app';

describe('Service Requests (e2e, service_request_test_db)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let assets: FakeAssetClient;
  let inventory: FakeInventoryClient;
  let tenantA: string;
  let tenantB: string;
  let customerA: string;
  let customerB: string;
  let equipmentId: string;

  beforeAll(async () => {
    ({ app, prisma, assets, inventory } = await createTestApp());
  });

  afterAll(async () => {
    await app?.close();
  });

  beforeEach(async () => {
    await resetDatabase(prisma);
    tenantA = randomUUID();
    tenantB = randomUUID();
    customerA = randomUUID();
    customerB = randomUUID();
    equipmentId = randomUUID();
    assets.equipment.clear();
    assets.warranties.clear();
    assets.equipment.set(equipmentId, {
      id: equipmentId,
      customerId: customerA,
      customerSiteId: randomUUID(),
      locationId: null,
      assetCode: 'TEST-EQUIPMENT',
      status: 'ACTIVE',
    });
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'IN_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2027-10-23',
    });
  });

  const authorization = (
    role: RoleCode,
    tenantId: string,
    customerId?: string,
  ) =>
    `Bearer ${signTestAccessToken({
      role,
      tenantId,
      ...(customerId ? { customerId } : {}),
    })}`;

  const staff = (tenantId = tenantA) =>
    request
      .agent(app.getHttpServer())
      .set('authorization', authorization('SERVICE_MANAGER', tenantId));

  const customerActor = (tenantId = tenantA, customerId = customerA) =>
    request
      .agent(app.getHttpServer())
      .set(
        'authorization',
        authorization('CUSTOMER_ADMIN', tenantId, customerId),
      );

  const createRequest = (title: string, type = 'REPAIR') =>
    customerActor().post('/service-requests').send({
      equipmentId,
      type,
      title,
      description: 'Created by the database-backed e2e test.',
    });

  // Independent approval and estimate APIs remain available on historical inspections.
  async function legacyInspection(title: string) {
    const created = await createRequest(title).expect(201);
    await prisma.serviceRequest.update({
      where: { id: created.body.id },
      data: { type: 'INSPECTION', onsite: false },
    });
    return created;
  }

  it.each(['WARRANTY', 'INSPECTION', 'MAINTENANCE'])('rejects new customer requests of type %s', async type => {
    await createRequest('Unsupported need', type).expect(400);
  });

  it.each(['REPAIR', 'WARRANTY'])('requires technician diagnosis for %s', async type => {
    const created = await createRequest('Onsite service', 'REPAIR').expect(201);
    if (type === 'WARRANTY') {
      // Simulate a record created before the customer selection was narrowed.
      await prisma.serviceRequest.update({ where: { id: created.body.id }, data: { type } });
    }
    const route = '/service-requests/' + created.body.id;
    await staff().post(route + '/review').expect(200);
    const { body } = await staff().get(route).expect(200);
    expect(body.onsite).toBe(true);
    for (const action of ['accept', 'assess-warranty', 'create-estimate'])
      expect(body.allowedActions).not.toContain(action);
    await staff().post(route + '/accept').expect(409);
    await staff().post(route + '/estimates').send(estimateInput).expect(409);
    expect(await prisma.costEstimate.count()).toBe(0);
  });

  it('routes a reopened historical repair back to technician assignment', async () => {
    const created = await createRequest('Legacy repair', 'REPAIR').expect(201);
    const route = '/service-requests/' + created.body.id;
    await staff().post(route + '/review').expect(200);
    await prisma.serviceRequest.update({
      where: { id: created.body.id },
      data: { onsite: false, status: 'RESOLVED' },
    });
    await customerActor().post(route + '/reopen').send({ reason: 'Still noisy' }).expect(200);
    const { body } = await staff().get(route).expect(200);
    expect(body).toMatchObject({ onsite: true, status: 'REVIEWING' });
    await staff().post(route + '/accept').expect(409);
  });

  const reviewAndAccept = async (requestId: string) => {
    await staff().post(`/service-requests/${requestId}/review`).expect(200);
    await staff().post(`/service-requests/${requestId}/accept`).expect(200);
  };
  it('allows customer request creation and denies it to Service Managers', async () => {
    const body = {
      equipmentId,
      type: 'REPAIR',
      title: 'Customer request',
      description: 'Created by the customer account.',
    };

    await staff().post('/service-requests').send(body).expect(403);
    const created = await customerActor().post('/service-requests').send(body).expect(201);
    expect(created.body.customerId).toBe(customerA);
    expect(created.body.requesterId).not.toBeUndefined();
  });

  it('enforces queue scope over JWT/HTTP and counts only current unresolved rows', async () => {
    const row = await prisma.serviceRequest.create({ data: {
      tenantId: tenantA, branchId: FIXTURE_BRANCH, customerId: customerA, equipmentId,
      requesterId: randomUUID(), requestNo: 'SR-QUEUE', type: 'REPAIR', title: 'Queue', description: 'Queue',
      status: 'ACCEPTED', resolutionResult: 'UNRESOLVED',
    } });
    const url = '/service-requests?followUp=UNRESOLVED&page=1&pageSize=5';
    expect((await staff().get(url).expect(200)).body.total).toBe(1);
    expect((await staff(tenantB).get(url).expect(200)).body.total).toBe(0);
    await request(app.getHttpServer()).get(url).expect(401);
    await request(app.getHttpServer()).get(url).set('authorization', authorization('CUSTOMER_USER', tenantA, customerA)).expect(403);
    await staff().get('/service-requests?unallocated=true').expect(403);
    await prisma.serviceRequest.update({ where: { id: row.id }, data: { branchId: randomUUID() } });
    expect((await staff().get(url).expect(200)).body.total).toBe(0);
    await prisma.serviceRequest.update({ where: { id: row.id }, data: { branchId: null } });
    const admin = request.agent(app.getHttpServer()).set('authorization', authorization('TENANT_ADMIN', tenantA));
    expect((await admin.get('/service-requests?unallocated=true').expect(200)).body.total).toBe(1);
  });
  it('serializes simultaneous branch allocation and rejects a stale retry without duplicate history', async () => {
    const row = await prisma.serviceRequest.create({ data: {
      tenantId: tenantA, customerId: customerA, equipmentId, requesterId: randomUUID(),
      requestNo: 'SR-ALLOCATE', type: 'REPAIR', title: 'Queue', description: 'Queue', status: 'NEW',
    } });
    const allocate = () => request(app.getHttpServer()).patch(`/service-requests/${row.id}/branch`)
      .set('authorization', authorization('TENANT_ADMIN', tenantA))
      .send({ branchId: FIXTURE_BRANCH, expectedBranchId: null, reason: 'Phân bổ xử lý' });
    const responses = await Promise.all([allocate(), allocate()]);
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await allocate()).status).toBe(409);
    expect(await prisma.requestStatusHistory.count({ where: { requestId: row.id } })).toBe(1);
    expect((await request(app.getHttpServer()).get('/service-requests?unallocated=true')
      .set('authorization', authorization('TENANT_ADMIN', tenantA)).expect(200)).body.total).toBe(0);
  });
  it('keeps internal event reasons out of customer history and identifies closure actor without claiming report consent', async () => {
    const row = await prisma.serviceRequest.create({ data: {
      tenantId: tenantA, branchId: FIXTURE_BRANCH, customerId: customerA, equipmentId,
      requesterId: randomUUID(), requestNo: 'SR-CLOSURE-AUDIT', type: 'REPAIR', title: 'Closure', description: 'Closure',
      status: 'RESOLVED', resolutionResult: 'PARTIALLY_RESOLVED',
    } });
    await prisma.requestStatusHistory.create({ data: { tenantId: tenantA, requestId: row.id,
      oldStatus: 'PROCESSING', newStatus: 'RESOLVED', changedBy: null, reason: 'PRIVATE DIAGNOSTIC' } });
    const history = await request(app.getHttpServer()).get(`/service-requests/${row.id}/history`)
      .set('authorization', authorization('CUSTOMER_ADMIN', tenantA, customerA)).expect(200);
    expect(JSON.stringify(history.body)).not.toContain('PRIVATE DIAGNOSTIC');
    expect(JSON.stringify((await staff().get(`/service-requests/${row.id}/history`).expect(200)).body)).toContain('PRIVATE DIAGNOSTIC');
    await staff().post(`/service-requests/${row.id}/confirm`).expect(200);
    const closed = await prisma.serviceRequest.findUniqueOrThrow({ where: { id: row.id } });
    const detail = (await staff().get(`/service-requests/${row.id}`).expect(200)).body;
    expect(detail.confirmation).toMatchObject({ kind: 'REQUEST_CLOSURE', actorId: closed.confirmedBy });
    expect(detail.followUp).toBeNull();
    expect(detail.confirmation).not.toHaveProperty('customerApproved');
    await request(app.getHttpServer()).get(`/service-requests/${row.id}`)
      .set('authorization', authorization('CUSTOMER_ADMIN', tenantA, customerB)).expect(404);
  });
  const customer = (customerId = customerA, role: RoleCode = 'CUSTOMER_ADMIN') =>
    request
      .agent(app.getHttpServer())
      .set('authorization', authorization(role, tenantA, customerId));

  it('keeps optional replies separate from chat until a reviewer confirms the latest information', async () => {
    const created = await createRequest('Optional information', 'REPAIR').expect(201);
    const route = '/service-requests/' + created.body.id;
    await staff().post(route + '/review').expect(200);
    await staff().post(route + '/request-info').send({ reason: 'Mã lỗi?\nThời điểm?\nKhung giờ?' }).expect(200);
    const { infoRequest, allowedActions } = (await customer().get(route).expect(200)).body;
    expect(allowedActions).toContain('submit-info');
    expect(infoRequest.items.map((item: { prompt: string }) => item.prompt)).toEqual(['Mã lỗi?', 'Thời điểm?', 'Khung giờ?']);
    expect((await customer().get(route + '/comments').expect(200)).body).toEqual([]);
    const { revision, items } = infoRequest;
    const answer = { itemId: items[0].id, answer: 'E12' };
    const body = { revision, answers: [answer] };
    await customer(customerB).post(route + '/info-response').send(body).expect(404);
    await staff().post(route + '/info-response').send(body).expect(403);
    await customer().post(route + '/confirm-info').send({ revision }).expect(403);
    for (const answers of [[], [answer, answer], [{ ...answer, answer: ' ' }], [{ ...answer, itemId: randomUUID() }]]) {
      await customer().post(route + '/info-response').send({ revision, answers }).expect(400);
    }
    await customer().post(route + '/info-response').send(body).expect(200);
    await customer().post(route + '/info-response').send(body).expect(409);
    await staff().post(route + '/confirm-info').send({ revision }).expect(409);
    await staff().post(route + '/request-info').send({ reason: 'Người liên hệ?' }).expect(200);
    await customer().post(route + '/comments').send({ content: 'Hello' }).expect(201);
    await staff().post(route + '/comments').send({ content: 'Thanks', visibility: 'CUSTOMER' }).expect(201);
    expect((await customer().get(route + '/comments').expect(200)).body).toHaveLength(2);
    const pending = (await staff().get(route).expect(200)).body;
    expect(pending.status).toBe('AWAITING_INFO');
    expect(pending.allowedActions).toContain('confirm-info');
    expect(pending.infoRequest.items).toHaveLength(4);
    expect(pending.infoRequest.items[0].answer).toBe('E12');
    expect(pending.infoRequest.items[1].answer).toBeNull();
    expect(await prisma.outboxEvent.count({ where: { aggregateId: created.body.id, eventType: 'ServiceRequestInfoUpdated' } })).toBe(2);
    await staff().post(route + '/confirm-info').send({ revision: pending.infoRequest.revision }).expect(200);
    const confirmed = (await customer().get(route).expect(200)).body;
    expect(confirmed.status).toBe('REVIEWING');
    expect(confirmed.infoRequest.completedAt).toBeTruthy();
    expect(confirmed.allowedActions).not.toContain('submit-info');
    await customer().post(route + '/info-response').send(body).expect(409);
    await staff().post(route + '/request-info').send({ reason: 'Vị trí máy?' }).expect(200);
    const latest = (await customer().get(route).expect(200)).body.infoRequest;
    expect(latest.items[0].answer).toBe('E12');
    expect(latest.responded).toBe(false);
    expect(latest.completedAt).toBeNull();
    const userId = randomUUID();
    const assignment = jest.spyOn(ServiceHttpClient.prototype, 'get');
    try {
      const siteReply = (customerSiteId: string) => {
        assignment.mockResolvedValueOnce({ tenantId: tenantA, customerId: customerA, userId, customerSiteId, revision: 1 });
        const token = signTestAccessToken({ role: 'CUSTOMER_SITE_MANAGER', tenantId: tenantA, customerId: customerA, userId, customerSiteId, assignmentRevision: 1 });
        return request(app.getHttpServer()).post(route + '/info-response').set('authorization', 'Bearer ' + token)
          .send({ revision: latest.revision, answers: [{ itemId: latest.items[4].id, answer: 'Tầng 1' }] });
      };
      await siteReply(randomUUID()).expect(404);
      const res = await siteReply(assets.equipment.get(equipmentId)!.customerSiteId!).expect(200);
      expect(res.body.infoRequest.responded).toBe(true);
      expect(res.body.infoRequest.items[0].answer).toBe('E12');
    } finally {
      assignment.mockRestore();
    }
  });

  it('accepts photos without text, transfers staged images once and scopes reads to the request', async () => {
    const userId = randomUUID();
    const actor = request.agent(app.getHttpServer()).set('authorization', 'Bearer ' + signTestAccessToken({
      userId, tenantId: tenantA, customerId: customerA, role: 'CUSTOMER_ADMIN',
    }));
    const row = (await createRequest('Photo question', 'REPAIR').expect(201)).body;
    const route = '/service-requests/' + row.id;
    await staff().post(route + '/review').expect(200);
    await staff().post(route + '/request-info').send({ reason: 'Mã lỗi?\nẢnh màn hình?' }).expect(200);
    const info = (await actor.get(route).expect(200)).body.infoRequest;
    const env = jest.replaceProperty(process, 'env', {
      ...process.env, MINIO_ENDPOINT: 'storage.test', MINIO_ACCESS_KEY: randomUUID(), MINIO_SECRET_KEY: randomUUID(),
    });
    const stored = new Map<string, Uint8Array>();
    const storage = jest.spyOn(S3Client.prototype, 'send').mockImplementation((async (cmd: unknown) => {
      if (cmd instanceof PutObjectCommand) stored.set(cmd.input.Key!, cmd.input.Body as Uint8Array);
      if (cmd instanceof GetObjectCommand) return { Body: { transformToByteArray: async () => stored.get(cmd.input.Key!) } };
      return {};
    }) as typeof S3Client.prototype.send);
    try {
      const upload = (data: Buffer) => actor.post('/issue-reports/attachments')
        .field('equipmentId', equipmentId).attach('file', data, 'screen.png');
      await upload(Buffer.from('not an image')).expect(400);
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aZkAAAAASUVORK5CYII=', 'base64');
      const { id } = (await upload(png).expect(201)).body;
      const path = route + '/info-photos/' + id;
      const reply = { itemId: info.items[1].id, photoIds: [id] };
      const body = { revision: info.revision, answers: [reply] };
      await actor.get(path).expect(404);
      await customer().post(route + '/info-response').send(body).expect(400);
      await actor.post(route + '/info-response').send({ ...body, answers: [reply, { ...reply, itemId: info.items[0].id }] }).expect(400);
      await actor.post(route + '/info-response').send(body).expect(200);
      expect(await prisma.issuePhoto.count({ where: { id } })).toBe(0);
      const sent = (await staff().get(route).expect(200)).body.infoRequest;
      expect(sent.items[0].photoIds).toEqual([]);
      expect(sent.items[1]).toMatchObject({ answer: null, photoIds: [id] });
      await actor.post(route + '/info-response').send({ ...body, revision: sent.revision }).expect(400);
      await customer(customerB).get(path).expect(404);
      await staff(tenantB).get(path).expect(404);
      await staff().get('/service-requests/' + randomUUID() + '/info-photos/' + id).expect(404);
      expect((await staff().get(path).expect(200)).body).toEqual(png);
      const more = await actor.post(route + '/info-response').send({
        revision: sent.revision, answers: [{ itemId: reply.itemId, answer: 'E12' }],
      }).expect(200);
      expect(more.body.infoRequest.items[1].photoIds).toEqual([id]);
      await staff().post(route + '/confirm-info').send({ revision: more.body.infoRequest.revision }).expect(200);
      await actor.get(path).expect('Content-Type', /image\/png/).expect(200);
    } finally {
      storage.mockRestore();
      env.restore();
    }
  });

  const workOrderCreated = (
    requestId: string,
  ): EventEnvelope<WorkOrderCreatedV1> => {
    const workOrderId = randomUUID();
    return {
      eventId: randomUUID(),
      eventType: 'WorkOrderCreated',
      eventVersion: 1,
      producer: 'workorder-service',
      tenantId: tenantA,
      aggregateType: 'WorkOrder',
      aggregateId: workOrderId,
      occurredAt: new Date().toISOString(),
      correlationId: null,
      payload: {
        workOrderId,
        workOrderNo: `WO-${workOrderId.slice(0, 8)}`,
        serviceRequestId: requestId,
        maintenanceTaskId: null,
        equipmentId,
        customerId: customerA,
        type: 'REPAIR',
        priority: 'NORMAL',
      },
    };
  };

  const workOrderCancelled = (
    requestId: string,
    cancelServiceRequest: boolean,
    workOrderId: string = randomUUID(),
  ): EventEnvelope<WorkOrderCancelledV2> => {
    return {
      eventId: randomUUID(),
      eventType: 'WorkOrderCancelled',
      eventVersion: 2,
      producer: 'workorder-service',
      tenantId: tenantA,
      aggregateType: 'WorkOrder',
      aggregateId: workOrderId,
      occurredAt: new Date().toISOString(),
      correlationId: null,
      payload: {
        workOrderId,
        workOrderNo: `WO-${workOrderId.slice(0, 8)}`,
        serviceRequestId: requestId,
        maintenanceTaskId: null,
        equipmentId,
        reason: 'Cancelled by the test',
        cancelledAt: new Date().toISOString(),
        cancelServiceRequest,
      },
    };
  };

  const completion = (
    event: EventEnvelope<WorkOrderCreatedV1>,
    result: WorkOrderCompletedV2['result'] = 'RESOLVED',
  ): EventEnvelope<WorkOrderCompletedV2> => ({
    ...event,
    eventId: randomUUID(),
    eventType: 'WorkOrderCompleted',
    eventVersion: 2,
    payload: {
      ...event.payload,
      serviceReportId: randomUUID(),
      result,
      completedAt: new Date().toISOString(),
      customerSummary: 'Safe customer outcome',
    },
  });

  const estimateInput = {
    items: [
      {
        itemType: 'LABOR',
        description: 'Assessment',
        quantity: '1',
        unitPrice: '0.10',
      },
    ],
  };

  const draftEstimate = async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'NO_WARRANTY',
      warrantyId: null,
      endDate: null,
    });
    const created = await legacyInspection('M2 hardening estimate');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send(estimateInput)
      .expect(201);
    return {
      requestId: created.body.id as string,
      estimateId: draft.body.id as string,
    };
  };

  const expiredEstimate = async (legacy = false) => {
    const ids = await draftEstimate();
    await staff().post(`/estimates/${ids.estimateId}/send`).expect(200);
    await prisma.costEstimate.update({
      where: { id: ids.estimateId },
      data: {
        validUntil: new Date('2000-01-01T00:00:00.000Z'),
        ...(legacy ? { status: 'EXPIRED' } : {}),
      },
    });
    return ids;
  };

  const expectExpirationHistory = async (requestId: string) => {
    const where = {
      requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL', newStatus: 'REVIEWING',
    };
    const history = await prisma.requestStatusHistory.findMany({ where });
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({
      changedBy: null, reason: 'Báo giá hết hạn, cần thống nhất lại chi phí.',
    });
    const events = await prisma.outboxEvent.findMany({ where: {
      aggregateId: requestId, eventType: 'ServiceRequestStatusChanged',
      payload: { path: ['data', 'fromStatus'], equals: 'AWAITING_CUSTOMER_APPROVAL' },
    } });
    expect(events).toHaveLength(1);
    expect(events[0].payload).toMatchObject({ data: {
      serviceRequestId: requestId, fromStatus: 'AWAITING_CUSTOMER_APPROVAL',
      toStatus: 'REVIEWING', changedBy: null, reason: history[0].reason,
    } });
  };

  // Run all real SQL, then fail at the transaction boundary to prove rollback.
  const failNextCommit = () => {
    const original = prisma.$transaction.bind(prisma);
    return jest.spyOn(prisma, '$transaction').mockImplementationOnce(((
      work: (tx: Prisma.TransactionClient) => Promise<unknown>,
    ) =>
      original(async (tx) => {
        await work(tx);
        throw new Error('Injected pre-commit failure');
      })) as unknown as typeof prisma.$transaction);
  };

  it('hides another tenant and another customer request as not found', async () => {
    const created = await createRequest('Scoped request').expect(201);

    const otherTenant = await staff(tenantB)
      .get(`/service-requests/${created.body.id}`)
      .expect(404);
    expect(otherTenant.body.code).toBe('NOT_FOUND');
    await staff(tenantB)
      .get(`/internal/service-requests/${created.body.id}`)
      .expect(404);

    const otherCustomer = await request(app.getHttpServer())
      .get(`/service-requests/${created.body.id}`)
      .set('authorization', authorization('CUSTOMER_ADMIN', tenantA, customerB))
      .expect(404);
    expect(otherCustomer.body.code).toBe('NOT_FOUND');
  });

  it('derives the staff customer from equipment and keeps the new request warranty unchecked', async () => {
    const created = await createRequest('New request').expect(201);

    expect(created.body).toMatchObject({
      customerId: customerA,
      equipmentId,
      status: 'NEW',
      warrantyCheck: null,
    });
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({
      warrantyCheckResult: null,
      warrantyId: null,
      warrantyCheckedBy: null,
      warrantyCheckedAt: null,
    });
  });

  it('treats percent and underscore as literal search characters', async () => {
    const percentMatch = await createRequest('Pump 100% marker').expect(201);
    await createRequest('Pump 100x marker').expect(201);
    const underscoreMatch =
      await createRequest('Pump Code_A marker').expect(201);
    await createRequest('Pump CodeXA marker').expect(201);

    const percentSearch = await staff()
      .get('/service-requests')
      .query({ q: '100%' })
      .expect(200);
    expect(
      percentSearch.body.items.map((item: { id: string }) => item.id),
    ).toEqual([percentMatch.body.id]);

    const underscoreSearch = await staff()
      .get('/service-requests')
      .query({ q: 'Code_A' })
      .expect(200);
    expect(
      underscoreSearch.body.items.map((item: { id: string }) => item.id),
    ).toEqual([underscoreMatch.body.id]);
  });

  it('assigns unique request numbers when requests are created concurrently', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        createRequest(`Concurrent request ${index}`).expect(201),
      ),
    );
    const requestNumbers = results.map((result) => result.body.requestNo);

    expect(new Set(requestNumbers).size).toBe(results.length);
  });

  it('creates and updates draft estimates with exact decimal totals and hides drafts from customers', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Estimate draft');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'PART',
            description: 'Invalid quantity',
            quantity: '-1',
            unitPrice: '12',
          },
        ],
      })
      .expect(400);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'OTHER',
            description: 'Filter',
            quantity: '2',
            unitPrice: '1250.10',
          },
        ],
      })
      .expect(201);
    expect(draft.body).toMatchObject({
      revisionNo: 1,
      status: 'DRAFT',
      totalAmount: '2500.20',
      items: [{ quantity: '2.00', unitPrice: '1250.10', amount: '2500.20' }],
    });

    await customer()
      .get(`/service-requests/${created.body.id}/estimates`)
      .expect(200, []);
    await customer(customerB)
      .get(`/service-requests/${created.body.id}/estimates`)
      .expect(404);
    const customerDetail = await customer()
      .get(`/service-requests/${created.body.id}`)
      .expect(200);
    expect(customerDetail.body.liveEstimate).toBeNull();
    await customer(customerB)
      .put(`/estimates/${draft.body.id}`)
      .send({
        items: [
          {
            itemType: 'PART',
            description: 'IDOR attempt',
            quantity: '1',
            unitPrice: '1',
          },
        ],
      })
      .expect(403);
    await customer(customerB, 'CUSTOMER_ADMIN')
      .post(`/estimates/${draft.body.id}/approve`)
      .expect(404);
    await request(app.getHttpServer())
      .post(`/service-requests/${created.body.id}/estimates`)
      .set('authorization', authorization('DISPATCHER', tenantA))
      .send({
        items: [
          {
            itemType: 'PART',
            description: 'Missing permission',
            quantity: '1',
            unitPrice: '1',
          },
        ],
      })
      .expect(403);

    const updated = await staff()
      .put(`/estimates/${draft.body.id}`)
      .send({
        notes: 'Updated draft',
        items: [
          {
            itemType: 'LABOR',
            description: 'Inspection',
            quantity: '3',
            unitPrice: '100.50',
          },
        ],
      })
      .expect(200);
    expect(updated.body).toMatchObject({
      totalAmount: '301.50',
      notes: 'Updated draft',
      items: [{ quantity: '3.00', amount: '301.50' }],
    });
    await staff()
      .put(`/estimates/${draft.body.id}`)
      .send({
        items: [
          {
            itemType: 'PART',
            description: 'Precision overflow',
            quantity: '1',
            unitPrice: '1.001',
          },
        ],
      })
      .expect(400);
    const concurrentUpdates = await Promise.all([
      staff()
        .put(`/estimates/${draft.body.id}`)
        .send({
          items: [
            {
              itemType: 'OTHER',
              description: 'Concurrent update A',
              quantity: '2',
              unitPrice: '10',
            },
          ],
        }),
      staff()
        .put(`/estimates/${draft.body.id}`)
        .send({
          items: [
            {
              itemType: 'OTHER',
              description: 'Concurrent update B',
              quantity: '3',
              unitPrice: '10',
            },
          ],
        }),
    ]);
    expect(concurrentUpdates.map(({ status }) => status)).toEqual([200, 200]);
    const persistedItems = await prisma.costEstimateItem.findMany({
      where: { estimateId: draft.body.id },
    });
    expect(persistedItems).toHaveLength(1);
    expect(['Concurrent update A', 'Concurrent update B']).toContain(
      persistedItems[0].description,
    );
    await staff().delete(`/estimates/${draft.body.id}`).expect(204);
  });

  it('serializes concurrent estimate revision allocation and enforces one live estimate', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Concurrent estimate');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const input = {
      items: [
        {
          itemType: 'LABOR',
          description: 'Assessment',
          quantity: '1',
          unitPrice: '0',
        },
      ],
    };
    const responses = await Promise.all(
      Array.from({ length: 2 }, () =>
        staff()
          .post(`/service-requests/${created.body.id}/estimates`)
          .send(input),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect(
      await prisma.costEstimate.count({
        where: { requestId: created.body.id, status: 'DRAFT' },
      }),
    ).toBe(1);
  });

  it('sends and approves an out-of-warranty estimate atomically with request history', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Estimate approval');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'LABOR',
            description: 'Repair',
            quantity: '1',
            unitPrice: '1200',
          },
        ],
      })
      .expect(201);
    await staff().post(`/estimates/${draft.body.id}/send`).expect(200);
    await staff()
      .put(`/estimates/${draft.body.id}`)
      .send({
        items: [
          {
            itemType: 'LABOR',
            description: 'Sent estimate must not change',
            quantity: '1',
            unitPrice: '1',
          },
        ],
      })
      .expect(409);
    await staff().delete(`/estimates/${draft.body.id}`).expect(409);

    const approved = await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${draft.body.id}/approve`)
      .expect(200);
    expect(approved.body.status).toBe('APPROVED');
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'ACCEPTED' });
    expect(
      await prisma.requestStatusHistory.count({
        where: {
          requestId: created.body.id,
          oldStatus: 'AWAITING_CUSTOMER_APPROVAL',
          newStatus: 'ACCEPTED',
        },
      }),
    ).toBe(1);
  });

  it('prices PART lines from the catalogue, blocks stale prices and publishes approved parts', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const partId = randomUUID();
    const unpricedId = randomUUID();
    const inactiveId = randomUUID();
    const part = {
      id: partId,
      sku: 'FLT-01',
      name: 'Lọc gió',
      unit: 'cái',
      status: 'ACTIVE',
      allowFractional: false,
      standardPrice: '150000.00',
      pricingVersion: 3,
      currency: 'VND',
    };
    inventory.parts.clear();
    inventory.parts.set(partId, part);
    inventory.parts.set(unpricedId, { ...part, id: unpricedId, sku: 'NO-PRICE', standardPrice: null });
    inventory.parts.set(inactiveId, { ...part, id: inactiveId, sku: 'OLD', status: 'INACTIVE' });
    const created = await legacyInspection('Catalogue priced estimate');
    const requestId = created.body.id as string;
    await staff().post(`/service-requests/${requestId}/review`).expect(200);
    const estimates = `/service-requests/${requestId}/estimates`;
    const labor = { itemType: 'LABOR', description: 'Công sửa', quantity: '1', unitPrice: '200000' };
    const rejected = async (items: unknown[], status: number, code: string) => {
      const response = await staff().post(estimates).send({ items }).expect(status);
      expect(response.body.code).toBe(code);
      return response;
    };

    await rejected([{ itemType: 'PART', description: 'Free text', quantity: '1', unitPrice: '1' }], 422, 'ESTIMATE_PART_REQUIRED');
    await rejected([{ ...labor, partId }], 400, 'ESTIMATE_PART_ONLY_FOR_PART_LINES');
    await rejected([{ itemType: 'PART', partId: randomUUID(), quantity: '1' }], 422, 'ESTIMATE_PART_NOT_FOUND');
    await rejected([{ itemType: 'PART', partId: unpricedId, quantity: '1' }], 422, 'ESTIMATE_PART_PRICE_MISSING');
    await rejected([{ itemType: 'PART', partId: inactiveId, quantity: '1' }], 422, 'ESTIMATE_PART_INACTIVE');
    await rejected([{ itemType: 'PART', partId, quantity: '1.5' }], 422, 'ESTIMATE_PART_FRACTIONAL_QUANTITY');
    await rejected(
      [{ itemType: 'PART', partId, quantity: '1' }, { itemType: 'PART', partId: partId.toUpperCase(), quantity: '1' }],
      422,
      'ESTIMATE_PART_DUPLICATE',
    );
    const stale = await rejected([{ itemType: 'PART', partId, quantity: '1', unitPrice: '1' }], 409, 'ESTIMATE_PART_PRICE_CHANGED');
    expect(stale.body.details).toEqual([
      { partId, sku: 'FLT-01', estimatePrice: '1.00', catalogPrice: '150000.00' },
    ]);
    const usd = await staff()
      .post(estimates)
      .send({ currency: 'USD', items: [{ itemType: 'PART', partId, quantity: '1' }] })
      .expect(422);
    expect(usd.body.code).toBe('ESTIMATE_CURRENCY_MISMATCH');

    const draft = await staff()
      .post(estimates)
      .send({ items: [{ itemType: 'PART', partId, quantity: '2', description: 'ignored' }, labor] })
      .expect(201);
    expect(draft.body).toMatchObject({
      totalAmount: '500000.00',
      items: expect.arrayContaining([
        expect.objectContaining({
          itemType: 'PART',
          description: 'FLT-01 · Lọc gió',
          quantity: '2.00',
          unitPrice: '150000.00',
          amount: '300000.00',
          partId,
          partSku: 'FLT-01',
          partUnit: 'cái',
          catalogPricingVersion: 3,
        }),
      ]),
    });

    // The catalogue price changes after the draft was saved: sending is blocked.
    inventory.parts.set(partId, { ...part, standardPrice: '175000.00', pricingVersion: 4 });
    const blocked = await staff().post(`/estimates/${draft.body.id}/send`).expect(409);
    expect(blocked.body.code).toBe('ESTIMATE_PART_PRICE_CHANGED');
    expect(blocked.body.details).toEqual([
      expect.objectContaining({ partId, estimatePrice: '150000.00', catalogPrice: '175000.00' }),
    ]);
    const refreshed = await staff()
      .put(`/estimates/${draft.body.id}`)
      .send({ items: [{ itemType: 'PART', partId, quantity: '2', unitPrice: '175000' }, labor] })
      .expect(200);
    expect(refreshed.body.totalAmount).toBe('550000.00');
    await staff().post(`/estimates/${draft.body.id}/send`).expect(200);

    // Sent and approved prices never follow later catalogue changes.
    inventory.parts.set(partId, { ...part, standardPrice: '999999.00', pricingVersion: 5 });
    const customerView = await customer(customerA, 'CUSTOMER_ADMIN')
      .get(estimates)
      .expect(200);
    const customerPart = customerView.body[0].items.find(
      (item: { itemType: string }) => item.itemType === 'PART',
    );
    expect(customerPart).toEqual({
      id: expect.any(String),
      itemType: 'PART',
      description: 'FLT-01 · Lọc gió',
      quantity: '2.00',
      unitPrice: '175000.00',
      amount: '350000.00',
    });
    expect(await prisma.outboxEvent.count({ where: { aggregateId: requestId, eventType: 'CostEstimatePartsSnapshot' } })).toBe(0);
    const approved = await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${draft.body.id}/approve`)
      .expect(200);
    expect(approved.body.totalAmount).toBe('550000.00');
    expect(JSON.stringify(approved.body)).not.toContain('partId');

    const snapshots = () =>
      prisma.outboxEvent.findMany({
        where: { aggregateId: requestId, eventType: 'CostEstimatePartsSnapshot' },
        orderBy: { occurredAt: 'asc' },
      });
    const [approvedEvent] = await snapshots();
    const partLine = draft.body.items.find((item: { itemType: string }) => item.itemType === 'PART');
    const storedPart = await prisma.costEstimateItem.findFirstOrThrow({
      where: { estimateId: draft.body.id, itemType: 'PART' },
    });
    expect(partLine).toBeDefined();
    expect(approvedEvent.payload).toMatchObject({
      data: {
        serviceRequestId: requestId,
        estimateId: draft.body.id,
        estimateRevision: 1,
        sourceVersion: 1,
        status: 'APPROVED',
        currency: 'VND',
        lines: [
          {
            lineId: storedPart.id,
            partId,
            description: 'FLT-01 · Lọc gió',
            quantity: '2.00',
            unitPrice: '175000.00',
          },
        ],
      },
    });
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }),
    ).toMatchObject({ status: 'ACCEPTED', estimatePartsVersion: 1, estimatePartsEstimateId: draft.body.id });

    // Tenant cancellation must not withdraw the approved parts.
    await staff().post(`/service-requests/${requestId}/cancel`).send({ reason: 'Khách hủy' }).expect(403);
    expect(await snapshots()).toHaveLength(1);
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }),
    ).toMatchObject({ status: 'ACCEPTED', estimatePartsVersion: 1, estimatePartsEstimateId: draft.body.id });
  });

  it('requires legacy free-text PART lines to be re-selected before sending', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Legacy estimate');
    await staff().post(`/service-requests/${created.body.id}/review`).expect(200);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({ items: [{ itemType: 'OTHER', description: 'Placeholder', quantity: '1', unitPrice: '10' }] })
      .expect(201);
    await prisma.costEstimateItem.updateMany({
      where: { estimateId: draft.body.id },
      data: { itemType: 'PART', description: 'Legacy filter' },
    });
    const response = await staff().post(`/estimates/${draft.body.id}/send`).expect(422);
    expect(response.body.code).toBe('ESTIMATE_PART_REQUIRED');
  });

  it('records customer rejection and creates revisions through the approved state transitions', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Estimate revision');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const firstDraft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'LABOR',
            description: 'Repair',
            quantity: '1',
            unitPrice: '100',
          },
        ],
      })
      .expect(201);
    await staff().post(`/estimates/${firstDraft.body.id}/send`).expect(200);
    await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${firstDraft.body.id}/reject`)
      .send({ reason: 'Please review the scope.' })
      .expect(200);

    const nextDraft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'LABOR',
            description: 'Revised repair',
            quantity: '1',
            unitPrice: '80',
          },
        ],
      })
      .expect(201);
    expect(nextDraft.body.revisionNo).toBe(2);
    await staff().post(`/estimates/${nextDraft.body.id}/send`).expect(200);
    const revised = await staff()
      .post(`/estimates/${nextDraft.body.id}/revise`)
      .expect(201);

    expect(revised.body).toMatchObject({
      revisionNo: 3,
      status: 'DRAFT',
      totalAmount: '80.00',
    });
    expect(
      await prisma.costEstimate.findUniqueOrThrow({
        where: { id: nextDraft.body.id },
      }),
    ).toMatchObject({ status: 'SUPERSEDED' });
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'REVIEWING' });
  });

  it('commits expiration and request review before refusing approval, then accepts a new revision', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Expired estimate');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        validUntil: new Date(Date.now() + 48 * 60 * 60 * 1000)
          .toISOString()
          .slice(0, 10),
        items: [
          {
            itemType: 'LABOR',
            description: 'Repair',
            quantity: '1',
            unitPrice: '1200',
          },
        ],
      })
      .expect(201);
    await staff().post(`/estimates/${draft.body.id}/send`).expect(200);
    await prisma.costEstimate.update({
      where: { id: draft.body.id },
      data: { validUntil: new Date(Date.now() - 48 * 60 * 60 * 1000) },
    });

    const response = await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${draft.body.id}/approve`)
      .expect(409);
    expect(response.body.code).toBe('ESTIMATE_EXPIRED');
    expect(
      await prisma.costEstimate.findUniqueOrThrow({
        where: { id: draft.body.id },
      }),
    ).toMatchObject({ status: 'EXPIRED' });
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'REVIEWING' });
    await expectExpirationHistory(created.body.id);
    const detail = await staff().get(`/service-requests/${created.body.id}`).expect(200);
    expect(detail.body).toMatchObject({ status: 'REVIEWING', liveEstimate: null });
    expect(detail.body.allowedActions).toContain('create-estimate');
    const replacement = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send(estimateInput).expect(201);
    expect(replacement.body).toMatchObject({ revisionNo: 2, status: 'DRAFT' });
    const customerDrafts = await customer(customerA, 'CUSTOMER_ADMIN')
      .get(`/service-requests/${created.body.id}/estimates`).expect(200);
    expect(customerDrafts.body.map((e: { status: string }) => e.status)).toEqual(['EXPIRED']);
    await staff().post(`/estimates/${replacement.body.id}/send`).expect(200);
    const staleApproval = await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${draft.body.id}/approve`).expect(409);
    expect(staleApproval.body.code).toBe('ESTIMATE_EXPIRED');
    await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${replacement.body.id}/approve`).expect(200);
    expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: created.body.id } }))
      .toMatchObject({ status: 'ACCEPTED' });
  });

  it.each(['detail', 'estimates', 'list', 'summary', 'create'])(
    'recovers an already EXPIRED legacy estimate through %s without a separate repair job',
    async (entry) => {
      const { requestId, estimateId } = await expiredEstimate(true);
      if (entry === 'create') {
        await staff().post(`/service-requests/${requestId}/estimates`)
          .send(estimateInput).expect(201);
      } else {
        const path = entry === 'detail' ? `/service-requests/${requestId}`
          : entry === 'estimates' ? `/service-requests/${requestId}/estimates`
          : entry === 'summary' ? '/service-requests/summary?status=REVIEWING'
          : '/service-requests?status=REVIEWING';
        const response = await staff().get(path).expect(200);
        if (entry === 'detail') {
          expect(response.body).toMatchObject({ status: 'REVIEWING', liveEstimate: null });
          expect(response.body.allowedActions).toContain('create-estimate');
          expect(response.body.nextAction).toContain('lập dự toán');
        } else if (entry === 'list' || entry === 'summary') {
          expect(response.body.total).toBe(1);
          if (entry === 'list') expect(response.body.items[0].status).toBe('REVIEWING');
          else expect(response.body.byStatus.REVIEWING).toBe(1);
        }
      }
      await staff().get(`/service-requests/${requestId}`).expect(200);
      await expectExpirationHistory(requestId);
      expect(await prisma.costEstimate.findUniqueOrThrow({ where: { id: estimateId } }))
        .toMatchObject({ status: 'EXPIRED', respondedBy: null, respondedAt: null });
    },
  );

  it('expires pending estimates before applying the review queue and summary filters', async () => {
    const { requestId, estimateId } = await expiredEstimate();
    const [queue, summary] = await Promise.all([
      staff().get('/service-requests?status=REVIEWING').expect(200),
      staff().get('/service-requests/summary?status=REVIEWING').expect(200),
    ]);
    expect(queue.body.items.map((r: { id: string }) => r.id)).toEqual([requestId]);
    expect(queue.body.total).toBe(1);
    expect(summary.body.byStatus.REVIEWING).toBe(1);
    expect(summary.body.byStatus.AWAITING_CUSTOMER_APPROVAL).toBe(0);
    expect(await prisma.costEstimate.findUniqueOrThrow({ where: { id: estimateId } }))
      .toMatchObject({ status: 'EXPIRED' });
    await expectExpirationHistory(requestId);
  });

  it('keeps warranty assessment snapshots intact when expiration returns a request to review', async () => {
    const { requestId } = await expiredEstimate();
    const snapshot = { terms: 'Frozen equipment warranty', coveredCauses: [], exclusions: [] };
    const decision = { decision: 'NOT_COVERED', cause: 'MISUSE', reason: 'Verified cause' };
    const before = await prisma.serviceRequest.update({ where: { id: requestId }, data: {
      assessmentRequired: true, assessmentVersion: 3, coverageAssessment: decision,
      warrantyPolicySnapshot: snapshot,
    } });
    const response = await staff().get(`/service-requests/${requestId}`).expect(200);
    expect(response.body).toMatchObject({
      status: 'REVIEWING', assessmentRequired: true, assessmentVersion: 3,
      coverageAssessment: decision, appliedWarrantyPolicy: snapshot,
    });
    expect(response.body.allowedActions).toContain('create-estimate');
    expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }))
      .toMatchObject({
        warrantyCheckedAt: before.warrantyCheckedAt, warrantyCheckedBy: before.warrantyCheckedBy,
        warrantyCheckResult: before.warrantyCheckResult, coverageAssessment: decision,
      });
  });

  it.each(['SENT', 'DRAFT', 'APPROVED'])(
    'does not let an old expired revision change a request with a newer %s revision',
    async (status) => {
      const { requestId, estimateId } = await expiredEstimate(true);
      const replacement = await prisma.costEstimate.create({ data: {
        tenantId: tenantA, requestId, revisionNo: 2, status, createdBy: randomUUID(),
      } });
      const stale = await customer(customerA, 'CUSTOMER_ADMIN')
        .post(`/estimates/${estimateId}/approve`).expect(409);
      expect(stale.body.code).toBe('ESTIMATE_EXPIRED');
      const response = await staff().get(`/service-requests/${requestId}`).expect(200);
      expect(response.body.status).toBe('AWAITING_CUSTOMER_APPROVAL');
      expect(response.body.liveEstimate.id).toBe(replacement.id);
      expect(await prisma.requestStatusHistory.count({ where: {
        requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL', newStatus: 'REVIEWING',
      } })).toBe(0);
    },
  );

  it.each(['CANCELLED', 'CLOSED', 'ACCEPTED', 'PROCESSING', 'RESOLVED'])(
    'does not reopen a %s request when an old estimate expires',
    async (status) => {
      const { requestId, estimateId } = await expiredEstimate();
      await prisma.serviceRequest.update({ where: { id: requestId }, data: { status } });
      await customer(customerA, 'CUSTOMER_ADMIN')
        .post(`/estimates/${estimateId}/approve`).expect(409);
      expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }))
        .toMatchObject({ status });
      expect(await prisma.requestStatusHistory.count({ where: {
        requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL', newStatus: 'REVIEWING',
      } })).toBe(0);
    },
  );

  it.each(['active-id', 'lifecycle', 'pending-event'])(
    'does not reopen a request with a work order recorded by %s', async (source) => {
      const { requestId } = await expiredEstimate(true);
      if (source === 'active-id') {
        await prisma.serviceRequest.update({ where: { id: requestId }, data: { activeWorkOrderId: randomUUID() } });
      } else {
        await prisma.workOrderLifecycle.create({ data: {
          tenantId: tenantA, requestId, equipmentId, workOrderId: randomUUID(),
          appliedPhase: source === 'lifecycle' ? 'CREATED' : null,
          createdEventId: randomUUID(), createdPayload: {}, createdVersion: 1,
          createdOccurredAt: new Date(),
        } });
      }
      const response = await staff().get(`/service-requests/${requestId}`).expect(200);
      expect(response.body.status).toBe('AWAITING_CUSTOMER_APPROVAL');
    },
  );

  it('serializes expiration, stale approval and replacement creation without duplicate revisions or history', async () => {
    const { requestId, estimateId } = await expiredEstimate();
    const responses = await Promise.all([
      staff().get(`/service-requests/${requestId}`),
      customer(customerA, 'CUSTOMER_ADMIN').post(`/estimates/${estimateId}/approve`),
      customer(customerA, 'CUSTOMER_ADMIN').post(`/estimates/${estimateId}/reject`).send({ reason: 'Too late' }),
      staff().post(`/service-requests/${requestId}/estimates`).send(estimateInput),
      staff().post(`/service-requests/${requestId}/estimates`).send(estimateInput),
    ]);
    expect(responses[0].status).toBe(200);
    expect(responses[1].body.code).toBe('ESTIMATE_EXPIRED');
    expect(responses[2].body.code).toBe('ESTIMATE_EXPIRED');
    expect(responses.slice(3).map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await prisma.costEstimate.findMany({ where: { requestId }, orderBy: { revisionNo: 'asc' }, select: { revisionNo: true, status: true } }))
      .toEqual([{ revisionNo: 1, status: 'EXPIRED' }, { revisionNo: 2, status: 'DRAFT' }]);
    await expectExpirationHistory(requestId);
    expect(await prisma.requestComment.count({ where: { requestId } })).toBe(0);
  });

  it('does not replay expiration when a valid revision was superseded while waiting for its lock', async () => {
    const { requestId, estimateId } = await expiredEstimate();
    const service = app.get(ServiceRequestsService) as unknown as {
      lockEstimate(tx: Prisma.TransactionClient, scope: object, id: string): Promise<Prisma.CostEstimateGetPayload<{ include: { items: true } }>>;
    };
    const originalLock = service.lockEstimate.bind(service);
    const lock = jest.spyOn(service, 'lockEstimate').mockImplementationOnce(async (...args) => {
      // A second manager revised before this reader acquired the row lock.
      await prisma.$transaction(async (tx) => {
        await tx.costEstimate.update({ where: { id: estimateId }, data: { status: 'SUPERSEDED' } });
        await tx.costEstimate.create({ data: { tenantId: tenantA, requestId, revisionNo: 2, status: 'DRAFT', createdBy: randomUUID() } });
        await tx.serviceRequest.update({ where: { id: requestId }, data: { status: 'REVIEWING' } });
      });
      return originalLock(...args);
    });
    try {
      const response = await staff().get(`/service-requests/${requestId}`).expect(200);
      expect(response.body).toMatchObject({ status: 'REVIEWING', liveEstimate: { revisionNo: 2, status: 'DRAFT' } });
      expect(response.body.allowedActions).toContain('edit-estimate');
    }
    finally { lock.mockRestore(); }
    expect(await prisma.costEstimate.findUniqueOrThrow({ where: { id: estimateId } }))
      .toMatchObject({ status: 'SUPERSEDED' });
    expect(await prisma.requestStatusHistory.count({ where: {
      requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL', newStatus: 'REVIEWING',
    } })).toBe(0);
  });

  it('does not expire an approved revision when its original validity date passes', async () => {
    const { requestId, estimateId } = await draftEstimate();
    await staff().post(`/estimates/${estimateId}/send`).expect(200);
    await customer(customerA, 'CUSTOMER_ADMIN').post(`/estimates/${estimateId}/approve`).expect(200);
    await prisma.costEstimate.update({ where: { id: estimateId }, data: { validUntil: new Date('2000-01-01') } });
    const response = await staff().get(`/service-requests/${requestId}`).expect(200);
    expect(response.body).toMatchObject({ status: 'ACCEPTED', liveEstimate: { id: estimateId, status: 'APPROVED' } });
  });

  it('rolls back expiration, request transition, history and outbox together on failure', async () => {
    const { requestId, estimateId } = await expiredEstimate();
    const before = {
      history: await prisma.requestStatusHistory.count({ where: { requestId } }),
      outbox: await prisma.outboxEvent.count({ where: { aggregateId: requestId } }),
    };
    const failure = failNextCommit();
    try {
      await customer(customerA, 'CUSTOMER_ADMIN')
        .post(`/estimates/${estimateId}/approve`).expect(500);
    } finally { failure.mockRestore(); }
    expect(await prisma.costEstimate.findUniqueOrThrow({ where: { id: estimateId } }))
      .toMatchObject({ status: 'SENT', respondedBy: null });
    expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }))
      .toMatchObject({ status: 'AWAITING_CUSTOMER_APPROVAL' });
    expect(await prisma.requestStatusHistory.count({ where: { requestId } })).toBe(before.history);
    expect(await prisma.outboxEvent.count({ where: { aggregateId: requestId } })).toBe(before.outbox);
    await staff().get(`/service-requests/${requestId}`).expect(200);
    await expectExpirationHistory(requestId);
  });

  it.each(['2000-01-01', '2000-01-02', null])(
    'keeps a SENT estimate valid through its Vietnam calendar date (%s)', async (validUntil) => {
      const { requestId, estimateId } = await draftEstimate();
      await staff().post(`/estimates/${estimateId}/send`).expect(200);
      await prisma.costEstimate.update({ where: { id: estimateId }, data: {
        validUntil: validUntil ? new Date(`${validUntil}T00:00:00.000Z`) : null,
      } });
      const service = app.get(ServiceRequestsService) as unknown as { todayInVietnam(): string };
      const clock = jest.spyOn(service, 'todayInVietnam').mockReturnValue('2000-01-01');
      try {
        const response = await customer(customerA, 'CUSTOMER_ADMIN')
          .get(`/service-requests/${requestId}`).expect(200);
        expect(response.body.status).toBe('AWAITING_CUSTOMER_APPROVAL');
        expect(response.body.allowedActions).toContain('approve-estimate');
        await customer(customerA, 'CUSTOMER_ADMIN')
          .post(`/estimates/${estimateId}/approve`).expect(200);
      } finally { clock.mockRestore(); }
    },
  );

  it('does not reconcile expired requests outside the authenticated tenant, customer or branch', async () => {
    const { requestId, estimateId } = await expiredEstimate(true);
    await staff(tenantB).get('/service-requests?status=REVIEWING').expect(200);
    await customer(customerB, 'CUSTOMER_ADMIN').get('/service-requests/summary').expect(200);
    await staff(tenantB).get(`/service-requests/${requestId}`).expect(404);
    await customer(customerB, 'CUSTOMER_ADMIN').get(`/service-requests/${requestId}/estimates`).expect(404);
    await customer(customerB, 'CUSTOMER_ADMIN').post(`/estimates/${estimateId}/approve`).expect(404);
    await prisma.serviceRequest.update({ where: { id: requestId }, data: { branchId: randomUUID() } });
    await staff().get('/service-requests?status=REVIEWING').expect(200);
    await staff().get(`/service-requests/${requestId}`).expect(404);
    await staff().post(`/service-requests/${requestId}/estimates`).send(estimateInput).expect(404);
    expect(await prisma.serviceRequest.findUniqueOrThrow({ where: { id: requestId } }))
      .toMatchObject({ status: 'AWAITING_CUSTOMER_APPROVAL' });
    expect(await prisma.requestStatusHistory.count({ where: {
      requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL', newStatus: 'REVIEWING',
    } })).toBe(0);
    // Customer scope has no staff branch restriction, and may safely trigger expiration.
    const response = await customer(customerA, 'CUSTOMER_ADMIN')
      .get(`/service-requests/${requestId}`).expect(200);
    expect(response.body.status).toBe('REVIEWING');
    expect(response.body.allowedActions).not.toContain('approve-estimate');
    await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/service-requests/${requestId}/estimates`).send(estimateInput).expect(403);
    await expectExpirationHistory(requestId);
  });

  it('allows only one concurrent customer approval', async () => {
    assets.warranties.set(equipmentId, {
      equipmentId,
      date: '2026-10-23',
      result: 'OUT_OF_WARRANTY',
      warrantyId: randomUUID(),
      endDate: '2026-09-23',
    });
    const created = await legacyInspection('Concurrent approval');
    await staff()
      .post(`/service-requests/${created.body.id}/review`)
      .expect(200);
    const draft = await staff()
      .post(`/service-requests/${created.body.id}/estimates`)
      .send({
        items: [
          {
            itemType: 'LABOR',
            description: 'Repair',
            quantity: '1',
            unitPrice: '1200',
          },
        ],
      })
      .expect(201);
    await staff().post(`/estimates/${draft.body.id}/send`).expect(200);
    const responses = await Promise.all([
      customer(customerA, 'CUSTOMER_ADMIN').post(
        `/estimates/${draft.body.id}/approve`,
      ),
      customer(customerA, 'CUSTOMER_ADMIN').post(
        `/estimates/${draft.body.id}/approve`,
      ),
    ]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      await prisma.requestStatusHistory.count({
        where: {
          requestId: created.body.id,
          oldStatus: 'AWAITING_CUSTOMER_APPROVAL',
          newStatus: 'ACCEPTED',
        },
      }),
    ).toBe(1);
  });

  it('never returns INTERNAL comments to a customer in comments or history', async () => {
    const created = await createRequest('Comment visibility').expect(201);
    await staff()
      .post(`/service-requests/${created.body.id}/comments`)
      .send({ visibility: 'INTERNAL', content: 'Internal-only test note' })
      .expect(201);
    await staff()
      .post(`/service-requests/${created.body.id}/comments`)
      .send({ visibility: 'CUSTOMER', content: 'Customer-visible test note' })
      .expect(201);

    const customer = request
      .agent(app.getHttpServer())
      .set('authorization', authorization('CUSTOMER_ADMIN', tenantA, customerA));
    const comments = await customer
      .get(`/service-requests/${created.body.id}/comments`)
      .expect(200);
    const history = await customer
      .get(`/service-requests/${created.body.id}/history`)
      .expect(200);

    expect(JSON.stringify(comments.body)).not.toContain(
      'Internal-only test note',
    );
    expect(JSON.stringify(history.body)).not.toContain(
      'Internal-only test note',
    );
    expect(JSON.stringify(comments.body)).toContain(
      'Customer-visible test note',
    );
    expect(JSON.stringify(history.body)).toContain(
      'Customer-visible test note',
    );
    await customer
      .post(`/service-requests/${created.body.id}/comments`)
      .send({ content: 'Customer reply' })
      .expect(201);
    const events = await prisma.outboxEvent.findMany({
      where: { aggregateId: created.body.id, eventType: 'ServiceRequestCommentAdded' },
    });
    expect(events).toHaveLength(2);
    expect(events.map(event => event.payload)).toEqual(expect.arrayContaining([
      expect.objectContaining({ data: expect.objectContaining({
        authorType: 'TENANT_STAFF', customerId: customerA,
        customerSiteId: assets.equipment.get(equipmentId)?.customerSiteId,
      }) }),
      expect.objectContaining({ data: expect.objectContaining({
        authorType: 'CUSTOMER', customerId: customerA, serviceRequestId: created.body.id,
      }) }),
    ]));
    expect(JSON.stringify(events)).not.toMatch(/test note|Customer reply/);
  });

  it('ignores WorkOrderCreated received after the request was cancelled', async () => {
    const created = await createRequest('Cancel before work order').expect(201);
    await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/service-requests/${created.body.id}/cancel`)
      .send({})
      .expect(200);

    await app
      .get(WorkOrderEventsConsumer)
      .handle(workOrderCreated(created.body.id));

    const persisted = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(persisted.status).toBe('CANCELLED');
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'PROCESSING' },
      }),
    ).toBe(0);
  });

  it('rejects request cancellation while processing for customers', async () => {
    const created = await legacyInspection('Cancel active work order');
    await reviewAndAccept(created.body.id);
    await app
      .get(WorkOrderEventsConsumer)
      .handle(workOrderCreated(created.body.id));

    const response = await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/service-requests/${created.body.id}/cancel`)
      .send({})
      .expect(409);
    expect(response.body.code).toBe('WORK_ORDER_CANCELLATION_REQUIRED');
    expect(response.body.message).toContain('active work order');
  });

  it('applies WorkOrderCancelled.v2 cancellation intent to a processing request', async () => {
    const created = await legacyInspection('Work Order cancellation event');
    await reviewAndAccept(created.body.id);
    const workOrderEvent = workOrderCreated(created.body.id);
    await app.get(WorkOrderEventsConsumer).handle(workOrderEvent);

    await app
      .get(WorkOrderEventsConsumer)
      .handle(
        workOrderCancelled(
          created.body.id,
          true,
          workOrderEvent.payload.workOrderId,
        ),
      );

    const persisted = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(persisted.status).toBe('CANCELLED');
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'CANCELLED' },
      }),
    ).toBe(1);
  });

  it('stores the customer-safe summary from WorkOrderCompleted.v2', async () => {
    const created = await legacyInspection('Work Order completion summary');
    await reviewAndAccept(created.body.id);
    const workOrderEvent = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    await consumer.handle(workOrderEvent);
    await consumer.handle(workOrderEvent);
    const completedAt = new Date().toISOString();
    const completedEvent: EventEnvelope<WorkOrderCompletedV2> = {
      ...workOrderEvent,
      eventId: randomUUID(),
      eventType: 'WorkOrderCompleted',
      eventVersion: 2,
      payload: {
        workOrderId: workOrderEvent.payload.workOrderId,
        workOrderNo: 'WO-SUMMARY-001',
        serviceRequestId: created.body.id,
        maintenanceTaskId: null,
        equipmentId,
        customerId: customerA,
        serviceReportId: randomUUID(),
        result: 'PARTIALLY_RESOLVED',
        completedAt,
        customerSummary: 'The main fault is fixed; monitoring is recommended.',
      },
    };
    await consumer.handle(completedEvent);
    await consumer.handle(completedEvent);

    const customerResponse = await request(app.getHttpServer())
      .get(`/service-requests/${created.body.id}`)
      .set('authorization', authorization('CUSTOMER_ADMIN', tenantA, customerA))
      .expect(200);
    expect(customerResponse.body).toMatchObject({
      status: 'RESOLVED',
      resolutionResult: 'PARTIALLY_RESOLVED',
      resolutionSummary: 'The main fault is fixed; monitoring is recommended.',
      resolvedWorkOrderNo: 'WO-SUMMARY-001',
      resolutionCompletedAt: completedAt,
    });
    expect(customerResponse.body).not.toHaveProperty('serviceReportId');
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'RESOLVED' },
      }),
    ).toBe(1);
  });

  it('ignores completion from a replaced Work Order', async () => {
    const created = await legacyInspection('Replaced Work Order');
    await reviewAndAccept(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    const first = workOrderCreated(created.body.id);
    await consumer.handle(first);
    await consumer.handle({
      ...first,
      eventId: randomUUID(),
      eventType: 'WorkOrderCompleted',
      eventVersion: 2,
      payload: {
        workOrderId: first.payload.workOrderId,
        workOrderNo: 'WO-OLD',
        serviceRequestId: created.body.id,
        maintenanceTaskId: null,
        equipmentId,
        customerId: customerA,
        serviceReportId: randomUUID(),
        result: 'UNRESOLVED',
        completedAt: new Date().toISOString(),
        customerSummary: 'The fault remains.',
      },
    });
    const replacement = workOrderCreated(created.body.id);
    await consumer.handle(replacement);
    await consumer.handle({
      ...first,
      eventId: randomUUID(),
      eventType: 'WorkOrderCompleted',
      eventVersion: 2,
      payload: {
        workOrderId: first.payload.workOrderId,
        workOrderNo: 'WO-OLD',
        serviceRequestId: created.body.id,
        maintenanceTaskId: null,
        equipmentId,
        customerId: customerA,
        serviceReportId: randomUUID(),
        result: 'RESOLVED',
        completedAt: new Date().toISOString(),
        customerSummary: 'Stale completion.',
      },
    });

    const persisted = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(persisted).toMatchObject({
      status: 'PROCESSING',
      activeWorkOrderId: replacement.payload.workOrderId,
    });
    expect(persisted.resolutionSummary).toBeNull();
  });

  it('durably holds a completion that arrives before WorkOrderCreated', async () => {
    const created = await legacyInspection('Out-of-order event');
    await reviewAndAccept(created.body.id);
    const workOrderEvent = workOrderCreated(created.body.id);
    const completion: EventEnvelope<WorkOrderCompletedV2> = {
      ...workOrderEvent,
      eventId: randomUUID(),
      eventType: 'WorkOrderCompleted',
      eventVersion: 2,
      payload: {
        workOrderId: workOrderEvent.payload.workOrderId,
        workOrderNo: 'WO-EARLY',
        serviceRequestId: created.body.id,
        maintenanceTaskId: null,
        equipmentId,
        customerId: customerA,
        serviceReportId: randomUUID(),
        result: 'RESOLVED',
        completedAt: new Date().toISOString(),
        customerSummary: 'Completed before create delivery.',
      },
    };

    await app.get(WorkOrderEventsConsumer).handle(completion);
    expect(
      await prisma.processedEvent.count({
        where: { eventId: completion.eventId },
      }),
    ).toBe(1);
    expect(
      await prisma.workOrderLifecycle.findUniqueOrThrow({
        where: {
          tenantId_workOrderId: {
            tenantId: tenantA,
            workOrderId: workOrderEvent.payload.workOrderId,
          },
        },
      }),
    ).toMatchObject({ terminalPhase: 'COMPLETED', appliedPhase: null });
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'ACCEPTED', activeWorkOrderId: null });
    await app.get(WorkOrderEventsConsumer).handle(workOrderEvent);
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({
      status: 'RESOLVED',
      activeWorkOrderId: null,
      resolutionSummary: 'Completed before create delivery.',
    });
  });

  it('rejects Work Order events with a mismatched tenant reference', async () => {
    const created = await legacyInspection('Mismatched event tenant');
    await reviewAndAccept(created.body.id);
    const event = workOrderCreated(created.body.id);
    await expect(
      app.get(WorkOrderEventsConsumer).handle({
        ...event,
        tenantId: tenantB,
      }),
    ).rejects.toThrow(/was not found for Work Order event/);
    expect(
      await prisma.processedEvent.count({
        where: { eventId: event.eventId },
      }),
    ).toBe(0);
  });

  it('serves the internal request reference at the Work Order contract path', async () => {
    const created = await createRequest('Internal reference', 'REPAIR').expect(201);

    await staff()
      .get(`/internal/service-requests/${created.body.id}`)
      .expect(200, {
        id: created.body.id,
        requestNo: created.body.requestNo,
        branchId: FIXTURE_BRANCH,
        status: 'NEW',
        title: 'Internal reference',
        onsite: true, warrantyResult: null, policy: null,
        customerId: customerA,
        equipmentId,
        type: 'REPAIR',
        priority: 'NORMAL',
      });
  });

  it('M2-CE-01 serializes send and mixed approve/reject/revise races', async () => {
    const { requestId, estimateId } = await draftEstimate();
    const sends = await Promise.all([
      staff().post(`/estimates/${estimateId}/send`),
      staff().post(`/estimates/${estimateId}/send`),
    ]);
    expect(sends.map((r) => r.status).sort()).toEqual([200, 409]);
    const responses = await Promise.all([
      customer(customerA, 'CUSTOMER_ADMIN').post(
        `/estimates/${estimateId}/approve`,
      ),
      customer(customerA, 'CUSTOMER_ADMIN')
        .post(`/estimates/${estimateId}/reject`)
        .send({ reason: 'Decline' }),
      staff().post(`/estimates/${estimateId}/revise`),
    ]);
    expect(responses.filter((r) => r.status < 300)).toHaveLength(1);
    expect(responses.filter((r) => r.status === 409)).toHaveLength(2);
    expect(
      await prisma.costEstimate.count({
        where: { requestId, status: { in: ['DRAFT', 'SENT', 'APPROVED'] } },
      }),
    ).toBeLessThanOrEqual(1);
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId, oldStatus: 'AWAITING_CUSTOMER_APPROVAL' },
      }),
    ).toBe(1);
    expect(
      await prisma.outboxEvent.count({
        where: {
          aggregateId: requestId,
          eventType: 'ServiceRequestStatusChanged',
        },
      }),
    ).toBe(4);
  });

  it('M2-CE-02 allocates one next revision for concurrent revise', async () => {
    const { requestId, estimateId } = await draftEstimate();
    await staff().post(`/estimates/${estimateId}/send`).expect(200);
    const responses = await Promise.all([
      staff().post(`/estimates/${estimateId}/revise`),
      staff().post(`/estimates/${estimateId}/revise`),
    ]);
    expect(responses.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(
      (
        await prisma.costEstimate.findMany({
          where: { requestId },
          orderBy: { revisionNo: 'asc' },
        })
      ).map((e) => [e.revisionNo, e.status]),
    ).toEqual([
      [1, 'SUPERSEDED'],
      [2, 'DRAFT'],
    ]);
    await customer(customerA, 'CUSTOMER_ADMIN')
      .post(`/estimates/${estimateId}/approve`)
      .expect(409);
  });

  it('M2-CE-03 enforces the partial live-revision index and revision uniqueness in PostgreSQL', async () => {
    const { requestId, estimateId } = await draftEstimate();
    const data = {
      tenantId: tenantA,
      requestId,
      createdBy: randomUUID(),
      revisionNo: 2,
    };
    await expect(prisma.costEstimate.create({ data })).rejects.toMatchObject({
      code: 'P2002',
    });
    await expect(
      prisma.costEstimate.create({
        data: { ...data, revisionNo: 1, status: 'REJECTED' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
    expect(await prisma.costEstimate.count({ where: { requestId } })).toBe(1);
    await staff().delete(`/estimates/${estimateId}`).expect(204);
    expect(await prisma.costEstimateItem.count({ where: { estimateId } })).toBe(
      0,
    );
  });

  it.each(['send', 'approve', 'reject', 'revise'])(
    'M2-TX-01 rolls back %s, history, comments, items and outbox on commit failure',
    async (action) => {
      const { requestId, estimateId } = await draftEstimate();
      if (action !== 'send')
        await staff().post(`/estimates/${estimateId}/send`).expect(200);
      const before = {
        request: await prisma.serviceRequest.findUniqueOrThrow({
          where: { id: requestId },
        }),
        estimates: await prisma.costEstimate.findMany({
          where: { requestId },
          include: { items: true },
        }),
        history: await prisma.requestStatusHistory.count({
          where: { requestId },
        }),
        outbox: await prisma.outboxEvent.count({
          where: { aggregateId: requestId },
        }),
      };
      const failure = failNextCommit();
      try {
        const actor = ['approve', 'reject'].includes(action)
          ? customer(customerA, 'CUSTOMER_ADMIN')
          : staff();
        await actor
          .post(`/estimates/${estimateId}/${action}`)
          .send(action === 'reject' ? { reason: 'Should roll back' } : {})
          .expect(500);
      } finally {
        failure.mockRestore();
      }
      expect(
        await prisma.serviceRequest.findUniqueOrThrow({
          where: { id: requestId },
        }),
      ).toEqual(before.request);
      expect(
        await prisma.costEstimate.findMany({
          where: { requestId },
          include: { items: true },
        }),
      ).toEqual(before.estimates);
      expect(
        await prisma.requestStatusHistory.count({ where: { requestId } }),
      ).toBe(before.history);
      expect(
        await prisma.outboxEvent.count({ where: { aggregateId: requestId } }),
      ).toBe(before.outbox);
      expect(await prisma.requestComment.count({ where: { requestId } })).toBe(
        0,
      );
    },
  );

  it('M2-TX-02 restores deleted items and total when draft replacement rolls back', async () => {
    const { estimateId } = await draftEstimate();
    const before = await prisma.costEstimate.findUniqueOrThrow({
      where: { id: estimateId },
      include: { items: true },
    });
    const failure = failNextCommit();
    try {
      await staff()
        .put(`/estimates/${estimateId}`)
        .send({
          items: [
            { ...estimateInput.items[0], quantity: '3', unitPrice: '12.34' },
          ],
        })
        .expect(500);
    } finally {
      failure.mockRestore();
    }
    expect(
      await prisma.costEstimate.findUniqueOrThrow({
        where: { id: estimateId },
        include: { items: true },
      }),
    ).toEqual(before);
  });

  it.each(['approve', 'reject', 'revise'])(
    'M2-CE-04 checks expiration after acquiring the lock for %s',
    async (action) => {
      const { requestId, estimateId } = await draftEstimate();
      await staff().post(`/estimates/${estimateId}/send`).expect(200);
      await prisma.costEstimate.update({
        where: { id: estimateId },
        data: { validUntil: new Date('2026-10-26T00:00:00Z') },
      });
      const service = app.get(ServiceRequestsService) as unknown as {
        todayInVietnam(): string;
        lockEstimate(
          tx: Prisma.TransactionClient,
          scope: { tenantId: string; customerId: string | null },
          id: string,
        ): Promise<Prisma.CostEstimateGetPayload<{ include: { items: true } }>>;
      };
      // Advance midnight only once the row lock has been acquired. A preflight
      // expiration check sees Oct 26 and cannot protect the later write.
      let today = '2026-10-26';
      const clock = jest
        .spyOn(service, 'todayInVietnam')
        .mockImplementation(() => today);
      const originalLock = service.lockEstimate.bind(service);
      const lock = jest
        .spyOn(service, 'lockEstimate')
        .mockImplementation(async (...args) => {
          const value = await originalLock(...args);
          today = '2026-10-27';
          return value;
        });
      try {
        const actor =
          action === 'revise' ? staff() : customer(customerA, 'CUSTOMER_ADMIN');
        const response = await actor
          .post(`/estimates/${estimateId}/${action}`)
          .send({})
          .expect(409);
        expect(response.body.code).toBe('ESTIMATE_EXPIRED');
      } finally {
        clock.mockRestore();
        lock.mockRestore();
      }
      expect(
        await prisma.costEstimate.findUniqueOrThrow({
          where: { id: estimateId },
        }),
      ).toMatchObject({ status: 'EXPIRED', respondedBy: null });
      expect(
        await prisma.serviceRequest.findUniqueOrThrow({
          where: { id: requestId },
        }),
      ).toMatchObject({ status: 'REVIEWING' });
      await expectExpirationHistory(requestId);
      await staff()
        .post(`/service-requests/${requestId}/estimates`)
        .send(estimateInput)
        .expect(201);
    },
  );

  it('M2-CE-05 rounds half cents like PostgreSQL and rejects precision, amount and total overflow', async () => {
    const { estimateId } = await draftEstimate();
    const updated = await staff()
      .put(`/estimates/${estimateId}`)
      .send({
        items: [
          { ...estimateInput.items[0], quantity: '0.01', unitPrice: '0.50' },
          { ...estimateInput.items[0], quantity: '0.01', unitPrice: '0.50' },
        ],
      })
      .expect(200);
    expect(updated.body.totalAmount).toBe('0.02');
    expect(updated.body.items.map((i: { amount: string }) => i.amount)).toEqual(
      ['0.01', '0.01'],
    );
    for (const invalid of [
      { quantity: '0', unitPrice: '1' },
      { quantity: '1.001', unitPrice: '1' },
      { quantity: '10000000000', unitPrice: '1' },
      { quantity: '1', unitPrice: '-1' },
      { quantity: '1', unitPrice: '1000000000000' },
      { quantity: '2', unitPrice: '999999999999.99' },
    ])
      await staff()
        .put(`/estimates/${estimateId}`)
        .send({ items: [{ ...estimateInput.items[0], ...invalid }] })
        .expect(400);
    const overflow = await staff()
      .put(`/estimates/${estimateId}`)
      .send({
        items: [
          { ...estimateInput.items[0], unitPrice: '999999999999.99' },
          estimateInput.items[0],
        ],
      })
      .expect(400);
    expect(overflow.body.code).toBe('ESTIMATE_TOTAL_OVERFLOW');
    for (const invalid of [
      { ...estimateInput, totalAmount: '1' },
      { items: [{ ...estimateInput.items[0], amount: '1' }] },
      { ...estimateInput, validUntil: '2026-02-30' },
      { ...estimateInput, currency: '123' },
      { items: [] },
    ])
      await staff().put(`/estimates/${estimateId}`).send(invalid).expect(400);
    expect(
      await prisma.costEstimate.findUniqueOrThrow({
        where: { id: estimateId },
      }),
    ).toMatchObject({ totalAmount: new Prisma.Decimal('0.02') });
  });

  it('M2-WO-01 deduplicates concurrent Created and Completed deliveries including new event IDs', async () => {
    const created = await legacyInspection('Concurrent consumer');
    await reviewAndAccept(created.body.id);
    const event = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    await Promise.all([
      consumer.handle(event),
      consumer.handle(event),
      consumer.handle({ ...event, eventId: randomUUID() }),
    ]);
    const completed = completion(event);
    await Promise.all([
      consumer.handle(completed),
      consumer.handle(completed),
      consumer.handle({ ...completed, eventId: randomUUID() }),
    ]);
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'PROCESSING' },
      }),
    ).toBe(1);
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'RESOLVED' },
      }),
    ).toBe(1);
    expect(await prisma.processedEvent.count()).toBe(4);
  });

  it('M2-WO-02 rolls back inbox, status, history and outbox and then retries successfully', async () => {
    const created = await legacyInspection('Consumer rollback');
    await reviewAndAccept(created.body.id);
    const event = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    const failure = failNextCommit();
    try {
      await expect(consumer.handle(event)).rejects.toThrow(
        'Injected pre-commit failure',
      );
    } finally {
      failure.mockRestore();
    }
    expect(
      await prisma.processedEvent.count({ where: { eventId: event.eventId } }),
    ).toBe(0);
    expect(
      await prisma.requestStatusHistory.count({
        where: { requestId: created.body.id, newStatus: 'PROCESSING' },
      }),
    ).toBe(0);
    expect(
      await prisma.outboxEvent.count({
        where: { aggregateId: created.body.id },
      }),
    ).toBe(4);
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'ACCEPTED', activeWorkOrderId: null });
    await consumer.handle(event);
    expect(
      await prisma.processedEvent.count({ where: { eventId: event.eventId } }),
    ).toBe(1);
  });

  it.each([false, true])(
    'M2-WO-03 keeps early cancellation pending until Created (%s)',
    async (intent) => {
      const created = await legacyInspection('Early cancellation');
      await reviewAndAccept(created.body.id);
      const event = workOrderCreated(created.body.id);
      const cancel = workOrderCancelled(
        created.body.id,
        intent,
        event.payload.workOrderId,
      );
      const consumer = app.get(WorkOrderEventsConsumer);
      await consumer.handle(cancel);
      expect(
        await prisma.processedEvent.count({
          where: { eventId: cancel.eventId },
        }),
      ).toBe(1);
      expect(
        await prisma.workOrderLifecycle.findUniqueOrThrow({
          where: {
            tenantId_workOrderId: {
              tenantId: tenantA,
              workOrderId: event.payload.workOrderId,
            },
          },
        }),
      ).toMatchObject({ terminalPhase: 'CANCELLED', appliedPhase: null });
      await consumer.handle(event);
      await consumer.handle(cancel);
      await consumer.handle(cancel);
      expect(
        await prisma.serviceRequest.findUniqueOrThrow({
          where: { id: created.body.id },
        }),
      ).toMatchObject({
        status: intent ? 'CANCELLED' : 'ACCEPTED',
        activeWorkOrderId: null,
      });
    },
  );

  it('M2-WO-04 ignores stale cancellation while a replacement Work Order is active', async () => {
    const created = await legacyInspection('Stale cancellation');
    await reviewAndAccept(created.body.id);
    const old = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    await consumer.handle(old);
    await consumer.handle(
      workOrderCancelled(created.body.id, false, old.payload.workOrderId),
    );
    const replacement = workOrderCreated(created.body.id);
    await consumer.handle(replacement);
    await consumer.handle(
      workOrderCancelled(created.body.id, true, old.payload.workOrderId),
    );
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({
      status: 'PROCESSING',
      activeWorkOrderId: replacement.payload.workOrderId,
    });
  });

  it('M2-WO-05 refuses unverified legacy PROCESSING rows without committing inbox', async () => {
    const created = await legacyInspection('Legacy processing');
    await reviewAndAccept(created.body.id);
    await prisma.serviceRequest.update({
      where: { id: created.body.id },
      data: { status: 'PROCESSING' },
    });
    const event = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    await expect(consumer.handle(event)).rejects.toThrow(
      /Cannot verify legacy Service Request/,
    );
    expect(
      await prisma.processedEvent.count({ where: { eventId: event.eventId } }),
    ).toBe(0);
    expect(
      await prisma.workOrderLifecycle.count({
        where: { requestId: created.body.id },
      }),
    ).toBe(0);
    const pending = completion(event);
    await consumer.handle(pending);
    expect(
      await prisma.workOrderLifecycle.findUniqueOrThrow({
        where: {
          tenantId_workOrderId: {
            tenantId: tenantA,
            workOrderId: event.payload.workOrderId,
          },
        },
      }),
    ).toMatchObject({ terminalPhase: 'COMPLETED', appliedPhase: null });
  });

  it('M2-SEC-01 scopes every customer read and result action, including pagination and nested data', async () => {
    const { requestId, estimateId } = await draftEstimate();
    await staff()
      .post(`/service-requests/${requestId}/comments`)
      .send({ content: 'SECRET-INTERNAL', visibility: 'INTERNAL' })
      .expect(201);
    await prisma.requestAttachment.create({
      data: {
        tenantId: tenantA,
        requestId,
        storageKey: 'SECRET-STORAGE',
        fileName: 'internal.txt',
        mimeType: 'text/plain',
        uploadedBy: randomUUID(),
      },
    });
    for (const path of [
      `/service-requests/${requestId}`,
      `/service-requests/${requestId}/history`,
      `/service-requests/${requestId}/comments`,
      `/service-requests/${requestId}/estimates`,
    ]) {
      await customer(customerB).get(path).expect(404);
      await staff(tenantB).get(path).expect(404);
      const own = await customer().get(path).expect(200);
      expect(JSON.stringify(own.body)).not.toMatch(
        /SECRET-|activeWorkOrderId|storageKey|_count/,
      );
    }
    await customer().get(`/internal/service-requests/${requestId}`).expect(403);
    const list = await customer(customerB)
      .get('/service-requests')
      .query({ customerId: customerA })
      .expect(200);
    expect(list.body).toMatchObject({ items: [], total: 0 });
    await staff(tenantB).post(`/estimates/${estimateId}/send`).expect(404);
    await customer(customerA, 'CUSTOMER_USER').post(`/estimates/${estimateId}/approve`).expect(403);
    for (const action of ['approve', 'reject']) {
      const hidden = await customer(customerA, 'CUSTOMER_ADMIN')
        .post(`/estimates/${estimateId}/${action}`)
        .send({})
        .expect(404);
      expect(JSON.stringify(hidden.body)).not.toContain('DRAFT');
    }
    await staff().post(`/estimates/${estimateId}/approve`).expect(403);
    for (const action of ['confirm', 'reopen']) {
      await customer(customerB)
        .post(`/service-requests/${requestId}/${action}`)
        .send({ reason: 'IDOR' })
        .expect(404);
    }
    await request(app.getHttpServer())
      .post(`/estimates/${estimateId}/send`)
      .expect(401);
  });

  it('M2-SEC-02 allows own-customer reopen then confirm after a real consumer transition', async () => {
    const created = await legacyInspection('Confirm and reopen');
    await reviewAndAccept(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    const first = workOrderCreated(created.body.id);
    await consumer.handle(first);
    await consumer.handle(completion(first));
    await customer()
      .post(`/service-requests/${created.body.id}/reopen`)
      .send({ reason: 'Still noisy' })
      .expect(200);
    const next = workOrderCreated(created.body.id);
    await consumer.handle(next);
    await consumer.handle(completion(next));
    await customer()
      .post(`/service-requests/${created.body.id}/confirm`)
      .expect(200);
    const closed = await prisma.serviceRequest.findUniqueOrThrow({
      where: { id: created.body.id },
    });
    expect(closed).toMatchObject({ status: 'CLOSED', activeWorkOrderId: null });
    expect(closed.confirmedBy).not.toBeNull();
    for (const terminalEvent of [
      workOrderCreated(created.body.id),
      completion(next),
      workOrderCancelled(created.body.id, true, next.payload.workOrderId),
    ])
      await consumer.handle(terminalEvent);
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toEqual(closed);
  });

  it('M2-API-01 returns warranty calendar dates according to OpenAPI on review, refresh and detail', async () => {
    const created = await createRequest('Calendar date contract').expect(201);
    for (const action of ['review', 'warranty-check']) {
      const response = await staff()
        .post(`/service-requests/${created.body.id}/${action}`)
        .expect(200);
      expect(response.body.warrantyCheck.warrantyEndDate).toBe('2027-10-23');
    }
    const detail = await customer()
      .get(`/service-requests/${created.body.id}`)
      .expect(200);
    expect(detail.body.warrantyCheck.warrantyEndDate).toBe('2027-10-23');
  });

  it('M2-WO-06 matches UUID references without depending on hex letter case', async () => {
    const created = await legacyInspection('Case-insensitive UUID');
    await reviewAndAccept(created.body.id);
    const event = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    const uppercase = {
      ...event,
      aggregateId: event.aggregateId.toUpperCase(),
      payload: {
        ...event.payload,
        workOrderId: event.payload.workOrderId.toUpperCase(),
        equipmentId: equipmentId.toUpperCase(),
        customerId: customerA.toUpperCase(),
      },
    };
    await consumer.handle(uppercase);
    await consumer.handle(completion(uppercase));
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'RESOLVED' });
  });

  it('M2-SEC-03 rejects aggregate mismatch and quarantines foreign references without changing SR', async () => {
    const created = await legacyInspection('Event reference validation');
    await reviewAndAccept(created.body.id);
    const event = workOrderCreated(created.body.id);
    const consumer = app.get(WorkOrderEventsConsumer);
    await expect(
      consumer.handle({ ...event, aggregateId: randomUUID() }),
    ).rejects.toThrow();
    expect(await prisma.processedEvent.count()).toBe(0);
    for (const invalid of [
      {
        ...event,
        eventId: randomUUID(),
        payload: { ...event.payload, equipmentId: randomUUID() },
      },
      {
        ...event,
        eventId: randomUUID(),
        payload: { ...event.payload, customerId: customerB },
      },
    ])
      await consumer.handle(invalid);
    expect(
      await prisma.workOrderLifecycleConflict.count({
        where: { requestId: created.body.id, reason: 'REFERENCE_MISMATCH' },
      }),
    ).toBe(2);
    expect(
      await prisma.serviceRequest.findUniqueOrThrow({
        where: { id: created.body.id },
      }),
    ).toMatchObject({ status: 'ACCEPTED', activeWorkOrderId: null });
  });
});
