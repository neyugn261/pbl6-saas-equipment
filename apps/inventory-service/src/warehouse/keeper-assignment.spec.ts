import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { WarehouseOperationsService } from './warehouse.service';
import { WarehouseScopeGuard } from './warehouse-scope';

const admin: Principal = {
  tenantId: 'tenant',
  userId: 'admin',
  userType: 'TENANT_STAFF',
  roles: ['TENANT_ADMIN'],
  sessionId: 'session',
  permissions: new Set(['inventory:read']),
  customerId: null,
  accessToken: 'test-only',
  expiresAt: new Date(Date.now() + 60000),
};
const warehouse = { id: 'warehouse', branchId: 'branch', status: 'ACTIVE' };
const input = {
  warehouseId: warehouse.id,
  reason: 'Bàn giao',
  expectedAssignmentId: 'first',
};

function setup() {
  const before = {
    id: 'first',
    tenantId: 'tenant',
    userId: 'old',
    warehouseId: warehouse.id,
  };
  const rows = [before];
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([{ status: 'ACTIVE' }]),
    warehouseAssignment: {
      findMany: async () => [...rows],
      findUnique: async ({
        where,
      }: {
        where: { tenantId_userId: { userId: string } };
      }) => {
        const row = rows.find((a) => a.userId === where.tenantId_userId.userId);
        return row ? { ...row, warehouse } : null;
      },
      delete: jest.fn(() => rows.pop()),
      create: jest.fn(({ data }: { data: typeof before }) => {
        const next = { ...data, id: 'second' };
        rows.push(next);
        return next;
      }),
    },
    inventoryAudit: { create: jest.fn() },
  };
  const db = { ...tx, $transaction: (fn: (t: typeof tx) => unknown) => fn(tx) };
  const refs = {
    user: async (id: string) => ({
      id,
      tenantId: 'tenant',
      userType: 'TENANT_STAFF',
      roles: ['INVENTORY_STAFF'],
      status: 'ACTIVE',
      fullName: id,
    }),
    branchUsers: async () =>
      ['new', 'other', 'old'].map((userId) => ({ userId, isPrimary: true })),
  };
  const service = new WarehouseOperationsService(
    db as never,
    { warehouse: async () => warehouse } as never,
    {} as never,
    refs as never,
    {} as never,
  );
  const guard = new WarehouseScopeGuard(db as never);
  const access = (userId: string) =>
    guard.canActivate({
      switchToHttp: () => ({
        getRequest: () => ({
          user: {
            ...admin,
            userId,
            branchId: 'branch',
            roles: ['INVENTORY_STAFF'],
          },
          path: '/stocks',
          query: {},
          params: {},
        }),
      }),
    } as never);
  return { service, tx, access };
}

it('hands over access, audits both keepers and rejects stale confirmations', async () => {
  const { service, tx, access } = setup();
  await expect(access('old')).resolves.toBe(true);
  await service.assign(admin, 'new', input);
  await expect(access('old')).rejects.toThrow(ForbiddenException);
  await expect(access('new')).resolves.toBe(true);
  await expect(service.assign(admin, 'other', input)).rejects.toThrow(
    ConflictException,
  );
  expect(tx.inventoryAudit.create).toHaveBeenCalledTimes(1);
  expect(tx.inventoryAudit.create.mock.calls[0][0].data).toMatchObject({
    actorId: 'admin',
    before: { userId: 'old' },
    after: { userId: 'new', reason: 'Bàn giao' },
  });
});

it('does not replace a keeper without confirmation or take an assigned employee', async () => {
  const { service, tx } = setup();
  await expect(
    service.assign(admin, 'new', { ...input, expectedAssignmentId: undefined }),
  ).rejects.toThrow(ConflictException);
  await expect(service.assign(admin, 'old', input)).rejects.toThrow(
    ConflictException,
  );
  await expect(
    service.assign({ ...admin, roles: ['INVENTORY_STAFF'] }, 'new', input),
  ).rejects.toThrow(ForbiddenException);
  expect(tx.warehouseAssignment.delete).not.toHaveBeenCalled();
});
