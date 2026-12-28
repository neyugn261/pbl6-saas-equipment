import { ConflictException, NotFoundException } from '@nestjs/common';
import type { PermissionCode, Principal } from '@pbl6/auth';
import type { ServiceRequest } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service';
import { FakeAssetClient } from '../asset/fake-asset.client';
import { FakeInventoryClient } from '../inventory/fake-inventory.client';
import { ServiceRequestsService } from './service-requests.service';

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const CUSTOMER_ID = '00000000-0000-4000-8000-000000000101';
const USER_ID = '00000000-0000-4000-8000-000000000301';
const REQUEST_ID = '00000000-0000-4000-8000-000000002001';
const EQUIPMENT_ID = '00000000-0000-4000-8000-000000001101';

function principal(
  userType: 'TENANT_STAFF' | 'CUSTOMER' = 'TENANT_STAFF',
): Principal {
  return {
    userId: USER_ID,
    branchId: USER_ID,
    sessionId: '00000000-0000-4000-8000-000000000401',
    tenantId: TENANT_ID,
    userType,
    roles: userType === 'CUSTOMER' ? ['CUSTOMER_USER'] : ['SERVICE_MANAGER'],
    permissions: new Set(['service_request:create', 'service_request:review']),
    customerId: userType === 'CUSTOMER' ? CUSTOMER_ID : null,
    accessToken: 'test-token',
    expiresAt: new Date(Date.now() + 60_000),
  };
}

function serviceRequest(
  overrides: Partial<ServiceRequest> = {},
): ServiceRequest {
  return {
    qrInquiryId: null,
    onsite: false,
    resolutionChecklist: null,
    infoRequest: null,
    coverageAssessment: null,
    assessmentVersion: 0,
    assessmentRequired: false,
    warrantyPolicySnapshot: null,
    warrantyPolicyVersionId: null,
    id: REQUEST_ID,
    branchId: USER_ID,
    tenantId: TENANT_ID,
    requestNo: 'SR-2026-0001',
    customerId: CUSTOMER_ID,
    equipmentId: EQUIPMENT_ID,
    requesterId: USER_ID,
    type: 'REPAIR',
    priority: 'NORMAL',
    title: 'Equipment stopped',
    description: 'The equipment no longer starts.',
    status: 'NEW',
    resolutionResult: null,
    resolutionSummary: null,
    resolvedWorkOrderNo: null,
    resolutionCompletedAt: null,
    activeWorkOrderId: null,
    estimatePartsVersion: 0,
    estimatePartsEstimateId: null,
    warrantyCheckResult: null,
    warrantyId: null,
    warrantyEndDate: null,
    warrantyCheckedBy: null,
    warrantyCheckedAt: null,
    reviewStartedAt: null,
    resolvedAt: null,
    confirmedBy: null,
    confirmedAt: null,
    closedAt: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  };
}

function publicReportFixture() {
  return {
    id: REQUEST_ID,
    requestNo: 'SR-2026-0001',
    branchId: USER_ID,
    customerId: CUSTOMER_ID,
    equipmentId: EQUIPMENT_ID,
    requesterId: USER_ID,
    type: 'REPAIR' as const,
    priority: 'NORMAL' as const,
    title: 'Equipment stopped',
    description: 'The equipment no longer starts.',
    status: 'RESOLVED' as const,
    resolutionResult: 'RESOLVED' as const,
    resolutionChecklist: null,
    infoRequest: null,
    resolutionSummary: 'Replaced the failed component.',
    resolvedWorkOrderNo: 'WO-2026-0001',
    resolutionCompletedAt: new Date('2026-11-01T00:00:00.000Z'),
    createdAt: new Date('2026-10-01T00:00:00.000Z'),
    updatedAt: new Date('2026-11-01T00:00:00.000Z'),
    resolvedAt: new Date('2026-11-01T00:00:00.000Z'),
    closedAt: null,
  };
}

