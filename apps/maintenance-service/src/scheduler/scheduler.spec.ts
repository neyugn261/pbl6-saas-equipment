import { ConfigService } from '@nestjs/config';
import { SchedulerService } from './scheduler.service';
import type { PrismaService } from '../prisma/prisma.service';

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const BRANCH_ID = '00000000-0000-4000-8000-000000000002';
const PLAN_ID = '00000000-0000-4000-8000-000000000010';
const EQ_ID = '00000000-0000-4000-8000-000000000020';
const CUST_ID = '00000000-0000-4000-8000-000000000030';
const SITE_ID = '00000000-0000-4000-8000-000000000040';
const TASK_ID = '00000000-0000-4000-8000-000000000050';
const ITEM_ID = '00000000-0000-4000-8000-000000000060';

describe('SchedulerService K3 finite & fixed-date task generation', () => {
  it('generates task with branchId for FIXED_DATES and deactivates plan after final date', async () => {
    const outboxPayloads: unknown[] = [];
    const updatedPlans: unknown[] = [];
    const updatedCommitments: unknown[] = [];
    const plan = {
      id: PLAN_ID,
      tenantId: TENANT_ID,
      equipmentId: EQ_ID,
      customerId: CUST_ID,
      customerSiteId: SITE_ID,
      branchId: BRANCH_ID,
      commitmentId: 'commit-1',
      scheduleMode: 'FIXED_DATES',
      fixedDates: ['2026-11-29'],
      maxOccurrences: 1,
      policyVersionId: null,
      checklist: [
        {
          id: ITEM_ID,
          title: 'Chạy thử cuối kỳ',
          action: 'TEST',
          instructions: 'Chạy thử có tải',
          required: true,
          allowNotApplicable: false,
        },
      ],
      snapshotVersion: 1,
      name: 'Bảo trì cố định',
      frequencyUnit: 'DAY',
      frequencyValue: 1,
      anchorDate: new Date('2026-11-29T00:00:00Z'),
      nextDueDate: new Date('2026-11-29T00:00:00Z'),
      endDate: null,
      status: 'ACTIVE',
    };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: PLAN_ID }]),
      $executeRawUnsafe: jest.fn().mockImplementation(async (_sql, ...args) => {
        if (typeof args[4] === 'string' && args[4] === 'MaintenanceTaskDue') {
          outboxPayloads.push({
            eventType: args[4],
            eventVersion: args[5],
            envelope: JSON.parse(String(args[6])),
          });
        }
        return 1;
      }),
      maintenancePlan: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(plan),
        update: jest.fn().mockImplementation(async ({ data }) => {
          updatedPlans.push(data);
          return { ...plan, ...data };
        }),
        count: jest.fn().mockResolvedValue(0),
      },
      equipmentSnapshot: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      maintenanceTask: {
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockResolvedValue({
          id: TASK_ID,
          tenantId: TENANT_ID,
          maintenancePlanId: PLAN_ID,
          scheduledDate: new Date('2026-11-29T00:00:00Z'),
          customerId: CUST_ID,
          customerSiteId: SITE_ID,
          status: 'PENDING',
        }),
      },
      maintenanceHistory: { create: jest.fn() },
      maintenanceCommitment: {
        update: jest.fn().mockImplementation(async ({ data }) => {
          updatedCommitments.push(data);
          return data;
        }),
      },
    };
    const db = {
      $transaction: jest.fn((fn) => fn(tx)),
    } as unknown as PrismaService;

    const scheduler = new SchedulerService(
      db,
      new ConfigService({
        MAINTENANCE_SCHEDULER_ENABLED: 'false',
        MAINTENANCE_SCHEDULER_INTERVAL_MS: 60000,
      }),
    );

    const created = await scheduler.tick('2026-11-29', TENANT_ID);
    expect(created).toBe(1);
    expect(outboxPayloads).toHaveLength(1);
    expect(outboxPayloads[0]).toMatchObject({
      eventType: 'MaintenanceTaskDue',
      eventVersion: 2,
      envelope: {
        data: {
          branchId: BRANCH_ID,
          maintenanceTaskId: TASK_ID,
          maintenancePlanId: PLAN_ID,
          scheduledDate: '2026-11-29',
          policyVersionId: PLAN_ID,
        },
      },
    });
    expect(updatedPlans).toContainEqual({ status: 'INACTIVE' });
    expect(updatedCommitments).toContainEqual({ planningStatus: 'INACTIVE' });
  });

  it('stops RECURRING plan once maxOccurrences is reached', async () => {
    const updatedPlans: unknown[] = [];
    const plan = {
      id: PLAN_ID,
      tenantId: TENANT_ID,
      equipmentId: EQ_ID,
      customerId: CUST_ID,
      customerSiteId: SITE_ID,
      branchId: BRANCH_ID,
      commitmentId: null,
      scheduleMode: 'RECURRING',
      fixedDates: null,
      maxOccurrences: 2,
      policyVersionId: null,
      checklist: null,
      snapshotVersion: 1,
      name: 'Bảo trì 2 lần',
      frequencyUnit: 'MONTH',
      frequencyValue: 6,
      anchorDate: new Date('2026-06-01T00:00:00Z'),
      nextDueDate: new Date('2026-12-01T00:00:00Z'),
      endDate: new Date('2027-01-01T00:00:00Z'),
      status: 'ACTIVE',
    };

    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ id: PLAN_ID }]),
      $executeRawUnsafe: jest.fn().mockResolvedValue(1),
      maintenancePlan: {
        findUniqueOrThrow: jest.fn().mockResolvedValue(plan),
        update: jest.fn().mockImplementation(async ({ data }) => {
          updatedPlans.push(data);
          return { ...plan, ...data };
        }),
      },
      equipmentSnapshot: {
        findUnique: jest.fn().mockResolvedValue(null),
      },
      maintenanceTask: {
        count: jest
          .fn()
          .mockResolvedValueOnce(1) // before creating 2nd
          .mockResolvedValueOnce(2), // after creating 2nd -> maxOccurrences reached
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({
          id: TASK_ID,
          tenantId: TENANT_ID,
          maintenancePlanId: PLAN_ID,
          scheduledDate: new Date('2026-12-01T00:00:00Z'),
          customerId: CUST_ID,
          customerSiteId: SITE_ID,
          status: 'PENDING',
        }),
      },
      maintenanceHistory: { create: jest.fn() },
    };
    const db = {
      $transaction: jest.fn((fn) => fn(tx)),
    } as unknown as PrismaService;

    const scheduler = new SchedulerService(
      db,
      new ConfigService({
        MAINTENANCE_SCHEDULER_ENABLED: 'false',
        MAINTENANCE_SCHEDULER_INTERVAL_MS: 60000,
      }),
    );

    const created = await scheduler.tick('2026-12-01', TENANT_ID);
    expect(created).toBe(1);
    expect(updatedPlans).toEqual([{ status: 'INACTIVE' }]);
  });
});
