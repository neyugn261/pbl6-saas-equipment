import 'reflect-metadata';
import type { Principal, DataScope } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { PlansRepository } from './plans.repository';
import { PlansService } from './plans.service';
import { JourneyService } from './journey.service';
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
  it('filters plans and counts by matching visit inside the authorized branch', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const repo = new PlansRepository({
      maintenancePlan: { findMany, count },
    } as unknown as PrismaService);
    const service = new PlansService(repo, {} as AssetClient);
    const page = { page: 1, pageSize: 20 };
    await service.list(principal(false), { ...page, taskStatus: 'FAILED' });
    const where = findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId, branchId, tasks: { some: { status: 'FAILED' } } });
    expect(count).toHaveBeenCalledWith({ where });
    await service.list(principal(false), { ...page, taskStatus: 'FAILED_CHECKS' });
    expect(findMany.mock.calls[1][0].where.tasks.some).toEqual({
      status: 'COMPLETED',
      completionSummary: { path: ['checklist'], array_contains: [{ status: 'FAILED' }] },
    });
  });
  it('applies the primary branch to tasks, detail and replacements without a query filter', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const findFirst = jest.fn().mockResolvedValue(null);
    const tx = { maintenanceTask: { findMany, count, findFirst }, $queryRaw: jest.fn() };
    const repo = new PlansRepository({
      ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx),
    } as unknown as PrismaService);
    const service = new PlansService(repo, {} as AssetClient);
    const manager = principal(false);
    await service.tasks(manager, { page: 1, pageSize: 20 });
    const where = findMany.mock.calls[0][0].where;
    expect(where.maintenancePlan).toEqual({ tenantId, branchId });
    expect(count).toHaveBeenCalledWith({ where });
    await expect(service.task(manager, 'task')).rejects.toMatchObject({ status: 404 });
    await expect(service.replacement(manager, 'task', 'request')).rejects.toMatchObject({ status: 404 });
    expect(findFirst).toHaveBeenCalledTimes(2);
    for (const [args] of findFirst.mock.calls)
      expect(args.where.maintenancePlan).toEqual({ tenantId, branchId });
    await service.tasks(principal(true), { page: 1, pageSize: 20 });
    expect(findMany.mock.calls[1][0].where.maintenancePlan).toEqual({ tenantId });
  });
  it('enforces plan scope on history, counts and task journeys while preserving customer sites', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const plan = jest.fn().mockResolvedValue(null);
    const task = jest.fn().mockResolvedValue(null);
    const service = new JourneyService({
      maintenanceHistory: { findMany, count },
      maintenancePlan: { findFirst: plan },
      maintenanceTask: { findFirst: task },
    } as unknown as PrismaService);
    const page = { page: 1, pageSize: 20 };
    const manager = principal(false);
    await service.history(manager, page);
    const where = findMany.mock.calls[0][0].where;
    expect(where.plan).toEqual({ tenantId, branchId });
    expect(count).toHaveBeenCalledWith({ where });
    await expect(service.history(manager, { ...page, branchId: other })).rejects.toMatchObject({ status: 404 });
    await expect(service.history({ ...manager, branchId: null }, page)).rejects.toMatchObject({ status: 403 });
    await expect(service.history(manager, page, 'plan')).rejects.toMatchObject({ status: 404 });
    expect(plan.mock.calls[0][0].where).toEqual({ tenantId, branchId, id: 'plan' });
    await expect(service.task(manager, 'task', page)).rejects.toMatchObject({ status: 404 });
    expect(task.mock.calls[0][0].where.maintenancePlan).toEqual({ tenantId, branchId });
    await service.history(principal(true), page);
    expect(findMany.mock.calls[1][0].where.plan).toEqual({ tenantId });
    await service.history(principal(true), { ...page, branchId: other });
    expect(findMany.mock.calls[2][0].where.plan).toEqual({ tenantId, branchId: other });
    await service.history({
      ...manager, userType: 'CUSTOMER', roles: ['CUSTOMER_SITE_MANAGER'],
      customerId: 'customer', customerSiteId: 'site', assignmentRevision: 1,
    }, { ...page, siteId: 'other' });
    expect(findMany.mock.calls[3][0].where.plan).toEqual({ tenantId, customerId: 'customer', customerSiteId: 'site' });
  });
  it('uses the same plan scope for summary counts and previews', async () => {
    const plans = jest.fn().mockResolvedValue([]);
    const tasks = jest.fn().mockResolvedValue([]);
    const service = new JourneyService({
      maintenancePlan: { groupBy: plans, fields: { endDate: {} }, findFirst: jest.fn(), count: jest.fn() },
      maintenanceTask: { groupBy: tasks, findMany: tasks, count: jest.fn() },
    } as unknown as PrismaService);
    await service.summary(principal(false));
    expect(plans.mock.calls[0][0].where).toEqual({ tenantId, branchId });
    for (const [args] of tasks.mock.calls)
      expect(args.where.maintenancePlan).toEqual({ tenantId, branchId });
  });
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
