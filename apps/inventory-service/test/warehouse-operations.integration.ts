import { RestockService } from '../src/inventory/restock';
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
    model: jest.fn(async (id: string) => ({ id, status: 'ACTIVE', modelCode: 'M-' + id })),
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
    const keeperB = await db.warehouseAssignment.findFirstOrThrow({where:{tenantId,warehouseId:b}});
    await expect(service.assign(admin, userA, { warehouseId: b, reason: 'Điều động', expectedAssignmentId: keeperB.id })).rejects.toThrow();
    const keeperA = await db.warehouseAssignment.findFirstOrThrow({where:{tenantId,warehouseId:a}});
    const candidates = [randomUUID(), randomUUID()];
    const primary = candidates.map(userId => ({userId, isPrimary:true}));
    refs.branchUsers.mockResolvedValueOnce(primary).mockResolvedValueOnce(primary);
    const result = await Promise.allSettled(candidates.map(userId => service.assign(admin, userId, {
      warehouseId: a, expectedAssignmentId: keeperA.id, reason: 'Bàn giao',
    })));
    expect(result.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const replacement = await db.warehouseAssignment.findFirstOrThrow({where:{tenantId,warehouseId:a}});
    expect(candidates).toContain(replacement.userId);
    await guard.canActivate(context(principal(replacement.userId, 'INVENTORY_STAFF', branchA)));
    await expect(guard.canActivate(context(staffA))).rejects.toThrow();
    await expect(service.assign(admin, userA, {warehouseId:a, reason:'Thiếu xác nhận'})).rejects.toThrow();
    await service.assign(admin, userA, {
      warehouseId: a,
      expectedAssignmentId: replacement.id,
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
          level: '2', bin: '001',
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
          { sku: '000123', quantity: '1', shelf: 'A1', level: '2', bin:'001' },
          { sku: 'INVALID', quantity: '1', shelf:'A1',level:'2',bin:'002' },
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
    await inventory.receiveBatch(staffA, randomUUID(), a, {
      receivedOn: '2026-11-28', documentReference: 'POSITION-TEST',
      lines: [{ sku: 'MODEL-A', name: 'Van A', unit: 'cái', quantity: '1', shelf: 'C1', level: '1', bin: 'O01' }],
    });
    const occupied = { shelf: ' c1 ', level: '1', bin: 'o01' };
    const expected = expect.stringContaining('Van A (MODEL-A)');
    await expect(service.checkPosition(staffA, a, occupied)).resolves.toMatchObject({ message: expected });
    await expect(service.checkPosition(staffB, a, occupied)).rejects.toThrow();
    await expect(service.checkPosition(staffA, a, { ...occupied, bin: 'O02' })).resolves.toEqual({ message: null });
    await expect(service.action(staffA, randomUUID(), row.id, 'receive', {
      expectedVersion: 3, quantity: '10', ...occupied,
    })).rejects.toMatchObject({ response: { code: 'POSITION_OCCUPIED', message: expected } });
    const receipt = { expectedVersion: 3, quantity: '10', shelf: 'C1', level: '1' };
    await expect(service.action(staffA, randomUUID(), row.id, 'receive', { ...receipt, quantity: '11' }))
      .rejects.toMatchObject({ response: { code: 'EXCESS_RECEIPT' } });
    await service.action(staffA, key, row.id, 'receive', receipt);
    await service.action(staffA, key, row.id, 'receive', receipt);
    await expect(service.action(staffA, randomUUID(), row.id, 'receive', { ...receipt, expectedVersion: 4 }))
      .rejects.toMatchObject({ response: { code: 'TRANSFER_STATE' } });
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
  it('stores urgency and model per part and rejects duplicate parts', async () => {
    const models = [randomUUID(), randomUUID()];
    const item = await repo.createPart(tenantId, { sku: 'SUPPORT-MODEL', name: 'Van', unit: 'cái' }, userA);
    await db.part.update({ where: { id: item.id }, data: { compatibleModels: models } });
    const second = await repo.createPart(tenantId, { sku: 'SUPPORT-SECOND', name: 'Van B', unit: 'cái' }, userA);
    await db.part.update({ where: { id: second.id }, data: { compatibleModels: models } });
    const input = {
      sourceWarehouseId: a, destinationWarehouseId: b, deliveryMode: 'WAREHOUSE', reason: 'Xin van',
      lines: models.map((equipmentModelId, index) => ({
        partId: index ? second.id : item.id, quantity: '1', equipmentModelId, urgent: index === 0,
      })),
    };
    const key = randomUUID();
    const saved = await service.createDocument(staffB, key, input);
    expect(saved).toMatchObject({ lines: models.map((id, index) => ({
      equipmentModelId: id, equipmentModelCode: 'M-' + id, urgent: index === 0,
    })) });
    expect(await service.createDocument(staffB, key, input)).toEqual(saved);
    await expect(service.createDocument(staffB, randomUUID(), {
      ...input, lines: [input.lines[0], { ...input.lines[1], equipmentModelId: randomUUID() }],
    })).rejects.toMatchObject({ response: { code: 'INCOMPATIBLE_MODEL' } });
    await expect(service.createDocument(staffB, randomUUID(), {
      ...input, lines: [{ partId: item.id, quantity: '1' }],
    })).resolves.toMatchObject({ lines: [{ equipmentModelId: null, urgent: false }] });
    await expect(service.createDocument(staffB, randomUUID(), {
      ...input, lines: [input.lines[0], { ...input.lines[1], partId: item.id }],
    })).rejects.toMatchObject({ response: { code: 'DUPLICATE_SUPPORT_LINE' } });
    expect(await db.warehouseTransfer.count({ where: { tenantId, partId: item.id } })).toBe(2);
  });
  it('opens the same inbound support documents counted on the receiving warehouse desk', async () => {
    await inventory.receiveBatch(staffA, randomUUID(), a, {
      receivedOn: '2026-11-28',
      note: 'Tồn kho để kiểm tra phiếu hỗ trợ',
      lines: [{ sku: 'DESK-TRANSFER', name: 'Van khóa', unit: 'cái', quantity: '2' }],
    });
    const valve = await db.part.findFirstOrThrow({ where: { tenantId, sku: 'DESK-TRANSFER' } });
    const before = await service.desk(staffB, b);
    const document = (await service.createDocument(staffB, randomUUID(), {
      sourceWarehouseId: a,
      destinationWarehouseId: b,
      deliveryMode: 'WAREHOUSE',
      reason: 'Kho B cần van khóa',
      lines: [{ partId: valve.id, quantity: '2' }],
    })) as { id: string; lines: { id: string }[] };
    const view = { warehouseId: b, page: 1, pageSize: 20 };
    async function expectQueues(sender: string, receiver: string) {
      for (const queue of ['approval', 'dispatch', 'incoming', 'waiting'] as const) {
        const query = { ...view, queue, documentId: document.id };
        expect(await service.documents(staffA, { ...query, warehouseId: a }))
          .toMatchObject({ total: Number(sender === queue) });
        expect(await service.documents(staffB, query))
          .toMatchObject({ total: Number(receiver === queue) });
      }
    }
    await expectQueues('approval', 'waiting');
    expect(await service.documents(staffB, { ...view, queue: 'incoming' })).toMatchObject({ total: 0 });
    expect(await service.documents(staffB, { ...view, queue: 'open' })).toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ id: document.id })]),
      total: before.supportToFollow + 1,
    });
    await service.action(staffA, randomUUID(), document.lines[0].id, 'approve', { expectedVersion: 1, quantity: '2' });
    await expectQueues('dispatch', 'waiting');
    await service.action(staffA, randomUUID(), document.lines[0].id, 'ship', { expectedVersion: 2 });
    await expectQueues('waiting', 'incoming');
    expect(await service.desk(staffB, b)).toMatchObject({
      incomingTransfers: 1, supportToFollow: before.supportToFollow + 1,
    });
    expect(await service.documents(staffB, { ...view, queue: 'incoming' })).toMatchObject({
      items: [expect.objectContaining({ id: document.id })],
      total: 1,
    });
      expect(await service.documents(staffB, { ...view, documentId: document.id })).toMatchObject({
        items: [expect.objectContaining({ id: document.id })],
        total: 1,
      });
      expect(await service.documents(staffB, { ...view, documentId: randomUUID() })).toMatchObject({ total: 0 });
    expect(await service.documents(staffA, { ...view, warehouseId: a, queue: 'incoming' })).toMatchObject({ total: 0 });
    await expect(service.documents(staffA, { ...view, queue: 'incoming' })).rejects.toThrow();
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
          level: '2', bin:'002',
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
          shelf:'A1',level:'2',bin:'002',},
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
          expiresOn: '2020-01-01', shelf:'A1',level:'2',bin:'002',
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
  it('closes a fully received warehouse transfer without extra confirmation', async () => {
    const row = await db.warehouseTransfer.findUniqueOrThrow({ where: { id: transferId } });
    expect(row.status).toBe('CLOSED');
    expect(row.destinationConfirmedBy).toBe(staffA.userId);
    expect(row.sourceConfirmedBy).toBe(staffB.userId);
  });
  it.each(['0', '3'])('rejects a short receipt of %s even with a reason, then allows a full receipt', async received => {
    const sku = 'SHORT-' + received;
    await inventory.receiveBatch(staffA, randomUUID(), a, {
      receivedOn: '2026-11-28', documentReference: sku,
      lines: [{ sku, name: 'Van', unit: 'cái', quantity: '5', shelf: 'A', level: '1', bin:sku }],
    });
    const valve = await db.part.findFirstOrThrow({ where: { tenantId, sku } });
    const doc = await service.createDocument(staffB, randomUUID(), {
      sourceWarehouseId: a, destinationWarehouseId: b, deliveryMode: 'WAREHOUSE', reason: 'Xin hỗ trợ',
      lines: [{ partId: valve.id, quantity: '5' }],
    }) as { id: string; lines: { id: string }[] };
    const view = { warehouseId: b, documentId: doc.id, page: 1, pageSize: 20 };
    expect(await service.documents(staffB, { ...view, direction: 'inbound' })).toMatchObject({ total: 1 });
    expect(await service.documents(staffB, { ...view, direction: 'outbound' })).toMatchObject({ total: 0 });
    const id = doc.lines[0].id;
    await service.action(staffA, randomUUID(), id, 'approve', { expectedVersion: 1, quantity: '5' });
    await service.action(staffA, randomUUID(), id, 'ship', { expectedVersion: 2 });
    const resolve = { quantity: String(5 - Number(received)), note: 'Biên bản giao thiếu', expectedVersion: 3 };
    await expect(service.action(staffA, randomUUID(), id, 'resolve', resolve))
      .rejects.toMatchObject({ response: { code: 'TRANSFER_STATE' } });
    const receipt = { expectedVersion: 3, quantity: received, shelf: 'B1', level: '1', bin: sku };
    await expect(service.action(staffB, randomUUID(), id, 'receive', { ...receipt, note: 'Thiếu khi kiểm hàng' }))
      .rejects.toMatchObject({ response: { code: received === '0' ? 'QUANTITY_MUST_BE_POSITIVE' : 'FULL_RECEIPT_REQUIRED' } });
    expect(await db.warehouseTransfer.findUniqueOrThrow({ where: { id } }))
      .toMatchObject({ status: 'IN_TRANSIT', version: 3 });
    const where = { warehouseId: b, partId: valve.id };
    expect((await db.stock.findFirst({ where }))?.quantity.toNumber() ?? 0).toBe(0);
    await expect(service.action(staffB, randomUUID(), id, 'receive', { ...receipt, quantity: '5' }))
      .resolves.toMatchObject({ status: 'CLOSED' });
    expect((await db.stock.findFirstOrThrow({ where })).quantity.toNumber()).toBe(5);
  });
  it('filters by the full document lifecycle even when searching for one rejected line', async () => {
    const items = ['DOC-A', 'DOC-B'].map(sku => ({ sku, name: sku, unit: 'cái', quantity: '2' }));
    await inventory.receiveBatch(staffA, randomUUID(), a, {
      receivedOn: '2026-11-28', documentReference: 'DOC-STATE', lines: items,
    });
    const parts = await db.part.findMany({ where: { tenantId, sku: { in: items.map(item => item.sku) } } });
    const input = { sourceWarehouseId: a, destinationWarehouseId: b, deliveryMode: 'WAREHOUSE',
      reason: 'Kiểm tra trạng thái', lines: parts.map(p => ({ partId: p.id, quantity: '1' })) };
    const doc = await service.createDocument(staffB, randomUUID(), input) as { id: string; lines: {id: string; partId: string}[] };
    const [first, second] = doc.lines;
    const view = { warehouseId: b, documentId: doc.id, partId: first.partId, page: 1, pageSize: 1 };
    async function check(expected: string) {
      for (const documentStatus of ['PENDING','PROCESSING','COMPLETED','STOPPED'] as const) {
        const result = await service.documents(staffB, { ...view, documentStatus });
        expect(result).toMatchObject(documentStatus === expected
          ? { total: 1, items: [{ documentStatus, lines: expect.any(Array) }] }
          : { total: 0, items: [] });
      }
    }
    await check('PENDING');
    await service.action(staffA, randomUUID(), first.id, 'reject', { expectedVersion: 1, note: 'Không cấp' });
    await check('PROCESSING');
    await service.action(staffA, randomUUID(), second.id, 'approve', { expectedVersion: 1, quantity: '1' });
    await service.action(staffA, randomUUID(), second.id, 'ship', { expectedVersion: 2 });
    await check('PROCESSING');
    await service.action(staffB, randomUUID(), second.id, 'receive', { expectedVersion: 3, quantity: '1', shelf: 'DOC', level: '1' });
    await check('COMPLETED');
    const notices = await db.outboxEvent.findMany({
      where: { aggregateId: doc.id, eventType: 'WarehouseSupportChanged' },
      orderBy: { occurredAt: 'asc' },
    });
    expect(notices.map(event => event.payload)).toMatchObject(
      ['request', 'reject', 'approve', 'ship', 'receive'].map(action => ({
        data: { action, recipientId: ['request', 'receive'].includes(action) ? userA : userB },
      })),
    );
    const stopped = await service.createDocument(staffB, randomUUID(), input) as { id: string; lines: {id: string}[] };
    await service.action(staffB, randomUUID(), stopped.lines[0].id, 'cancel', {expectedVersion: 1, note: 'Hủy'});
    await service.action(staffA, randomUUID(), stopped.lines[1].id, 'reject', {expectedVersion: 1, note: 'Từ chối'});
    view.documentId = stopped.id;
    await check('STOPPED');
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
      lines: [{ sku: '000123', quantity: '2', shelf: 'A1', level: '2', bin:'001' }],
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
  it('restocks only approved items, matches linked receipts once and closes with a reason',async()=>{
 const service=new RestockService(db,refs as unknown as ReferencesClient);
 const actor={...staffA,inventoryWarehouseId:a};
 const d=await service.draft(actor,a,{reason:'Bổ sung',lines:[{part:{name:'Relay '+randomUUID(),unit:'cái',groupName:'Relay'},quantity:'4'}]});
 await expect(service.list(actor,b)).rejects.toThrow();
 await expect(service.list({...admin,tenantId:randomUUID()},a)).rejects.toThrow();
 await service.action(actor,a,d.id,{action:'submit',version:1});
 const line=await db.restockLine.findFirstOrThrow({where:{requestId:d.id}});
 const approval={action:'approve',version:2,decisions:[{id:line.id,quantity:'4'}]};
 await expect(service.action(actor,a,d.id,approval)).rejects.toThrow();
 await service.action(admin,a,d.id,approval);
 await expect(service.action(admin,a,d.id,approval)).rejects.toThrow();
 const item=await db.restockLine.findUniqueOrThrow({where:{id:line.id},include:{part:true}});
 const sku=item.part!.sku;
 expect(sku).toMatch(/^PT-/);
 const close={action:'complete',version:3};
 await expect(service.action(actor,a,d.id,close)).rejects.toThrow();
 const input={receivedOn:'2025-01-01',documentReference:d.code,restockId:d.id,lines:[{sku,quantity:'1',shelf:'R',level:'1',bin:'001'},{sku,quantity:'2',shelf:'R',level:'2',bin:'001'}]};
 await expect(inventory.receiveBatch(actor,randomUUID(),a,{...input,lines:[{...input.lines[0],sku:'UNKNOWN'}]})).rejects.toThrow();
 const key=randomUUID();
 await inventory.receiveBatch(actor,key,a,input);
 await inventory.receiveBatch(actor,key,a,input);
 await expect(inventory.previewReceipt(actor,a,input)).rejects.toMatchObject({response:{code:'RESTOCK_ALREADY_RECEIVED'}});
 await expect(inventory.receiveBatch(actor,randomUUID(),a,input)).rejects.toMatchObject({response:{code:'RESTOCK_ALREADY_RECEIVED'}});
 const result=(await service.list(actor,a)).find(r=>r.id===d.id)!;
 expect(result.lines[0].received).toBe('3');
 const open=(await service.open(actor,a)).find(r=>r.id===d.id)!;
 expect(open.hasReceipt).toBe(true);
 expect(open.lines[0]).toMatchObject({partId:item.partId,difference:'-1'});
 const options=await service.options(actor,a);
 expect(options.groups).toContain('Relay');
 expect(options.positions.filter(x=>x.sku===sku)).toHaveLength(2);
 expect(result.receipts).toHaveLength(1);
 await expect(service.action(actor,a,d.id,{...close,note:'stale'})).rejects.toThrow();
 close.version=result.version;
 await expect(service.action(actor,a,d.id,close)).rejects.toThrow();
 await service.action(actor,a,d.id,{...close,note:'Thiếu một'});
 await expect(inventory.receiveBatch(actor,randomUUID(),a,input)).rejects.toThrow();
 expect((await db.stock.findFirstOrThrow({where:{tenantId,warehouseId:a,partId:item.partId!}})).quantity.toString()).toBe('3');
 });
  it('allows one concurrent receipt after revision and closes an exact delivery without a reason',async()=>{
 const service=new RestockService(db,refs as unknown as ReferencesClient);
 const actor={...staffA,inventoryWarehouseId:a};
 const item=await repo.createPart(tenantId,{name:'Motor '+randomUUID(),unit:'cái'},userA);
 const input={reason:'Thiếu',lines:[{partId:item.id,quantity:'10'}]};
 const d=await service.draft(actor,a,input);
 await service.action(actor,a,d.id,{action:'submit',version:1});
 expect((await service.pending(admin)).some(x=>x.code===d.code)).toBe(true);
 await service.action(admin,a,d.id,{action:'return',version:2,note:'Sửa'});
 await service.draft(actor,a,{...input,id:d.id,version:3});
 await service.action(actor,a,d.id,{action:'submit',version:4});
 const line=await db.restockLine.findFirstOrThrow({where:{requestId:d.id}});
 const decision={action:'approve',version:5,decisions:[{id:line.id,quantity:'3',note:'Đủ cho tháng này'}]};
 await service.action(admin,a,d.id,decision);
 const receive=(quantity:string,linked=true)=>inventory.receiveBatch(actor,randomUUID(),a,{receivedOn:'2025-01-01',documentReference:d.code,...(linked?{restockId:d.id}:{}),lines:[{sku:item.sku,quantity,shelf:'X',level:'3',bin:'001'}]});
 await receive('9',false);
 const submissions=await Promise.allSettled([receive('3'), receive('3')]);
 expect(submissions.filter(s=>s.status==='fulfilled')).toHaveLength(1);
 expect(submissions.find(s=>s.status==='rejected')).toMatchObject({reason:{response:{code:'RESTOCK_ALREADY_RECEIVED'}}});
 const r=(await service.list(actor,a)).find(x=>x.id===d.id)!;
 expect(r.status).toBe('WAITING');
 expect(r.receipts).toHaveLength(1);
 expect(r.lines[0].received).toBe('3');
 expect(r.discrepancy).toBe(false);
 await service.action(actor,a,d.id,{action:'complete',version:r.version});
 expect((await db.stock.findFirstOrThrow({where:{tenantId,warehouseId:a,partId:item.id}})).quantity.toString()).toBe('12');
 });
});
