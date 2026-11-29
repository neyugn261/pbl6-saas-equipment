import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import type { ExecutionContext } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { PrismaService } from '../src/prisma/prisma.service';
import { InventoryRepository } from '../src/inventory/inventory.repository';
import { InventoryService } from '../src/inventory/inventory.service';
import { ReferencesClient } from '../src/inventory/references.client';
import { InventoryRequestsRepository } from '../src/part-requests/requests.repository';
import { WarehouseOperationsService } from '../src/warehouse/warehouse.service';
import {
  WarehouseScopeGuard,
  type WarehousePrincipal,
} from '../src/warehouse/warehouse-scope';

describe('Warehouse assignment, receipts and inter-branch movements (PostgreSQL)', () => {
  const tenantId = randomUUID(),
    branchA = randomUUID(),
    branchB = randomUUID(),
    userA = randomUUID(),
    userB = randomUUID(),
    adminId = randomUUID(),
    techId = randomUUID(),
    workOrderId = randomUUID(),
    reportId = randomUUID(),
    technicianId = randomUUID();
  let db: PrismaService,
    repo: InventoryRepository,
    inventory: InventoryService,
    service: WarehouseOperationsService;
  let a: string, b: string, part: string;
  const principal = (
    userId: string,
    role: 'TENANT_ADMIN' | 'INVENTORY_STAFF' | 'TECHNICIAN',
    branchId: string | null,
  ): WarehousePrincipal => ({
    userId,
    sessionId: randomUUID(),
    tenantId,
    userType: 'TENANT_STAFF',
    roles: [role],
    permissions: new Set([
      'inventory:read',
      'inventory:manage',
      'inventory:issue',
    ]),
    customerId: null,
    branchId,
    accessToken: 'test-only',
    expiresAt: new Date(Date.now() + 60000),
  });
  const admin = principal(adminId, 'TENANT_ADMIN', null),
    staffA = principal(userA, 'INVENTORY_STAFF', branchA),
    staffB = principal(userB, 'INVENTORY_STAFF', branchB),
    tech = principal(techId, 'TECHNICIAN', branchA);
  const equipmentId = randomUUID(),
    customerId = randomUUID();
  const refs = {
    branch: jest.fn(async (id: string) => ({ id, status: 'ACTIVE' })),
    user: jest.fn(async (id: string) => ({
      id,
      tenantId,
      userType: 'TENANT_STAFF',
      fullName: id === userA ? 'Thủ kho A' : 'Thủ kho B',
      status: 'ACTIVE',
      roles: ['INVENTORY_STAFF'],
    })),
    branchUsers: jest.fn(async (id: string) => [
      { userId: id === branchA ? userA : userB, isPrimary: true },
    ]),
    workOrderDetail: jest.fn(async () => ({
      id: workOrderId,
      branchId: branchA,
      status: 'IN_PROGRESS',
      equipmentId,
      customerId,
      workOrderNo: 'WO-DIRECT',
      currentAssignment: { status: 'ACCEPTED', technicianUserId: techId },
    })),
    workOrder: jest.fn(async () => ({
      id: workOrderId,
      branchId: branchA,
      status: 'IN_PROGRESS',
    })),
    serviceReport: jest.fn(async () => ({
      id: reportId,
      workOrderId,
      technicianId,
    })),
    assignments: jest.fn(async () => [
      { technicianId, technicianUserId: techId, status: 'COMPLETED' },
    ]),
    reserve: jest.fn(
      async (id: string, x: { requestId: string; fingerprint: string }) => ({
        ...x,
        workOrderId: id,
        state: 'HELD',
      }),
    ),
    settle: jest.fn(
      async (
        id: string,
        x: { requestId: string; fingerprint: string; outcome: string },
      ) => ({
        ...x,
        workOrderId: id,
        state: x.outcome === 'COMMITTED' ? 'COMMITTED' : 'RELEASED',
      }),
    ),
  };
  const context = (p: Principal) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({
          user: p,
          method: 'GET',
          path: '/stocks',
          params: {},
          query: {},
        }),
      }),
    }) as unknown as ExecutionContext;
  beforeAll(async () => {
    db = new PrismaService(new ConfigService(process.env));
    await db.$connect();
    repo = new InventoryRepository(db);
    inventory = new InventoryService(repo, refs as unknown as ReferencesClient);
    service = new WarehouseOperationsService(
      db,
      repo,
      inventory,
      refs as unknown as ReferencesClient,
      new InventoryRequestsRepository(db),
    );
    a = (
      await repo.createWarehouse(
        tenantId,
        { branchId: branchA, code: 'A', name: 'Đà Nẵng A' },
        adminId,
      )
    ).id;
    b = (
      await repo.createWarehouse(
        tenantId,
        { branchId: branchB, code: 'B', name: 'Sài Gòn B' },
        adminId,
      )
    ).id;
    part = (
      await repo.createPart(tenantId, { name: 'Bộ nguồn', unit: 'cái' }, userA)
    ).id;
  });
  afterAll(async () => {
    await db?.$disconnect();
  });
  it('requires current warehouse assignment and rejects staff creating a warehouse', async () => {
    const guard = new WarehouseScopeGuard(db);
    await expect(guard.canActivate(context(staffA))).rejects.toMatchObject({
      response: { code: 'WAREHOUSE_ASSIGNMENT_REQUIRED' },
    });
    await expect(
      inventory.createWarehouse(staffA, {
        branchId: branchA,
        code: 'WRONG',
        name: 'Wrong',
      }),
    ).rejects.toThrow();
    await service.assign(admin, userA, { warehouseId: a, reason: 'Nhận việc' });
    await service.assign(admin, userB, { warehouseId: b, reason: 'Nhận việc' });
    await guard.canActivate(context(staffA));
    await guard.canActivate(context(staffB));
    expect(staffA.inventoryWarehouseId).toBe(a);
    expect(staffB.inventoryWarehouseId).toBe(b);
    await expect(service.desk(staffA, b)).rejects.toThrow();
    expect(await service.desk(staffA, a)).toMatchObject({
      warehouseId: a,
      openRequests: 0,
      openReturns: 0,
    });
    refs.branchUsers.mockResolvedValueOnce([
      { userId: userA, isPrimary: true },
    ]);
    await service.assign(admin, userA, { warehouseId: b, reason: 'Điều động' });
    await expect(guard.canActivate(context(staffA))).rejects.toThrow();
    await service.assign(admin, userA, {
      warehouseId: a,
      reason: 'Trở lại kho A',
    });
    await guard.canActivate(context(staffA));
  });
  it('keeps actual receipt date separate, preserves leading zeros, retries once and rolls back invalid lines', async () => {
    const started = Date.now();
    const key = randomUUID();
    const body = {
      receivedOn: '2026-11-28',
      documentReference: 'NK-001',
      lines: [
        {
          sku: '000123',
          name: 'Cảm biến',
          unit: 'cái',
          quantity: '10',
          shelf: 'A1',
          level: '2',
        },
      ],
    };
    await inventory.receiveBatch(staffB, key, b, body);
    await inventory.receiveBatch(staffB, key, b, body);
    const row = await db.stockTransaction.findFirstOrThrow({
      where: { tenantId, documentReference: 'NK-001' },
    });
    expect(row.receivedOn?.toISOString().slice(0, 10)).toBe('2026-11-28');
    expect(row.createdAt.getTime()).toBeGreaterThanOrEqual(started);
    const sensor = await db.part.findFirstOrThrow({
      where: { tenantId, sku: '000123' },
    });
    part = sensor.id;
    expect(
      (
        await db.stock.findUniqueOrThrow({
          where: { warehouseId_partId: { warehouseId: b, partId: part } },
        })
      ).quantity.toFixed(2),
    ).toBe('10.00');
    await expect(
      inventory.receiveBatch(staffB, randomUUID(), b, {
        ...body,
        lines: [
          { sku: '000123', quantity: '1', shelf: 'A1', level: '2' },
          { sku: 'INVALID', quantity: '1' },
        ],
      }),
    ).rejects.toThrow();
    expect(
      await db.stockTransaction.count({
        where: { tenantId, partId: part, type: 'RECEIVE' },
      }),
    ).toBe(1);
    await expect(inventory.warehouse(staffA, b)).rejects.toThrow();
    const stocks = (await inventory.stocks(staffA, {
      page: 1,
      pageSize: 20,
    })) as { items: unknown[] };
    expect(stocks.items).toHaveLength(0);
  });
  let transferId: string;
  it('reserves only on approval, prevents other issues and preserves source/transit/destination balances', async () => {
    const row = (await service.create(staffA, randomUUID(), {
      sourceWarehouseId: b,
      destinationWarehouseId: a,
      partId: part,
      quantity: '10',
      deliveryMode: 'WAREHOUSE',
      reason: 'Khách cần gấp',
      urgent: true,
    })) as { id: string };
    transferId = row.id;
    await service.action(staffB, randomUUID(), row.id, 'approve', {
      expectedVersion: 1,
      quantity: '10',
    });
    await expect(
      inventory.adjust(staffB, randomUUID(), {
        warehouseId: b,
        partId: part,
        quantity: '1',
        direction: 'ADJUST_OUT',
        reasonCode: 'LOSS',
        note: 'Phải chặn hàng đã giữ',
      }),
    ).rejects.toThrow();
    await service.action(staffB, randomUUID(), row.id, 'ship', {
      expectedVersion: 2,
    });
    const key = randomUUID();
    await service.action(staffA, key, row.id, 'receive', {
      expectedVersion: 3,
      quantity: '8',
      shelf: 'C1',
      level: '1',
    });
    await service.action(staffA, key, row.id, 'receive', {
      expectedVersion: 3,
      quantity: '8',
      shelf: 'C1',
      level: '1',
    });
    const partial = await db.warehouseTransfer.findUniqueOrThrow({
      where: { id: row.id },
    });
    expect(
      partial.quantityShipped.minus(partial.quantityReceived).toFixed(2),
    ).toBe('2.00');
    await service.action(staffA, randomUUID(), row.id, 'receive', {
      expectedVersion: 4,
      quantity: '2',
      shelf: 'C1',
      level: '1',
    });
    const stocks = await db.stock.findMany({
      where: { tenantId, partId: part },
      orderBy: { warehouseId: 'asc' },
    });
    expect(stocks.find((s) => s.warehouseId === b)?.quantity.toFixed(2)).toBe(
      '0.00',
    );
    expect(stocks.find((s) => s.warehouseId === a)?.quantity.toFixed(2)).toBe(
      '10.00',
    );
    await expect(
      service.action(staffA, randomUUID(), row.id, 'ship', {
        expectedVersion: 5,
      }),
    ).rejects.toThrow();
  });
  it('detects concurrent count changes and changes location with an audit trail', async () => {
    await expect(
      service.count(staffA, randomUUID(), a, part, {
        expectedQuantity: '8',
        countedQuantity: '8',
        reason: 'Đếm trước khi nhận thêm',
      }),
    ).rejects.toMatchObject({
      response: { code: 'STOCK_CHANGED_DURING_COUNT' },
    });
    await service.location(staffA, a, part, {
      shelf: 'D1',
      level: '3',
      reason: 'Sắp xếp lại kệ',
    });
    expect(
      await db.inventoryAudit.count({
        where: { tenantId, action: 'LOCATION_MOVED' },
      }),
    ).toBe(1);
  });
  it('tracks serials, prevents duplicate/expired issue and preserves trace on return', async () => {
    const tracked = await repo.createPart(
      tenantId,
      {
        name: 'Bo mạch',
        unit: 'cái',
        trackingMode: 'SERIAL',
        trackExpiry: true,
      },
      userA,
    );
    await inventory.receiveBatch(staffB, randomUUID(), b, {
      receivedOn: '2026-11-28',
      documentReference: 'NK-TRACE',
      lines: [
        {
          sku: tracked.sku,
          quantity: '1',
          serialNumber: '0000001',
          expiresOn: '2027-12-31',
          shelf: 'A1',
          level: '2',
        },
      ],
    });
    await expect(
      inventory.receiveBatch(staffB, randomUUID(), b, {
        receivedOn: '2026-11-28',
        documentReference: 'DUP',
        lines: [
          {
            sku: tracked.sku,
            quantity: '1',
            serialNumber: '0000001',
            expiresOn: '2027-12-31',
          },
        ],
      }),
    ).rejects.toMatchObject({ response: { code: 'DUPLICATE_SERIAL' } });
    await inventory.receiveBatch(staffB, randomUUID(), b, {
      receivedOn: '2026-11-28',
      documentReference: 'NK-EXPIRED',
      lines: [
        {
          sku: tracked.sku,
          quantity: '1',
          serialNumber: '0000002',
          expiresOn: '2020-01-01',
        },
      ],
    });
    await expect(
      inventory.adjust(staffB, randomUUID(), {
        warehouseId: b,
        partId: tracked.id,
        quantity: '1',
        direction: 'ADJUST_OUT',
        reasonCode: 'OTHER',
        note: 'Không cấp hàng hết hạn',
        serialNumber: '0000002',
        expiresOn: '2020-01-01',
      }),
    ).rejects.toThrow();
  });
  it('requires both warehouses to reconcile a received transfer', async () => {
    const x = await db.warehouseTransfer.findUniqueOrThrow({
      where: { id: transferId },
    });
    await service.action(staffA, randomUUID(), x.id, 'confirm-destination', {
      expectedVersion: x.version,
    });
    await service.action(staffB, randomUUID(), x.id, 'confirm-source', {
      expectedVersion: x.version + 1,
    });
    expect(
      (await db.warehouseTransfer.findUniqueOrThrow({ where: { id: x.id } }))
        .status,
    ).toBe('CLOSED');
  });
  it('direct delivery uses source stock, assigned KTV, original demand and report, then both warehouse confirmations', async () => {
    const request = await db.partRequest.create({
      data: {
        tenantId,
        branchId: branchA,
        warehouseId: a,
        workOrderId,
        workOrderNo: 'WO-DIRECT',
        equipmentId: randomUUID(),
        customerId: randomUUID(),
        requestedBy: techId,
        requestNo: 'PR-DIRECT',
        reason: 'Sửa gấp',
        lines: {
          create: {
            partId: part,
            quantityRequested: '2',
            partSnapshot: { sku: '000123', name: 'Cảm biến', unit: 'cái' },
          },
        },
      },
    });
    await inventory.receiveBatch(staffB, randomUUID(), b, {
      receivedOn: '2026-11-28',
      documentReference: 'NK-DIRECT',
      lines: [{ sku: '000123', quantity: '2', shelf: 'A1', level: '2' }],
    });
    const created = (await service.create(staffA, randomUUID(), {
      sourceWarehouseId: b,
      destinationWarehouseId: a,
      partId: part,
      partRequestId: request.id,
      quantity: '2',
      deliveryMode: 'TECHNICIAN',
      reason: 'Nhận trực tiếp',
    })) as { id: string };
    await service.action(staffB, randomUUID(), created.id, 'approve', {
      expectedVersion: 1,
      quantity: '2',
    });
    await service.action(staffB, randomUUID(), created.id, 'ship', {
      expectedVersion: 2,
    });
    await expect(
      service.action(tech, randomUUID(), created.id, 'report', {
        expectedVersion: 3,
        quantity: '1',
        note: 'Chưa nhận hàng',
        serviceReportId: reportId,
      }),
    ).rejects.toMatchObject({ response: { code: 'TRANSFER_CHANGED' } });
    await service.action(tech, randomUUID(), created.id, 'receive', {
      expectedVersion: 3,
      quantity: '2',
    });
    await expect(
      service.action(tech, randomUUID(), created.id, 'report', {
        expectedVersion: 4,
        quantity: '0',
        note: 'Chưa có báo cáo hoàn tất',
        serviceReportId: reportId,
      }),
    ).rejects.toMatchObject({
      response: { code: 'COMPLETED_REPORT_REQUIRED' },
    });
    refs.workOrderDetail.mockResolvedValue({
      id: workOrderId,
      branchId: branchA,
      status: 'COMPLETED',
      equipmentId,
      customerId,
      workOrderNo: 'WO-DIRECT',
      currentAssignment: { status: 'ACCEPTED', technicianUserId: techId },
    });
    const directUsage = await db.workOrderPart.findFirstOrThrow({
      where: { tenantId, workOrderId },
    });
    await expect(
      inventory.confirmUse(tech, randomUUID(), directUsage.id, {
        quantity: '1',
        serviceReportId: reportId,
        customerReason: 'Thử đường thông thường',
        removedPartDisposition: 'NOT_APPLICABLE',
      }),
    ).rejects.toMatchObject({
      response: { code: 'SUPPORT_RECONCILIATION_REQUIRED' },
    });
    await service.action(tech, randomUUID(), created.id, 'report', {
      expectedVersion: 4,
      quantity: '1',
      note: 'Đã dùng 1, còn 1 trả kho',
      serviceReportId: reportId,
    });
    await expect(
      service.action(staffB, randomUUID(), created.id, 'confirm-source', {
        expectedVersion: 5,
      }),
    ).rejects.toMatchObject({ response: { code: 'RECONCILIATION_PENDING' } });
    await service.action(staffB, randomUUID(), created.id, 'return', {
      expectedVersion: 5,
      quantity: '1',
      note: 'Nhận hàng tốt',
    });
    await service.action(
      staffA,
      randomUUID(),
      created.id,
      'confirm-destination',
      { expectedVersion: 6 },
    );
    await service.action(staffB, randomUUID(), created.id, 'confirm-source', {
      expectedVersion: 7,
    });
    expect(
      (
        await db.warehouseTransfer.findUniqueOrThrow({
          where: { id: created.id },
        })
      ).status,
    ).toBe('CLOSED');
    expect(
      (
        await db.stock.findUniqueOrThrow({
          where: { warehouseId_partId: { warehouseId: a, partId: part } },
        })
      ).quantity.toFixed(2),
    ).toBe('10.00');
    const usage = await db.workOrderPart.findFirstOrThrow({
      where: { tenantId, workOrderId },
    });
    expect(usage.quantityConfirmedUsed.toFixed(2)).toBe('1.00');
    expect(usage.quantityReturned.toFixed(2)).toBe('1.00');
  });
});
