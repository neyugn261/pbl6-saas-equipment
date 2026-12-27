import 'reflect-metadata';
import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import type { OrganizationClient } from '../organization/organization-client';
import { EquipmentResponsibilityController } from './equipment-responsibility.controller';

const id = '00000000-0000-4000-8000-000000000101',
  tenantId = '00000000-0000-4000-8000-000000000001';
const sold = '00000000-0000-4000-8000-000000000301',
  serviceBranch = '00000000-0000-4000-8000-000000000302';
const now = new Date('2026-12-25T00:00:00Z');
const p = {
  tenantId,
  userId: id,
  userType: 'TENANT_STAFF',
  roles: ['TENANT_ADMIN'],
} as unknown as Principal;
function setup(overrides: Record<string, unknown> = {}) {
  const row = {
    id,
    tenantId,
    customerId: id,
    customerSiteId: id,
    locationId: null,
    soldBranchId: sold,
    serviceBranchId: null,
    status: 'ACTIVE',
    updatedAt: now,
    ...overrides,
  };
  const tx = {
    $queryRaw: jest.fn(),
    equipment: {
      findFirst: jest.fn().mockResolvedValue(row),
      update: jest
        .fn()
        .mockImplementation(async ({ data }) => ({ ...row, ...data })),
    },
    equipmentHistory: { create: jest.fn() },
  };
  const db = {
    equipment: { findFirst: jest.fn().mockResolvedValue(row) },
    $transaction: jest.fn().mockImplementation(async (fn) => fn(tx)),
  };
  const org = {
    getSite: jest
      .fn()
      .mockResolvedValue({ defaultServicingBranchId: serviceBranch }),
    getBranch: jest
      .fn()
      .mockImplementation(async (key) => ({
        id: key,
        status: 'ACTIVE',
        name: 'Branch',
      })),
  };
  return {
    db,
    tx,
    org,
    controller: new EquipmentResponsibilityController(
      db as unknown as PrismaService,
      org as unknown as OrganizationClient,
    ),
  };
}
describe('Equipment branch responsibility', () => {
  it('looks up equipment only within the caller tenant', async () => {
    const { db, controller } = setup();
    await controller.view(p, id);
    expect(db.equipment.findFirst).toHaveBeenCalledWith({
      where: { id, tenantId },
    });
  });
  it('does not silently fall back when the designated branch is inactive', async () => {
    const { org, controller } = setup({ serviceBranchId: serviceBranch });
    org.getBranch.mockResolvedValue({
      id: serviceBranch,
      status: 'INACTIVE',
      name: 'Closed branch',
    });
    expect(await controller.view(p, id)).toMatchObject({
      effectiveBranchId: null,
      source: 'EQUIPMENT',
    });
  });
  it('preserves the original selling branch', async () => {
    const { tx, controller } = setup();
    await expect(
      controller.save(p, id, {
        soldBranchId: serviceBranch,
        updatedAt: now.toISOString(),
        reason: 'Change',
      }),
    ).rejects.toThrow();
    expect(tx.equipment.update).not.toHaveBeenCalled();
  });
  it('rejects a stale equipment version', async () => {
    const { tx, controller } = setup();
    await expect(
      controller.save(p, id, {
        updatedAt: '2026-12-24T00:00:00.000Z',
        serviceBranchId: serviceBranch,
        reason: 'Change',
      }),
    ).rejects.toThrow();
    expect(tx.equipment.update).not.toHaveBeenCalled();
  });
  it('changes only future equipment responsibility and records the reason', async () => {
    const { tx, controller } = setup();
    await controller.save(p, id, {
      updatedAt: now.toISOString(),
      serviceBranchId: serviceBranch,
      reason: 'Future service assignment',
    });
    expect(tx.equipment.update).toHaveBeenCalledWith({
      where: { id },
      data: { soldBranchId: sold, serviceBranchId: serviceBranch },
    });
    expect(tx.equipmentHistory.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          tenantId,
          equipmentId: id,
          eventType: 'RESPONSIBILITY_CHANGED',
          createdBy: id,
          changes: expect.objectContaining({
            reason: 'Future service assignment',
          }),
        }),
      }),
    );
  });
});
