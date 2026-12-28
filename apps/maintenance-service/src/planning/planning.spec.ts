import 'reflect-metadata';
import { ConfigService } from '@nestjs/config';
import { Events, type EventEnvelope } from '@pbl6/event-contracts';
import type { Principal } from '@pbl6/auth';
import { calculateSchedulePreview } from './planning.calculator';
import { PlanningService, resolvePlanningState } from './planning.service';
import type { PlanningScheduleDto } from './planning.dto';
import { SellerHandoverEventsConsumer } from '../events/seller-handover-events.consumer';
import type { PrismaService } from '../prisma/prisma.service';

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const BRANCH_ID = '00000000-0000-4000-8000-000000000002';
const USER_ID = '00000000-0000-4000-8000-000000000003';
const EQ_ID = '00000000-0000-4000-8000-000000000010';
const REG_ID = '00000000-0000-4000-8000-000000000020';
const CUST_ID = '00000000-0000-4000-8000-000000000030';
const SITE_ID = '00000000-0000-4000-8000-000000000040';
const ITEM_ID = '00000000-0000-4000-8000-000000000050';

const checklist = [
  {
    id: ITEM_ID,
    title: 'Kiểm tra an toàn và vệ sinh máy',
    action: 'SAFETY_CHECK' as const,
    instructions: 'Ngắt nguồn trước khi thao tác',
    required: true,
    allowNotApplicable: false,
  },
];

function createPrincipal(branchId: string | null = BRANCH_ID): Principal {
  return {
    userId: USER_ID,
    branchId,
    tenantId: TENANT_ID,
    sessionId: 'session-1',
    userType: 'TENANT_STAFF',
    roles: branchId ? ['SERVICE_MANAGER'] : ['TENANT_ADMIN'],
    permissions: new Set([
      'maintenance:read',
      'maintenance:manage',
      'equipment:read',
      'equipment:manage',
    ]),
    customerId: null,
    accessToken: 'test-token',
    expiresAt: new Date(Date.now() + 60_000),
  };
}