describe('ServiceRequestsService', () => {
  function sellerAssessmentFixture(snapshot: unknown, temporalResult = 'IN_WARRANTY') {
    const row = serviceRequest({ status: 'REVIEWING', warrantyCheckResult: temporalResult as ServiceRequest['warrantyCheckResult'], warrantyPolicySnapshot: snapshot as ServiceRequest['warrantyPolicySnapshot'] });
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockImplementation(async ({ data }) => ({ ...row, coverageAssessment: data.coverageAssessment, assessmentVersion: 1 })),
      },
      costEstimate: { count: jest.fn().mockResolvedValue(0) },
      warrantyAssessmentHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const db = { $transaction: (work: (arg: typeof tx) => Promise<unknown>) => work(tx) } as unknown as PrismaService;
    return { service: new ServiceRequestsService(db, new FakeAssetClient(), new FakeInventoryClient()), tx };
  }
  it('assesses the frozen seller warranty for this serial with a reason and preserves that snapshot in history', async () => {
    const snapshot = { schema: 'seller-warranty.v1', registrationId: REQUEST_ID, status: 'YES', terms: { coveredCauses: 'Original seller evidence', scope: 'Serial A only' } };
    const { service, tx } = sellerAssessmentFixture(snapshot);
    const result = await service.assessWarranty(principal(), REQUEST_ID, { expectedVersion: 0, cause: 'MANUFACTURING_DEFECT', decision: 'COVERED', reason: 'Verified incident against the signed serial terms' });
    expect(result.coverageAssessment).toMatchObject({ policySnapshot: snapshot, assessedBy: USER_ID, reason: expect.any(String) });
    expect(tx.warrantyAssessmentHistory.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({assessment:expect.objectContaining({policySnapshot:snapshot})})}));
  });
  it('rejects malformed seller evidence, missing reasons and expired temporal coverage instead of inferring a Model default', async () => {
    for (const [snapshot, temporal, reason] of [
      [{schema:'seller-warranty.v1',status:'NO',terms:{}}, 'IN_WARRANTY', 'Evidence'],
      [{schema:'seller-warranty.v1',status:'YES',terms:{}}, 'OUT_OF_WARRANTY', 'Evidence'],
      [{schema:'seller-warranty.v1',status:'YES',terms:{}}, 'IN_WARRANTY', '   '],
    ] as const) {
      const { service, tx } = sellerAssessmentFixture(snapshot, temporal);
      await expect(service.assessWarranty(principal(), REQUEST_ID, {expectedVersion:0,cause:'MANUFACTURING_DEFECT',decision:'COVERED',reason})).rejects.toThrow();
      expect(tx.serviceRequest.update).not.toHaveBeenCalled();
    }
  });

  it('rejects Service Manager request creation even if a stale permission is present', async () => {
    const assets = new FakeAssetClient();
    const getEquipment = jest.spyOn(assets, 'getEquipment');
    const service = new ServiceRequestsService(
      {} as PrismaService,
      assets, new FakeInventoryClient()
    );

    await expect(
      service.create(principal(), {
        equipmentId: EQUIPMENT_ID,
        type: 'REPAIR',
        title: 'Equipment stopped',
        description: 'The equipment no longer starts.',
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'FORBIDDEN',
      },
    });
    expect(getEquipment).not.toHaveBeenCalled();
  });

  it('rejects invalid transitions without writing history or events', async () => {
    const row = serviceRequest({ status: 'CLOSED' });
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: REQUEST_ID }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(row),
        update: jest.fn(),
      },
      requestStatusHistory: { create: jest.fn() },
    };
    const prisma = {
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(
      service.review(principal(), REQUEST_ID),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(tx.serviceRequest.update).not.toHaveBeenCalled();
    expect(tx.requestStatusHistory.create).not.toHaveBeenCalled();
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('uses the same authenticated-customer filter for request list and summary', async () => {
    const row = serviceRequest();
    const prisma = {
      serviceRequest: {
        findMany: jest.fn().mockImplementation(async ({ select }) => select ? [] : [row]),
        count: jest.fn().mockResolvedValue(1),
        groupBy: jest.fn().mockResolvedValue([
          { status: 'NEW', _count: { _all: 1 } },
        ]),
      },
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());
    const query = {
      page: 1,
      pageSize: 20,
      customerId: '00000000-0000-4000-8000-000000000999',
      equipmentIds: EQUIPMENT_ID,
      createdFrom: '2026-01-01T00:00:00.000Z',
      createdTo: '2026-12-31T23:59:59.999Z',
      status: 'NEW,RESOLVED',
      sort: '-createdAt' as const,
    };

    await service.list(principal('CUSTOMER'), query);
    const listedWhere = (
      prisma.serviceRequest.findMany as jest.Mock
    ).mock.calls.find(([args]) => !args.select)![0].where;
    const result = await service.summary(principal('CUSTOMER'), query);
    const summaryWhere = (
      prisma.serviceRequest.groupBy as jest.Mock
    ).mock.calls[0][0].where;

    expect(listedWhere).toEqual(summaryWhere);
    expect(summaryWhere).toMatchObject({
      tenantId: TENANT_ID,
      customerId: CUSTOMER_ID,
      equipmentId: { in: [EQUIPMENT_ID] },
      status: { in: ['NEW', 'RESOLVED'] },
      createdAt: {
        gte: new Date(query.createdFrom),
        lte: new Date(query.createdTo),
      },
    });
    expect(result).toEqual({
      total: 1,
      byStatus: {
        NEW: 1,
        REVIEWING: 0,
        AWAITING_INFO: 0,
        AWAITING_CUSTOMER_APPROVAL: 0,
        ACCEPTED: 0,
        PROCESSING: 0,
        RESOLVED: 0,
        CLOSED: 0,
        REJECTED: 0,
        CANCELLED: 0,
        COST_REJECTED: 0,
      },
    });
  });

  it.each([
    ['2026-12-13T16:59:59.999Z', '2026-12-13', false],
    ['2026-12-13T17:00:00.000Z', '2026-12-14', true],
  ])('checks expiration at Vietnam midnight (%s)', (instant, today, expired) => {
    const service = new ServiceRequestsService(
      {} as PrismaService, new FakeAssetClient(), new FakeInventoryClient(),
    ) as unknown as {
      todayInVietnam(): string;
      estimateHasExpired(estimate: { status: string; validUntil: Date | null }): boolean;
    };
    jest.useFakeTimers().setSystemTime(new Date(instant as string));
    try {
      expect(service.todayInVietnam()).toBe(today);
      const estimate = { status: 'SENT', validUntil: new Date('2026-12-13T00:00:00.000Z') };
      expect(service.estimateHasExpired(estimate)).toBe(expired);
      expect(service.estimateHasExpired({ ...estimate, status: 'APPROVED' })).toBe(false);
      expect(service.estimateHasExpired({ status: 'SENT', validUntil: null })).toBe(false);
    } finally { jest.useRealTimers(); }
  });

  it('returns a customer-safe report projection and rejects tenant-staff access', async () => {
    const service = new ServiceRequestsService(
      {} as PrismaService,
      new FakeAssetClient(), new FakeInventoryClient()
    );
    jest.spyOn(service, 'list').mockResolvedValue({
      page: 1,
      pageSize: 20,
      total: 1,
      items: [
        {
          ...publicReportFixture(),
          onsite: true,
          followUp: null,
        },
      ],
    });
    jest.spyOn(service, 'summary').mockResolvedValue({
      total: 1,
      byStatus: {
        NEW: 1,
        REVIEWING: 0,
        AWAITING_INFO: 0,
        AWAITING_CUSTOMER_APPROVAL: 0,
        ACCEPTED: 0,
        PROCESSING: 0,
        RESOLVED: 0,
        CLOSED: 0,
        REJECTED: 0,
        CANCELLED: 0,
        COST_REJECTED: 0,
      },
    });

    const result = await service.customerReport(principal('CUSTOMER'), {
      page: 1,
      pageSize: 20,
      sort: '-createdAt',
    });

    expect(result.items[0]).toHaveProperty('resolutionSummary');
    expect(result.items[0]).not.toHaveProperty('customerId');
    expect(result.items[0]).not.toHaveProperty('followUp');
    await expect(
      service.customerReport(principal('TENANT_STAFF'), {
        page: 1,
        pageSize: 20,
        sort: '-createdAt',
      }),
    ).rejects.toMatchObject({
      response: { code: 'FORBIDDEN' },
    });
  });

  it('hides another customer request as not found', async () => {
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([]),
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(null) },
    };
    const prisma = {
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(
      service.internalReference(principal('CUSTOMER'), REQUEST_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('hides another customer request before result-attachment composition', async () => {
    const findFirst = jest.fn().mockResolvedValue(null);
    const prisma = {
      serviceRequest: { findFirst },
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(
      service.authorizeResultAttachments(principal('CUSTOMER'), REQUEST_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: REQUEST_ID,
        tenantId: TENANT_ID,
        customerId: CUSTOMER_ID,
      },
    });
  });

  it('derives the customer from the principal and defers warranty snapshot until review', async () => {
    const row = serviceRequest({ requestNo: 'SR-2026-0007' });
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ last_value: 7n }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      serviceRequest: {
        create: jest.fn().mockResolvedValue(row),
      },
      requestStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      costEstimate: { findFirst: jest.fn().mockResolvedValue(null) },
    } as unknown as PrismaService;
    const assets = new FakeAssetClient();
    assets.equipment.set(EQUIPMENT_ID, {
      id: EQUIPMENT_ID,
      customerId: CUSTOMER_ID,
      customerSiteId: '00000000-0000-4000-8000-000000000411',
      locationId: null,
      assetCode: 'DEMO-EQUIPMENT',
      defaultServicingBranchId: USER_ID,
      status: 'ACTIVE',
    });
    assets.warranties.set(EQUIPMENT_ID, {
      equipmentId: EQUIPMENT_ID,
      date: '2026-10-21',
      result: 'IN_WARRANTY',
      warrantyId: '00000000-0000-4000-8000-000000001201',
      endDate: '2027-01-01',
    });
    const service = new ServiceRequestsService(prisma, assets, new FakeInventoryClient());
    const warrantyLookup = jest.spyOn(assets, 'getWarrantyStatus');

    const result = await service.create(principal('CUSTOMER'), {
      equipmentId: EQUIPMENT_ID,
      customerId: '00000000-0000-4000-8000-000000000999',
      type: 'REPAIR',
      title: 'Equipment stopped',
      description: 'The equipment no longer starts.',
    });

    expect(result.requestNo).toMatch(/^SR-\d{4}-0007$/);
    expect(result.warrantyCheck).toBeNull();
    expect(warrantyLookup).not.toHaveBeenCalled();
    expect(tx.serviceRequest.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: TENANT_ID,
        customerId: CUSTOMER_ID,
        equipmentId: EQUIPMENT_ID,
        requesterId: USER_ID,
      }),
    });
    expect(tx.serviceRequest.create.mock.calls[0][0].data).not.toHaveProperty(
      'warrantyCheckedBy',
    );
    expect(tx.$executeRawUnsafe.mock.calls.map((call) => call[5])).toEqual([
      'ServiceRequestCreated',
      'ServiceRequestStatusChanged',
    ]);
  });

  it('does not accept an out-of-warranty request before an estimate is approved', async () => {
    const row = serviceRequest({
      status: 'REVIEWING',
      warrantyCheckResult: 'OUT_OF_WARRANTY',
    });
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: REQUEST_ID }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(row),
        update: jest.fn(),
      },
      requestStatusHistory: { create: jest.fn() },
    };
    const prisma = {
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(service.accept(principal(), REQUEST_ID)).rejects.toMatchObject(
      {
        response: expect.objectContaining({ code: 'ESTIMATE_REQUIRED' }),
      },
    );
    expect(tx.serviceRequest.update).not.toHaveBeenCalled();
    expect(tx.requestStatusHistory.create).not.toHaveBeenCalled();
  });

  it('reviews and snapshots warranty atomically with the transition event', async () => {
    const initial = serviceRequest();
    const reviewing = serviceRequest({
      status: 'REVIEWING',
      warrantyCheckResult: 'OUT_OF_WARRANTY',
      warrantyId: '00000000-0000-4000-8000-000000001201',
      warrantyEndDate: new Date('2026-09-01T00:00:00.000Z'),
      warrantyCheckedBy: USER_ID,
      warrantyCheckedAt: new Date('2026-10-21T00:00:00.000Z'),
      reviewStartedAt: new Date('2026-10-21T00:00:00.000Z'),
    });
    const tx = {
      customerIssueReport: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: REQUEST_ID }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(initial),
        update: jest.fn().mockResolvedValue(reviewing),
      },
      requestStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(initial) },
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const assets = new FakeAssetClient();
    assets.warranties.set(EQUIPMENT_ID, {
      equipmentId: EQUIPMENT_ID,
      date: '2026-10-21',
      result: 'OUT_OF_WARRANTY',
      warrantyId: '00000000-0000-4000-8000-000000001201',
      endDate: '2026-09-01',
    });
    const service = new ServiceRequestsService(prisma, assets, new FakeInventoryClient());

    const result = await service.review(principal(), REQUEST_ID);

    expect(result.status).toBe('REVIEWING');
    expect(tx.serviceRequest.update).toHaveBeenCalledWith({
      where: { id: REQUEST_ID },
      data: expect.objectContaining({
        status: 'REVIEWING',
        warrantyCheckResult: 'OUT_OF_WARRANTY',
        warrantyId: '00000000-0000-4000-8000-000000001201',
        warrantyCheckedBy: USER_ID,
      }),
    });
    expect(tx.requestStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        oldStatus: 'NEW',
        newStatus: 'REVIEWING',
      }),
    });
    expect(tx.$executeRawUnsafe).toHaveBeenCalledTimes(1);
  });

  it('returns only the minimal scoped reference for internal callers', async () => {
    const request = serviceRequest();
    const prisma = {
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(request) },
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(
      service.internalReference(principal(), REQUEST_ID),
    ).resolves.toEqual({
      id: REQUEST_ID,
      requestNo: request.requestNo,
      branchId: request.branchId,
      status: request.status,
      title: request.title,
      customerId: CUSTOMER_ID,
      equipmentId: EQUIPMENT_ID,
      type: request.type,
      priority: request.priority,
    });
  });

  it('forbids tenant cancellation even with review permission', async () => {
    const service = new ServiceRequestsService({} as PrismaService, new FakeAssetClient(), new FakeInventoryClient());
    await expect(service.cancel(principal(), REQUEST_ID)).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'FORBIDDEN' }),
    });
  });

  it('allows customers to cancel a NEW request', async () => {
    const pending = serviceRequest({ status: 'NEW' });
    const cancelled = serviceRequest({ status: 'CANCELLED' });
    const tx = {
      customerIssueReport: { findFirst: jest.fn().mockResolvedValue(null) },
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: REQUEST_ID }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(pending),
        update: jest.fn().mockResolvedValue(cancelled),
      },
      requestStatusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(
      service.cancel(principal('CUSTOMER'), REQUEST_ID),
    ).resolves.toMatchObject({ status: 'CANCELLED' });
    expect(tx.requestStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        oldStatus: 'NEW',
        newStatus: 'CANCELLED',
      }),
    });
  });

  it('requires cancelling the active work order before a PROCESSING request', async () => {
    const processing = serviceRequest({ status: 'PROCESSING' });
    const tx = {
      $queryRawUnsafe: jest.fn().mockResolvedValue([{ id: REQUEST_ID }]),
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(processing),
        update: jest.fn(),
      },
      requestStatusHistory: { create: jest.fn() },
      $executeRawUnsafe: jest.fn(),
    };
    const prisma = {
      $transaction: jest.fn(
        (work: (transaction: typeof tx) => Promise<unknown>) => work(tx),
      ),
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await expect(service.cancel(principal('CUSTOMER'), REQUEST_ID)).rejects.toMatchObject(
      {
        response: expect.objectContaining({
          code: 'WORK_ORDER_CANCELLATION_REQUIRED',
          message: expect.stringContaining('active work order'),
        }),
      },
    );
    expect(tx.serviceRequest.update).not.toHaveBeenCalled();
    expect(tx.requestStatusHistory.create).not.toHaveBeenCalled();
    expect(tx.$executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('never includes internal comments for CUSTOMER accounts', async () => {
    const customer = {
      ...principal('CUSTOMER'),
      permissions: new Set<PermissionCode>([
        'service_request:read',
        'service_request:comment_internal',
      ]),
    };
    const findMany = jest.fn().mockResolvedValue([]);
    const prisma = {
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(serviceRequest()),
      },
      requestComment: { findMany },
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    await service.comments(customer, REQUEST_ID);

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ visibility: 'CUSTOMER' }),
      }),
    );
  });

  it('returns a chronological timeline and excludes internal activities for customers', async () => {
    const customer = {
      ...principal('CUSTOMER'),
      permissions: new Set<PermissionCode>([
        'service_request:read',
        'service_request:comment_internal',
      ]),
    };
    const statusChanges = [
      {
        id: '00000000-0000-4000-8000-000000000501',
        oldStatus: null,
        newStatus: 'NEW',
        changedBy: USER_ID,
        reason: null,
        changedAt: new Date('2026-10-20T10:00:00.000Z'),
      },
    ];
    const comments = [
      {
        id: '00000000-0000-4000-8000-000000000502',
        authorUserId: USER_ID,
        visibility: 'CUSTOMER',
        content: 'More information provided.',
        createdAt: new Date('2026-10-20T11:00:00.000Z'),
      },
    ];
    const findManyComments = jest.fn().mockResolvedValue(comments);
    const prisma = {
      serviceRequest: {
        findFirst: jest.fn().mockResolvedValue(serviceRequest()),
      },
      requestStatusHistory: {
        findMany: jest.fn().mockResolvedValue(statusChanges),
      },
      requestComment: { findMany: findManyComments },
    } as unknown as PrismaService;
    const service = new ServiceRequestsService(prisma, new FakeAssetClient(), new FakeInventoryClient());

    const history = await service.history(customer, REQUEST_ID);

    expect(history.map((item) => item.kind)).toEqual([
      'STATUS_CHANGED',
      'COMMENT_ADDED',
    ]);
    expect(findManyComments).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ visibility: 'CUSTOMER' }),
      }),
    );
  });
});

