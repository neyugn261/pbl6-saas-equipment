import { Prisma } from '../generated/prisma/client.js';
import { ForbiddenException } from '@nestjs/common';
import { WarehouseOperationsService } from './warehouse.service';
import type { WarehousePrincipal } from './warehouse-scope';

const findMany = jest.fn().mockResolvedValue([]);
const service = new WarehouseOperationsService(
  { warehouse: { findMany } } as never, {} as never, {} as never, {} as never, {} as never,
);
const staff: WarehousePrincipal = {
  userId: 'staff', sessionId: 'session', permissions: new Set(['inventory:read']),
  customerId: null, accessToken: 'test-only', expiresAt: new Date(Date.now() + 60000),
  roles: ['INVENTORY_STAFF'], userType: 'TENANT_STAFF', tenantId: 'mp',
  inventoryWarehouseId: 'hcm', branchId: 'branch-hcm',
};

beforeEach(() => jest.clearAllMocks());

it('lists other active tenant warehouses across branches without requiring stock', async () => {
  await service.supportWarehouses(staff);
  expect(findMany).toHaveBeenCalledWith({
    where: { tenantId: 'mp', status: 'ACTIVE', id: { not: 'hcm' } },
    select: { id: true, name: true, code: true },
    orderBy: [{ name: 'asc' }, { code: 'asc' }],
  });
});

it('does not open the warehouse directory for missing assignments or other roles', () => {
  const unassigned: WarehousePrincipal = { ...staff, inventoryWarehouseId: undefined };
  expect(() => service.supportWarehouses(unassigned)).toThrow(ForbiddenException);
  expect(() => service.supportWarehouses({ ...staff, roles: ['TECHNICIAN'] })).toThrow(ForbiddenException);
  expect(findMany).not.toHaveBeenCalled();
});

describe('stock shown during support approval', () => {
  const row = {
    tenantId: 'mp', sourceWarehouseId: 'hcm', destinationWarehouseId: 'dn',
    partId: 'part', status: 'REQUESTED', equipmentModelId: 'model', lotNumber: 'L1',
  };
  const stock = {
    quantity: new Prisma.Decimal(10), quantityHeld: new Prisma.Decimal(3),
    part: { compatibleModels: ['model'], trackingMode: 'NONE', allowFractional: false },
  };
  const db = {
    warehouseTransfer: { findFirst: jest.fn().mockResolvedValue(row) },
    inventoryAudit: { findMany: jest.fn().mockResolvedValue([]) },
    stock: { findFirst: jest.fn().mockResolvedValue(stock) },
    stockBatch: { findFirst: jest.fn() },
  };
  const operations = new WarehouseOperationsService(
    db as never, {} as never, {} as never, {} as never, {} as never,
  );

  it('does not fetch or disclose source stock to the requesting warehouse', async () => {
    const requester = { ...staff, inventoryWarehouseId: 'dn' };
    expect(await operations.detail(requester, 'id')).not.toHaveProperty('availableQuantity');
    expect(db.stock.findFirst).not.toHaveBeenCalled();
  });

  it('subtracts held stock and returns zero when stock or compatibility is missing', async () => {
    expect(await operations.detail(staff, 'id')).toMatchObject({ availableQuantity: 7 });
    db.stock.findFirst.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...stock, part: { ...stock.part, compatibleModels: [] } });
    for (let i = 0; i < 2; i++)
      expect(await operations.detail(staff, 'id')).toMatchObject({ availableQuantity: 0 });
  });

  it('caps approval availability at the free quantity of the requested lot', async () => {
    db.stock.findFirst.mockResolvedValueOnce({ ...stock, part: { ...stock.part, trackingMode: 'LOT' } });
    db.stockBatch.findFirst.mockResolvedValueOnce({ quantity: new Prisma.Decimal(5), quantityHeld: new Prisma.Decimal(3) });
    expect(await operations.detail(staff, 'id')).toMatchObject({ availableQuantity: 2 });
  });
});

it.each(['lotNumber', 'serialNumber', 'equipmentModelId'])('rejects repeated part IDs even with different %s', async (field) => {
  const operations = new WarehouseOperationsService(
    { inventoryRequestCommand: { findUnique: async () => null } } as never,
    { warehouse: async () => ({ id: 'hcm', branchId: 'branch-hcm' }) } as never,
    {} as never, {} as never, {} as never,
  );
  const input = {
    destinationWarehouseId: 'hcm',
    lines: ['A', 'B'].map(value => ({ partId: 'part', [field]: value })),
  };
  await expect(operations.createDocument(staff, '00000000-0000-4000-8000-000000000001', input as never))
    .rejects.toMatchObject({ response: { code: 'DUPLICATE_SUPPORT_LINE' } });
});