describe('K1-K3 planning state & schedule calculator', () => {
  it('distinguishes all five planning states accurately', () => {
    expect(
      resolvePlanningState({ maintenanceStatus: 'NO', plans: [] }),
    ).toBe('NO_PACKAGE');
    expect(
      resolvePlanningState({ maintenanceStatus: 'UNKNOWN', plans: [] }),
    ).toBe('MISSING_COMMITMENT');
    expect(
      resolvePlanningState({ maintenanceStatus: 'YES', plans: [] }),
    ).toBe('WAITING_PLANNING');
    expect(
      resolvePlanningState({
        maintenanceStatus: 'YES',
        plans: [{ status: 'AWAITING_HANDOVER' }],
      }),
    ).toBe('PREPARED');
    expect(
      resolvePlanningState({
        maintenanceStatus: 'YES',
        plans: [{ status: 'ACTIVE' }],
      }),
    ).toBe('ACTIVE');
    expect(
      resolvePlanningState({
        maintenanceStatus: 'YES',
        plans: [{ status: 'INACTIVE' }],
      }),
    ).toBe('INACTIVE');
  });

  it('computes recurring finite schedule ("2 times in year 1") and pre-handover state', () => {
    const dto: PlanningScheduleDto = {
      items: [{ equipmentId: EQ_ID, registrationId: REG_ID }],
      branchId: BRANCH_ID,
      sourceMode: 'CUSTOM_COMMITMENT',
      scheduleMode: 'RECURRING',
      name: 'Bảo trì năm đầu 2 lần',
      frequencyUnit: 'MONTH',
      frequencyValue: 6,
      firstDueDate: '2026-06-01',
      termMode: 'YEARS',
      termYears: 1,
      maxOccurrences: 2,
      checklist,
    };

    const preHandover = calculateSchedulePreview({
      dto,
      handoverCompleted: false,
      effectiveDate: '2026-01-01',
      commitmentEndDate: null,
      warrantyEndDate: null,
    });
    expect(preHandover.error).toBeNull();
    expect(preHandover.expectedPlanStatus).toBe('AWAITING_HANDOVER');
    expect(preHandover.occurrences).toEqual(['2026-06-01', '2026-12-01']);
    expect(preHandover.endDate).toBe('2027-01-01');
    expect(preHandover.maxOccurrences).toBe(2);

    const postHandover = calculateSchedulePreview({
      dto,
      handoverCompleted: true,
      effectiveDate: '2026-01-01',
      commitmentEndDate: null,
      warrantyEndDate: null,
    });
    expect(postHandover.expectedPlanStatus).toBe('ACTIVE');
  });

  it('preserves fixedDates and rejects dates outside effective period', () => {
    const dto: PlanningScheduleDto = {
      items: [{ equipmentId: EQ_ID }],
      branchId: BRANCH_ID,
      sourceMode: 'CUSTOM_COMMITMENT',
      scheduleMode: 'FIXED_DATES',
      name: 'Bảo trì ngày cố định',
      fixedDates: ['2026-12-01', '2027-06-01', '2026-12-01'],
      checklist,
    };

    const valid = calculateSchedulePreview({
      dto,
      handoverCompleted: true,
      effectiveDate: '2026-11-01',
      commitmentEndDate: '2027-11-01',
      warrantyEndDate: null,
    });
    expect(valid.error).toBeNull();
    expect(valid.occurrences).toEqual(['2026-12-01', '2027-06-01']);
    expect(valid.maxOccurrences).toBe(2);

    const tooEarly = calculateSchedulePreview({
      dto: { ...dto, fixedDates: ['2026-10-01'] },
      handoverCompleted: true,
      effectiveDate: '2026-11-01',
      commitmentEndDate: '2027-11-01',
      warrantyEndDate: null,
    });
    expect(tooEarly.errorCode).toBe('DATE_BEFORE_EFFECTIVE');
  });

  it('requires valid warrantyEndDate when termMode is WARRANTY_END', () => {
    const dto: PlanningScheduleDto = {
      items: [{ equipmentId: EQ_ID }],
      branchId: BRANCH_ID,
      sourceMode: 'MODEL_POLICY',
      scheduleMode: 'RECURRING',
      name: 'Bảo trì hết bảo hành',
      frequencyUnit: 'MONTH',
      frequencyValue: 3,
      firstDueDate: '2026-04-01',
      termMode: 'WARRANTY_END',
      checklist,
    };

    const missingWarranty = calculateSchedulePreview({
      dto,
      handoverCompleted: true,
      effectiveDate: '2026-01-01',
      commitmentEndDate: null,
      warrantyEndDate: null,
    });
    expect(missingWarranty.errorCode).toBe('WARRANTY_END_REQUIRED');

    const withWarranty = calculateSchedulePreview({
      dto,
      handoverCompleted: true,
      effectiveDate: '2026-01-01',
      commitmentEndDate: null,
      warrantyEndDate: '2026-12-31',
    });
    expect(withWarranty.error).toBeNull();
    expect(withWarranty.endDate).toBe('2026-12-31');
    expect(withWarranty.occurrences).toEqual([
      '2026-04-01',
      '2026-07-01',
      '2026-10-01',
    ]);
  });
});

