import { ConfigService } from '@nestjs/config';
import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { PlanningService } from './planning.service';
import type { PlanningScheduleDto } from './planning.dto';
import { batchGroupKey } from './batch-schedule';

const p = {
  tenantId: 'tenant',
  userId: 'staff',
  branchId: null,
  userType: 'TENANT_STAFF',
  customerId: null,
  sessionId: 'session',
  expiresAt: new Date(Date.now() + 60000),
  roles: ['TENANT_ADMIN'],
  permissions: new Set(['maintenance:manage']),
  accessToken: 'scoped-token',
} as Principal;
const terms = {
  maintenanceCount: '2',
  frequencyUnit: 'MONTH',
  frequencyValue: '6',
};
function setup() {
  const plans: Record<string, unknown>[] = [],
    commitments: Record<string, unknown>[] = [];
  const tx = {
    $queryRaw: jest.fn(),
    equipmentSnapshot: {
      findUnique: jest.fn().mockResolvedValue(null),
      upsert: jest.fn(),
    },
    maintenanceCommitment: {
      findFirst: jest.fn(
        async ({ where }) =>
          commitments.find((c) => c.equipmentId === where.equipmentId) ?? null,
      ),
      findUnique: jest.fn(async ({ where }) => {
        const c = commitments.find(
          (c) =>
            c.registrationId === where.tenantId_registrationId.registrationId,
        );
        return c
          ? { ...c, plans: plans.filter((plan) => plan.commitmentId === c.id) }
          : null;
      }),
      create: jest.fn(async ({ data }) => {
        const c = { id: `commit-${commitments.length}`, ...data };
        commitments.push(c);
        return { ...c, plans: [] };
      }),
    },
    maintenancePlan: {
      findMany: jest.fn(async ({ where }) =>
        plans.filter((plan) => plan.equipmentId === where.equipmentId),
      ),
      create: jest.fn(async ({ data }) => {
        const plan = {
          id: `plan-${plans.length}`,
          ...data,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        plans.push(plan);
        return plan;
      }),
    },
    maintenanceHistory: { create: jest.fn() },
  };
  const db = { ...tx, $transaction: jest.fn(async (fn) => fn(tx)) };
  const service = new PlanningService(
    db as unknown as PrismaService,
    new ConfigService({ ASSET_SERVICE_URL: 'http://asset.test' }),
  );
  const client = (service as unknown as { asset: { get: jest.Mock } }).asset;
  client.get = jest.fn(async (path: string) => {
    const id = path.split('/')[path.startsWith('/internal/') ? 3 : 2];
    if (path.endsWith('/service-entitlements'))
      return {
        registrationId: `reg-${id}`,
        status: 'COMPLETED',
        commitment: {
          batchCode: id === 'other-lot' ? 'LO-02' : 'LO-01',
          maintenance: { status: 'YES', snapshot: terms },
        },
      };
    return {
      id,
      customerId: 'customer',
      customerSiteId: 'site',
      modelId: 'model',
      status: 'ACTIVE',
      snapshotVersion: 1,
      handoverDate: id === 'eq-2' ? '2026-02-10' : '2026-01-10',
    };
  });
  const dto: PlanningScheduleDto = {
    items: [{ equipmentId: 'eq-1' }, { equipmentId: 'eq-2' }],
    branchId: 'branch',
    name: 'Bảo trì lô',
    sourceMode: 'CUSTOM_COMMITMENT',
    useImportedSchedule: true,
    scheduleMode: 'RECURRING',
    frequencyUnit: 'YEAR',
    frequencyValue: 100,
    maxOccurrences: 99,
    batchGroupKey: batchGroupKey(
      'customer',
      'model',
      'LO-01',
      terms,
      'unused',
      'site',
    ),
    checklist: [
      {
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Kiểm tra',
        action: 'INSPECT',
        instructions: '',
        required: true,
        allowNotApplicable: false,
      },
    ],
  };
  return { service, dto, db, tx, client, plans };
}

describe('Planning a complete imported batch', () => {
  it('previews and persists the source schedule for each serial and replays without duplicates', async () => {
    const { service, dto, plans, client, tx } = setup();
    const preview = await service.preview(p, dto);
    expect(preview.valid).toBe(true);
    expect(preview.items.map((item) => item.occurrences)).toEqual([
      ['2026-07-10', '2027-01-10'],
      ['2026-08-10', '2027-02-10'],
    ]);
    expect((await service.commit(p, dto)).committed).toBe(2);
    expect(
      plans.map((plan) => [
        plan.maxOccurrences,
        plan.frequencyUnit,
        plan.frequencyValue,
      ]),
    ).toEqual([
      [2, 'MONTH', 6],
      [2, 'MONTH', 6],
    ]);
    expect((await service.commit(p, dto)).committed).toBe(2);
    expect(plans).toHaveLength(2);
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(client.get).toHaveBeenCalledWith('/internal/equipment/eq-1', {
      accessToken: 'scoped-token',
    });
    expect(tx.maintenancePlan.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ tenantId: 'tenant' }),
      }),
    );
  });
  it('rejects a serial from another lot and a forged registration before writing', async () => {
    const { service, dto, plans } = setup();
    await expect(
      service.commit(p, { ...dto, items: [{ equipmentId: 'other-lot' }] }),
    ).rejects.toMatchObject({ response: { code: 'BATCH_GROUP_MISMATCH' } });
    await expect(
      service.commit(p, {
        ...dto,
        items: [{ equipmentId: 'eq-1', registrationId: 'foreign-reg' }],
      }),
    ).rejects.toMatchObject({ response: { code: 'REGISTRATION_MISMATCH' } });
    expect(plans).toHaveLength(0);
  });
});