describe('site manager request scope', () => {
  const manager: Principal = {
    ...principal('CUSTOMER'), roles: ['CUSTOMER_SITE_MANAGER'], customerSiteId: USER_ID, assignmentRevision: 1,
    permissions: new Set(['service_request:create', 'service_request:read']),
  };
  const assets = new FakeAssetClient();
  assets.equipment.set(EQUIPMENT_ID, {
    id: EQUIPMENT_ID, customerId: CUSTOMER_ID, customerSiteId: REQUEST_ID,
    assetCode: 'OTHER', locationId: null, status: 'ACTIVE',
  });
  const groupBy = jest.fn().mockResolvedValue([]);
  const db = { serviceRequest: { findFirst: async () => serviceRequest(), groupBy } } as unknown as PrismaService;
  const service = new ServiceRequestsService(db, assets, new FakeInventoryClient());

  it('excludes equipment of another site in the same customer even with explicit filters', async () => {
    await service.summary(manager, { page: 1, pageSize: 10, sort: '-createdAt', equipmentId: EQUIPMENT_ID });
    expect(groupBy.mock.calls[0][0].where.AND).toContainEqual({ equipmentId: { in: [] } });
    await expect(service.summary(manager, { page: 1, pageSize: 10, sort: '-createdAt', siteId: REQUEST_ID })).rejects.toThrow(NotFoundException);
  });

  it('checks the current site on read, reply and creation', async () => {
    await expect(service.detail(manager, REQUEST_ID)).rejects.toThrow(NotFoundException);
    await expect(service.addComment(manager, REQUEST_ID, { content: 'Reply' })).rejects.toThrow(NotFoundException);
    await expect(service.prepareCreation(manager, {
      title: 'Repair', description: 'Stopped', equipmentId: EQUIPMENT_ID, type: 'REPAIR',
    })).rejects.toThrow(NotFoundException);
  });
});
