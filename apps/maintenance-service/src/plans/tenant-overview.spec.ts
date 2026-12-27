import 'reflect-metadata';
import type { Principal, DataScope } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { PlansRepository } from './plans.repository';
import { PlansService } from './plans.service';
import type { AssetClient } from '../asset/asset.client';
import { ListTasksDto } from './dto';

const tenantId = '00000000-0000-4000-8000-000000000001';
const branchId = '00000000-0000-4000-8000-000000000301';
const other = '00000000-0000-4000-8000-000000000302';
const principal = (admin: boolean) =>
  ({
    tenantId,
    branchId,
    userType: 'TENANT_STAFF',
    roles: [admin ? 'TENANT_ADMIN' : 'SERVICE_MANAGER'],
  }) as unknown as Principal;
describe('Tenant overview maintenance filters', () => {
  it('keeps overdue rows and counts on the same tenant and branch predicate', async () => {
    const findMany = jest.fn().mockResolvedValue([]),
      count = jest.fn().mockResolvedValue(0);
    const repo = new PlansRepository({
      maintenanceTask: { findMany, count },
    } as unknown as PrismaService);
    await repo.listTasks(
      { tenantId } as DataScope,
      { page: 1, pageSize: 20, branchId, overdue: 'true' } as ListTasksDto,
    );
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({
      tenantId,
      maintenancePlan: { tenantId, branchId },
      status: { in: ['PENDING', 'WORK_ORDER_CREATED'] },
    });
    expect(where.scheduledDate.lt).toBeInstanceOf(Date);
    expect(count).toHaveBeenCalledWith({ where });
  });
  it('rejects service manager task queries for a different branch', async () => {
    const listTasks = jest.fn();
    const service = new PlansService(
      { listTasks } as unknown as PlansRepository,
      {} as AssetClient,
    );
    await expect(
      service.tasks(principal(false), {
        page: 1,
        pageSize: 20,
        branchId: other,
      } as ListTasksDto),
    ).rejects.toThrow();
    expect(listTasks).not.toHaveBeenCalled();
  });
  it('uses the same branch for the plan list, total and adjustment access', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const findFirst = jest.fn().mockResolvedValue({ branchId: other });
    const repo = new PlansRepository({
      maintenancePlan: { findMany, count, findFirst },
    } as unknown as PrismaService);
    const service = new PlansService(repo, {} as AssetClient);
    const page = { page: 1, pageSize: 20 };
    await service.list(principal(false), page);
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId, branchId });
    expect(count).toHaveBeenCalledWith({ where });
    await expect(
      service.adjustmentContext(principal(false), 'mb001'),
    ).rejects.toMatchObject({ status: 404 });
    await service.list(principal(true), page);
    expect(findMany.mock.calls[1][0].where.branchId).toBeUndefined();
    await service.list(principal(true), { ...page, branchId: other });
    expect(findMany.mock.calls[2][0].where.branchId).toBe(other);
    await service.list(
      {
        ...principal(false),
        userType: 'CUSTOMER',
        roles: ['CUSTOMER_ADMIN'],
        customerId: 'customer',
      },
      page,
    );
    expect(findMany.mock.calls[3][0].where).toMatchObject({
      tenantId,
      customerId: 'customer',
    });
    expect(findMany.mock.calls[3][0].where.branchId).toBeUndefined();
  });
  it('assigns the trusted staff branch when a manager creates a manual plan', async () => {
    const equipment = {
      id: 'machine',
      customerId: 'client',
      snapshotVersion: 1,
    };
    const create = jest.fn().mockResolvedValue({
      createdAt: new Date(),
      updatedAt: new Date(),
      nextDueDate: new Date(),
      status: 'ACTIVE',
    });
    const service = new PlansService({ create } as unknown as PlansRepository, {
      equipment: jest.fn().mockResolvedValue(equipment),
    });
    await service.create(principal(false), {
      name: 'Bảo trì',
      equipmentId: equipment.id,
      frequencyUnit: 'MONTH',
      frequencyValue: 3,
      nextDueDate: '2027-01-01',
    });
    expect(create.mock.calls[0][1].branchId).toBe(branchId);
  });
  it('rejects service manager plan queries for a different branch', async () => {
    const list = jest.fn();
    const service = new PlansService(
      { list } as unknown as PlansRepository,
      {} as AssetClient,
    );
    await expect(
      service.list(principal(false), {
        page: 1,
        pageSize: 20,
        branchId: other,
      }),
    ).rejects.toThrow();
    expect(list).not.toHaveBeenCalled();
  });
  it('allows Tenant Admin to query another branch within the tenant', async () => {
    const listTasks = jest.fn().mockResolvedValue({ items: [], total: 0 });
    const service = new PlansService(
      { listTasks } as unknown as PlansRepository,
      {} as AssetClient,
    );
    await expect(
      service.tasks(principal(true), {
        page: 1,
        pageSize: 20,
        branchId: other,
      } as ListTasksDto),
    ).resolves.toMatchObject({ total: 0 });
    expect(listTasks).toHaveBeenCalled();
  });
});