describe('K3 SellerHandoverEventsConsumer (two-way activation & idempotency)', () => {
  it('records WAITING_PLANNING without auto-creating plan when handover arrives first', async () => {
    const createdCommitments: unknown[] = [];
    const tx = {
      $queryRaw: jest.fn(),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      maintenanceCommitment: {
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(async ({ data }) => {
          createdCommitments.push(data);
          return data;
        }),
      },
    };
    const db = {
      $transaction: jest.fn((fn) => fn(tx)),
    } as unknown as PrismaService;

    const consumer = new SellerHandoverEventsConsumer(db);
    const envelope: EventEnvelope = {
      eventId: '00000000-0000-4000-8000-000000000099',
      eventType: Events.SellerEquipmentHandoverCompleted.type,
      eventVersion: Events.SellerEquipmentHandoverCompleted.version,
      producer: 'asset-service',
      tenantId: TENANT_ID,
      aggregateType: 'EquipmentRegistration',
      aggregateId: REG_ID,
      occurredAt: '2026-11-01T00:00:00.000Z',
      correlationId: null,
      payload: {
        registrationId: REG_ID,
        equipmentId: EQ_ID,
        assetCode: 'TS-001',
        customerId: CUST_ID,
        customerSiteId: SITE_ID,
        effectiveDate: '2026-11-01',
        commitmentVersion: 1,
        handoverStatus: 'COMPLETED',
        snapshot: {
          schema: 'seller-intake.v1',
          maintenance: { status: 'YES', count: 2, fixedDates: ['2026-12-01'] },
          warranty: { endDate: '2027-10-31' },
        },
      },
    };

    await consumer.handle(envelope);
    expect(createdCommitments).toHaveLength(1);
    expect(createdCommitments[0]).toMatchObject({
      registrationId: REG_ID,
      equipmentId: EQ_ID,
      maintenanceStatus: 'YES',
      planningStatus: 'WAITING_PLANNING',
      handoverCompleted: true,
      scheduleLocked: false,
      maintenanceCount: 2,
    });
  });

  it('activates existing AWAITING_HANDOVER plan when handover completes later', async () => {
    const updatedPlans: unknown[] = [];
    const historyRows: unknown[] = [];
    const updatedCommitments: unknown[] = [];
    const tx = {
      $queryRaw: jest.fn(),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      maintenanceCommitment: {
        findUnique: jest.fn().mockResolvedValue({
          id: 'commit-1',
          tenantId: TENANT_ID,
          registrationId: REG_ID,
          equipmentId: EQ_ID,
          commitmentVersion: 1,
          scheduleLocked: true,
          planningStatus: 'PREPARED',
          plans: [
            {
              id: 'plan-1',
              tenantId: TENANT_ID,
              status: 'AWAITING_HANDOVER',
              termMode: 'WARRANTY_END',
              termYears: null,
              endDate: null,
              frequencyUnit: 'MONTH',
              frequencyValue: 3,
              anchorDate: new Date('2026-11-01T00:00:00Z'),
              nextDueDate: new Date('2026-11-01T00:00:00Z'),
            },
          ],
        }),
        update: jest.fn().mockImplementation(async ({ data }) => {
          updatedCommitments.push(data);
          return data;
        }),
      },
      maintenancePlan: {
        update: jest.fn().mockImplementation(async ({ data }) => {
          updatedPlans.push(data);
          return { id: 'plan-1', ...data };
        }),
      },
      maintenanceHistory: {
        create: jest.fn().mockImplementation(async ({ data }) => {
          historyRows.push(data);
          return data;
        }),
      },
    };
    const db = {
      $transaction: jest.fn((fn) => fn(tx)),
    } as unknown as PrismaService;

    const consumer = new SellerHandoverEventsConsumer(db);
    const envelope: EventEnvelope = {
      eventId: '00000000-0000-4000-8000-000000000100',
      eventType: Events.SellerEquipmentHandoverCompleted.type,
      eventVersion: Events.SellerEquipmentHandoverCompleted.version,
      producer: 'asset-service',
      tenantId: TENANT_ID,
      aggregateType: 'EquipmentRegistration',
      aggregateId: REG_ID,
      occurredAt: '2026-11-01T00:00:00.000Z',
      correlationId: null,
      payload: {
        registrationId: REG_ID,
        equipmentId: EQ_ID,
        assetCode: 'TS-001',
        customerId: CUST_ID,
        customerSiteId: SITE_ID,
        effectiveDate: '2026-11-01',
        commitmentVersion: 1,
        handoverStatus: 'COMPLETED',
        snapshot: {
          schema: 'seller-intake.v1',
          maintenance: { status: 'YES', count: 2, fixedDates: [] },
          warranty: { endDate: '2027-10-31' },
        },
      },
    };

    await consumer.handle(envelope);
    expect(updatedPlans).toHaveLength(1);
    expect(updatedPlans[0]).toMatchObject({ status: 'ACTIVE' });
    expect(updatedCommitments[0]).toMatchObject({
      planningStatus: 'ACTIVE',
      handoverCompleted: true,
    });
    expect(historyRows).toHaveLength(1);
    expect(historyRows[0]).toMatchObject({
      eventType: 'PLAN_ACTIVATED_ON_HANDOVER',
    });
  });
});