it.each(['APPROVED', 'IN_TRANSIT'])('prevents the destination from cancelling a %s line', async status => {
  const row = {
    id: 'line', tenantId: 'mp', sourceWarehouseId: 'dn', destinationWarehouseId: 'hcm',
    status, version: 2, partId: 'part', deliveryMode: 'WAREHOUSE',
  };
  const tx = {
    $queryRaw: jest.fn(),
    warehouseTransfer: { findUniqueOrThrow: async () => row, update: jest.fn() },
    part: { findFirst: async () => ({ allowFractional: false }) },
  };
  const repo = { lockStock: jest.fn() };
  const operations = new WarehouseOperationsService(
    { warehouseTransfer: { findFirst: async () => ({ ...row, status: 'REQUESTED' }) } } as never,
    repo as never, {} as never, {} as never,
    { command: (_args: unknown, run: (db: typeof tx) => Promise<unknown>) => run(tx) } as never,
  );
  await expect(operations.action(staff, '00000000-0000-4000-8000-000000000001', row.id,
    'cancel', { expectedVersion: 2, note: 'Hủy yêu cầu' }))
    .rejects.toMatchObject({ response: { code: 'TRANSFER_STATE' } });
  expect(repo.lockStock).not.toHaveBeenCalled();
  expect(tx.warehouseTransfer.update).not.toHaveBeenCalled();
});

describe('warehouse delivery', () => {
  const execute = async (action: string, status: string, received: number, quantity: string,
    note = 'Kiểm hàng') => {
    const row = {
      id: 'line', tenantId: 'mp', sourceWarehouseId: 'dn', destinationWarehouseId: 'hcm',
      status, version: 3, partId: 'part', deliveryMode: 'WAREHOUSE',
      quantityShipped: new Prisma.Decimal(5), quantityReceived: new Prisma.Decimal(received),
      quantityResolved: new Prisma.Decimal(0), destinationConfirmedBy: status === 'RECEIVED' ? 'staff' : null,
    };
    const tx = {
      $queryRaw: jest.fn(), inventoryAudit: { create: jest.fn() },
      warehouseTransfer: { findUniqueOrThrow: async () => row, update: jest.fn().mockResolvedValue(row) },
      part: { findFirst: async () => ({ allowFractional: false }) },
    };
    const repo = { move: jest.fn() };
    const operations = new WarehouseOperationsService(
      { warehouseTransfer: { findFirst: async () => row } } as never,
      repo as never, {} as never, {} as never,
      { command: (_args: unknown, run: (db: typeof tx) => Promise<unknown>) => run(tx) } as never,
    );
    const actor = action === 'receive' ? staff : { ...staff, inventoryWarehouseId: 'dn' };
    await operations.action(actor, '00000000-0000-4000-8000-000000000001', row.id, action,
      { expectedVersion: 3, note, quantity, shelf: 'A', level: '1' });
    return { update: tx.warehouseTransfer.update.mock.calls[0][0].data, move: repo.move, audit: tx.inventoryAudit.create };
  };

  it('accepts only the full warehouse shipment', async () => {
    const full = await execute('receive', 'IN_TRANSIT', 0, '5');
    expect(full.update.status).toBe('CLOSED');
    expect(full.move).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      request: expect.objectContaining({ quantity: '5.00' }),
    }));
    await expect(execute('receive', 'IN_TRANSIT', 0, '4')).rejects.toMatchObject({response:{code:'FULL_RECEIPT_REQUIRED'}});
    await expect(execute('receive', 'RECEIVED', 4, '1')).rejects.toMatchObject({response:{code:'TRANSFER_STATE'}});
    await expect(execute('receive', 'IN_TRANSIT', 0, '6')).rejects.toMatchObject({response:{code:'EXCESS_RECEIPT'}});
    await expect(execute('receive', 'IN_TRANSIT', 0, '-1')).rejects.toMatchObject({response:{code:'INVALID_DECIMAL'}});
  });
  it('uses only the outstanding balance on legacy partial receipts', async () => {
    expect((await execute('receive', 'IN_TRANSIT', 4, '1')).update.status).toBe('CLOSED');
    await expect(execute('receive', 'IN_TRANSIT', 4, '2')).rejects.toMatchObject({response:{code:'EXCESS_RECEIPT'}});
  });
  it('rejects a zero receipt', async () => {
    await expect(execute('receive', 'IN_TRANSIT', 0, '0')).rejects.toMatchObject({response:{code:'QUANTITY_MUST_BE_POSITIVE'}});
  });
  it('allows resolution only for previously reported shortages', async () => {
    await expect(execute('resolve', 'IN_TRANSIT', 4, '1')).rejects.toMatchObject({response:{code:'TRANSFER_STATE'}});
    await expect(execute('resolve', 'RECEIVED', 3, '1')).rejects.toMatchObject({response:{code:'INVALID_VARIANCE'}});
    expect((await execute('resolve', 'RECEIVED', 3, '2')).update.status).toBe('CLOSED');
  });
});
