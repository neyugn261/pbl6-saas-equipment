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