describe('K1 PlanningService.queue deduplication & filtering', () => {
  it('deduplicates equipment entries and filters by branch and planningState', async () => {
    const db = {
      maintenanceCommitment: {
        findMany: jest.fn().mockResolvedValue([]),
      },
      maintenancePlan: {
        findMany: jest.fn().mockResolvedValue([]),
      },
    } as unknown as PrismaService;
    const service = new PlanningService(
      db,
      new ConfigService({ ASSET_SERVICE_URL: 'http://asset.test' }),
    );
    // Spy private asset client fetch
    jest
      .spyOn(
        service as unknown as {
          fetchAllSellerIntake: () => Promise<unknown[]>;
        },
        'fetchAllSellerIntake',
      )
      .mockResolvedValue([
        {
          id: REG_ID,
          status: 'COMPLETED',
          equipmentId: EQ_ID,
          importedCommitment: {
            maintenance: { status: 'YES', snapshot: { maintenanceCount: '2' } },
          },
          equipment: {
            id: EQ_ID,
            assetCode: 'TS-001',
            serialNumber: 'SN-001',
            customerId: CUST_ID,
            customerSiteId: SITE_ID,
            status: 'ACTIVE',
            modelId: 'model-1',
            model: { id: 'model-1', code: 'M1', name: 'Máy nén A' },
          },
        },
        {
          id: 'reg-warranty-only',
          status: 'COMPLETED',
          equipmentId: 'eq-warranty-only',
          importedCommitment: {
            maintenance: { status: 'NO' },
          },
          equipment: {
            id: 'eq-warranty-only',
            assetCode: 'TS-002',
            serialNumber: 'SN-002',
            customerId: CUST_ID,
            customerSiteId: SITE_ID,
            status: 'ACTIVE',
            modelId: 'model-1',
            model: { id: 'model-1', code: 'M1', name: 'Máy nén A' },
          },
        },
      ]);

    const res = await service.queue(createPrincipal(null), {
      page: 1,
      pageSize: 20,
    });
    // Default queue excludes NO_PACKAGE machine
    expect(res.items).toHaveLength(1);
    expect(res.items[0].equipmentId).toBe(EQ_ID);
    expect(res.items[0].planningState).toBe('WAITING_PLANNING');
    expect(res.counts.waitingPlanning).toBe(1);

    const manager = createPrincipal();
    const unassigned = await service.queue(manager, { page: 1, pageSize: 20 });
    expect(unassigned.items).toHaveLength(0);
    expect(unassigned.groups).toHaveLength(0);
    expect(unassigned.counts.waitingPlanning).toBe(0);
    const branches = jest.spyOn(
      service as unknown as { resolveSiteDefaultBranches: () => Promise<Map<string, string>> },
      'resolveSiteDefaultBranches',
    );
    branches.mockResolvedValue(new Map([[`${CUST_ID}:${SITE_ID}`, BRANCH_ID]]));
    const own = await service.queue(manager, { page: 1, pageSize: 20 });
    expect(own.items).toHaveLength(1);
    expect(own.counts.waitingPlanning).toBe(1);
    branches.mockResolvedValue(new Map([[`${CUST_ID}:${SITE_ID}`, 'other']]));
    const other = await service.queue(manager, { page: 1, pageSize: 20 });
    expect(other.items).toHaveLength(0);
    expect(other.counts.waitingPlanning).toBe(0);
  });
});
