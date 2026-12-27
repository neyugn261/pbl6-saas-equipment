import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import { Events, type EventDefinition, type EventEnvelope } from '@pbl6/event-contracts';
import { PrismaClient } from '../../src/generated/prisma/client.js';
import { PrismaService } from '../../src/prisma/prisma.service';
import { NotificationEventsService } from '../../src/events/notification-events.service';
import { RecipientProjectionService } from '../../src/events/recipient-projection.service';
import { testDatabaseUrl } from './support/test-env';

describe('follow-up notification regression (PostgreSQL)', () => {
  const tenantId = randomUUID(), customerId = randomUUID(), managerId = randomUUID(), customerUser = randomUUID();
  const requestId = randomUUID(), equipmentId = randomUUID(), run = randomUUID();
  const ids: string[] = [];
  let db: PrismaClient, service: NotificationEventsService;
  const envelope = (def: EventDefinition, aggregateId: string, payload: unknown, seconds = 0): EventEnvelope => {
    const eventId = randomUUID(); ids.push(eventId);
    return { eventId, eventType: def.type, eventVersion: def.version, producer: def.producer,
      aggregateType: def.aggregateType, aggregateId, tenantId, correlationId: null,
      occurredAt: new Date(Date.UTC(2026, 10, 12, 0, 0, seconds)).toISOString(), payload };
  };
  beforeAll(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testDatabaseUrl() }) });
    await db.$connect();
    service = new NotificationEventsService(db as PrismaService);
    const projection = new RecipientProjectionService(db as PrismaService, service);
    for (const [userId, userType, role] of [[managerId, 'TENANT_STAFF', 'SERVICE_MANAGER'], [customerUser, 'CUSTOMER', 'CUSTOMER_USER']]) {
      await projection.applySnapshot(envelope(Events.NotificationRecipientSnapshot, userId, {
        userId, userType, roles: [role], accountStatus: 'ACTIVE', revision: '1', bootstrapRunId: run,
        customerMembership: userType === 'CUSTOMER' ? { membershipId: randomUUID(), customerId, status: 'ACTIVE', sourceChangedAt: '2026-11-12T00:00:00Z' } : null,
      }));
    }
    await projection.applyBootstrapCompleted(envelope(Events.NotificationRecipientBootstrapCompleted, run, {
      bootstrapRunId: run, expectedUsers: 2, startedAt: '2026-11-12T00:00:00Z', completedAt: '2026-11-12T00:00:00Z',
    }));
    await service.handle(envelope(Events.ServiceRequestCreated, requestId, {
      serviceRequestId: requestId, requestNo: 'SR-FOLLOW-UP', customerId, equipmentId,
      requesterId: customerUser, type: 'REPAIR', priority: 'NORMAL',
    }));
  });
  afterAll(async () => {
    if (!db) return;
    await db.notification.deleteMany({ where: { tenantId } });
    await db.pendingNotificationEvent.deleteMany({ where: { tenantId } });
    await db.serviceRequestSnapshot.deleteMany({ where: { tenantId } });
    await db.recipientBootstrapRun.deleteMany({ where: { tenantId } });
    await db.recipientSnapshot.deleteMany({ where: { tenantId } });
    await db.notificationEventConflict.deleteMany({ where: { sourceEventId: { in: ids } } });
    await db.processedEvent.deleteMany({ where: { eventId: { in: ids } } });
    await db.$disconnect();
  });
  it('persists a new-model reminder once for the manager and never sends it to customers', async () => {
    const batchId = randomUUID();
    const imported = envelope(Events.ModelCatalogueImported, batchId, { batchId, modelCount: 14 });
    await service.handle(imported);
    await service.handle(imported);
    const notices = await db.notification.findMany({ where: { tenantId, sourceEventId: imported.eventId } });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ userId: managerId, customerId: null, branchId: null, title: 'Đã thêm lô model mới', payload: { resourceType: 'MODEL_CATALOGUE', resourceId: batchId } });
    expect(notices[0].content).toContain('14 model');
  });
  it('renders actionable Vietnamese without leaking reason; duplicate occurrences and replacements do not notify again', async () => {
    const wo = randomUUID();
    const payload = { workOrderId: wo, workOrderNo: 'WO-FOLLOW-UP', serviceRequestId: requestId,
      maintenanceTaskId: null, equipmentId, customerId, serviceReportId: randomUUID(),
      result: 'UNRESOLVED', customerSummary: 'Cần xử lý tiếp', unresolvedReason: 'PRIVATE TECHNICAL REASON', completedAt: '2026-11-12T00:00:10Z' };
    const end = envelope(Events.WorkOrderCompletedV2, wo, payload, 10);
    await service.handle(end); await service.handle(end);
    const notices = await db.notification.findMany({ where: { sourceEventId: end.eventId } });
    expect(notices.map((n) => n.userId).sort()).toEqual([managerId, customerUser].sort());
    expect(notices.every((n) => n.title === 'Chưa xử lý được')).toBe(true);
    expect(JSON.stringify(notices)).not.toContain('PRIVATE TECHNICAL REASON');
    expect(notices.find((n) => n.userId === managerId)?.content).toContain('phương án xử lý tiếp theo');
    expect(notices.every((n) => (n.payload as { resourceType: string }).resourceType === 'SERVICE_REQUEST')).toBe(true);
    const duplicate = envelope(Events.WorkOrderCompletedV2, wo, payload, 11);
    await service.handle(duplicate);
    expect(await db.notification.count({ where: { sourceEventId: duplicate.eventId } })).toBe(0);
    const concurrent = [envelope(Events.WorkOrderCompletedV2, wo, payload, 12), envelope(Events.WorkOrderCompletedV2, wo, payload, 13)];
    await Promise.all(concurrent.map((e) => service.handle(e)));
    expect(await db.notification.count({ where: { sourceEventId: { in: concurrent.map((e) => e.eventId) } } })).toBe(0);
    const b = randomUUID();
    await service.handle(envelope(Events.WorkOrderCreated, b, { workOrderId: b, workOrderNo: 'WO-B', serviceRequestId: requestId,
      maintenanceTaskId: null, equipmentId, customerId, type: 'REPAIR', priority: 'NORMAL' }, 20));
    const stale = envelope(Events.WorkOrderCompletedV2, wo, { ...payload, customerSummary: 'Outdated' }, 15);
    await service.handle(stale);
    expect(await db.notification.count({ where: { sourceEventId: stale.eventId } })).toBe(0);
    await db.notification.updateMany({ where: { sourceEventId: end.eventId }, data: { readAt: new Date() } });
    expect(await db.notification.count({ where: { sourceEventId: end.eventId } })).toBe(2);
  });
  it('routes explicitly unallocated requests to Tenant Admin, not branch managers', async () => {
    const adminId = randomUUID();
    const projection = new RecipientProjectionService(db as PrismaService, service);
    await projection.applySnapshot(envelope(Events.NotificationRecipientSnapshot, adminId, {
      userId: adminId, userType: 'TENANT_STAFF', roles: ['TENANT_ADMIN'], accountStatus: 'ACTIVE',
      revision: '1', bootstrapRunId: null, customerMembership: null,
    }));
    const id = randomUUID();
    const event = envelope(Events.ServiceRequestCreated, id, {
      serviceRequestId: id, requestNo: 'SR-UNALLOCATED', customerId, equipmentId,
      requesterId: customerUser, branchId: null, type: 'REPAIR', priority: 'NORMAL',
    });
    await service.handle(event);
    await service.handle(event);
    const notices = await db.notification.findMany({ where: { sourceEventId: event.eventId } });
    expect(notices.map((n) => n.userId).sort()).toEqual([adminId, customerUser].sort());
    expect(notices.find((n) => n.userId === adminId)?.content).toContain('phân bổ chi nhánh');
  });
  it('routes public replies once to the opposite side within customer and site scope', async () => {
    const admin = randomUUID(), site = randomUUID(), manager = randomUUID(), branchId = randomUUID();
    const projection = new RecipientProjectionService(db as PrismaService, service);
    for (const [userId, company, customerSiteId, status] of [
      [admin, customerId, null, 'ACTIVE'],
      [manager, customerId, site, 'ACTIVE'],
      [randomUUID(), customerId, randomUUID(), 'ACTIVE'],
      [randomUUID(), customerId, site, 'INACTIVE'],
      [randomUUID(), randomUUID(), null, 'ACTIVE'],
    ] as const) {
      const definition = customerSiteId ? Events.NotificationRecipientSnapshotV2 : Events.NotificationRecipientSnapshot;
      await projection.applySnapshot(envelope(definition, userId, {
        userId, userType: 'CUSTOMER', roles: [customerSiteId ? 'CUSTOMER_SITE_MANAGER' : 'CUSTOMER_ADMIN'],
        accountStatus: 'ACTIVE', revision: '1', bootstrapRunId: null,
        customerMembership: {
          membershipId: randomUUID(), customerId: company, status, sourceChangedAt: '2026-11-12T00:00:00Z',
          ...(customerSiteId ? { customerSiteId, membershipKind: 'SITE_MANAGER' } : {}),
        },
      }));
    }
    const request = { serviceRequestId: requestId, requestNo: 'SR-FOLLOW-UP', customerId, branchId };
    const message = envelope(Events.ServiceRequestCommentAdded, requestId, {
      ...request, commentId: randomUUID(), customerSiteId: site, authorType: 'TENANT_STAFF', authorUserId: managerId,
    });
    await service.handle(message);
    await service.handle(message);
    const notices = await db.notification.findMany({ where: { sourceEventId: message.eventId } });
    expect(notices.map(n => n.userId).sort()).toEqual([admin, manager].sort());
    for (const notice of notices) expect(notice).toMatchObject({
      tenantId, customerId, customerSiteId: site, readAt: null,
      payload: { resourceType: 'SERVICE_REQUEST', resourceId: requestId },
    });
    const reply = envelope(Events.ServiceRequestCommentAdded, requestId, {
      ...request, commentId: randomUUID(), customerSiteId: null, authorType: 'CUSTOMER', authorUserId: admin,
    });
    await service.handle(reply);
    const staff = await db.notification.findMany({ where: { sourceEventId: reply.eventId } });
    expect(staff).toHaveLength(1);
    expect(staff[0]).toMatchObject({ userId: managerId, branchId, customerId: null });
    const info = envelope(Events.ServiceRequestInfoUpdated, requestId, {
      ...request, customerSiteId: null, authorType: 'CUSTOMER', authorUserId: admin,
    });
    await service.handle(info);
    await service.handle(info);
    const sent = await db.notification.findMany({ where: { sourceEventId: info.eventId } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ userId: managerId, branchId, title: expect.stringContaining('Thông tin bổ sung') });
  });
});
