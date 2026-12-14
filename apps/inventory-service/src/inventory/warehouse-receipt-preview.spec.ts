import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service';
import { InventoryRepository } from './inventory.repository';

it('checks a receipt with catalog and warehouse reads only', async () => {
  const findMany = jest.fn().mockResolvedValue([
    {
      sku: 'FILTER',
      name: 'Bộ lọc',
      unit: 'cái',
      status: 'ACTIVE',
      allowFractional: false,
      trackingMode: 'NONE',
      trackExpiry: false,
      stocks: [{ quantity: new Prisma.Decimal(10) }],
      batches: [],
    },
    {
      sku: 'MOTOR',
      name: 'Động cơ',
      unit: 'cái',
      status: 'ACTIVE',
      allowFractional: false,
      trackingMode: 'SERIAL',
      trackExpiry: false,
      stocks: [],
      batches: [{ traceCode: 'S01', warehouseId: 'other-warehouse', expiresOn: null }],
    },
  ]);
  const repository = new InventoryRepository({ part: { findMany } } as unknown as PrismaService);

  const result = await repository.previewReceipt('tenant-1', {
    warehouseId: 'warehouse-1',
    receivedOn: '2026-11-28',
    documentReference: 'PN-001',
    lines: [
      { sku: 'FILTER', quantity: '2' },
      { sku: 'FILTER', unit: 'm', quantity: '1' },
      { sku: 'NEW', name: 'Ống dẫn', unit: 'm', allowFractional: true, quantity: '2.5' },
      { sku: 'MISSING', quantity: '1' },
      { sku: 'MOTOR', serialNumber: 'S01', quantity: '1' },
    ],
  });

  expect(findMany).toHaveBeenCalledWith(expect.objectContaining({
    where: expect.objectContaining({ tenantId: 'tenant-1' }),
    include: expect.objectContaining({ stocks: expect.objectContaining({ where: { warehouseId: 'warehouse-1' } }) }),
  }));
  expect(result.rows).toEqual([
    { status: 'EXISTING', name: 'Bộ lọc', unit: 'cái' },
    { status: 'INVALID', message: expect.stringContaining('Đơn vị') },
    { status: 'NEW', name: 'Ống dẫn', unit: 'm' },
    { status: 'INVALID', message: expect.stringContaining('tên và đơn vị') },
    { status: 'INVALID', message: expect.stringContaining('Serial') },
  ]);
});
