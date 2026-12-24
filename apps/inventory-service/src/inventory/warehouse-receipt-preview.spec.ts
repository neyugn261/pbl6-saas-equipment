import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service';
import { InventoryRepository } from './inventory.repository';
import { InventoryService } from './inventory.service';
import type { Principal } from '@pbl6/auth';
import type { ReferencesClient } from './references.client';
import { randomUUID } from 'node:crypto';
import { fingerprint, servicePartIdentity, snapshotPart } from './policy';
import type { Part } from '../generated/prisma/client.js';
import { checkReceiptPositions } from './stock-positions';

it('rejects another receipt for a received restock but replays the original submission', async () => {
  const request = {
    warehouseId: 'w', restockId: 'r', receivedOn: '2026-12-01', documentReference: 'abc',
    lines: [{ sku: 'A', quantity: '1', shelf: 'A', level: '1', bin: '001' }],
  };
  const response = { id: 'saved' };
  const operation = 'RECEIVE_BATCH';
  let writes = 0;
  const tx = {
    $queryRaw: async () => [],
    inventoryOperation: {
      findUnique: async ({ where }: { where: { tenantId_key: { key: string } } }) =>
        where.tenantId_key.key === 'original' ? { operation, fingerprint: fingerprint(operation, request), response } : null,
      create: async () => { writes++; },
    },
    restockRequest: { findFirst: async () => ({
      status: 'WAITING', lines: [{ part: { sku: 'A' } }], receipts: [{ id: 'saved' }],
    }) },
  };
  const repo = new InventoryRepository({
    ...tx, $transaction: (work: (db: typeof tx) => unknown) => work(tx),
  } as unknown as PrismaService);
  const duplicate = { response: { code: 'RESTOCK_ALREADY_RECEIVED' } };
  await expect(repo.previewReceipt('t', request)).rejects.toMatchObject(duplicate);
  await expect(repo.receiveBatch('t', 'user', 'new', request)).rejects.toMatchObject(duplicate);
  await expect(repo.receiveBatch('t', 'user', 'original', request)).resolves.toEqual(response);
  expect(writes).toBe(0);
});

it('requires complete receipt locations and reserves a slot for one SKU only', () => {
  const slot = { shelf: 'A02', level: '1', bin: '001' };
  const occupied = [{ ...slot, sku: 'A' }];
  expect(checkReceiptPositions([{ ...slot, sku: 'A' }], occupied).size).toBe(0);
  expect(checkReceiptPositions([{ ...slot, sku: 'B', shelf: ' a02 ' }], occupied).has(0)).toBe(true);
  expect(checkReceiptPositions([{ ...slot, sku: 'B', bin: '002' }], occupied).size).toBe(0);
  expect(checkReceiptPositions([{ ...slot, bin: ' ' }], []).has(0)).toBe(true);
  expect(checkReceiptPositions([{ ...slot, sku: 'A' }, { ...slot, sku: 'B' }], []).size).toBe(2);
  expect(checkReceiptPositions([slot, slot], []).size).toBe(2);
});

it('audits one SKU update across two shelves without rewriting previous usage or disclosing prices to customers', async () => {
  const original = {
    id: 'part', sku: 'A', name: 'Filter', unit: 'cái', allowFractional: false, status: 'ACTIVE',
    compatibleModels: ['old'], standardPrice: new Prisma.Decimal(100), costPrice: new Prisma.Decimal(50),
    pricingVersion: 1, currency: 'VND', stocks: [], batches: [],
  };
  const historical = snapshotPart(original as unknown as Part);
  const update = jest.fn().mockResolvedValue({
    ...original, name: 'Filter 2', standardPrice: new Prisma.Decimal(125), pricingVersion: 2, compatibleModels: ['new'],
  });
  const audit = jest.fn();
  const tx = {
    stockPosition: { findMany: jest.fn().mockResolvedValue([]) },
    $queryRaw: jest.fn(),
    inventoryOperation: { findUnique: jest.fn(), create: jest.fn() },
    inventoryAudit: { create: audit },
    part: { findMany: jest.fn().mockResolvedValue([original]), update },
  };
  const repo = new InventoryRepository({
    ...tx, $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  } as unknown as PrismaService);
  jest.spyOn(repo, 'move').mockResolvedValue({});
  const request = {
    warehouseId: 'wh', documentReference: 'PN-02', receivedOn: '2026-01-01',
    lines: ['A', 'B'].map(shelf => ({
      sku: 'A', name: 'Filter 2', standardPrice: '125', compatibleModels: ['new'], quantity: '1', shelf, level: '1', bin: '001',
    })),
  };
  const preview = await repo.previewReceipt('tenant', request);
  expect(preview.rows[0]).toMatchObject({ changedFields: ['name', 'standardPrice', 'compatibleModels'] });
  expect(update).not.toHaveBeenCalled();
  await repo.receiveBatch('tenant', 'actor', randomUUID(), request);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update.mock.calls[0][0].data).toEqual({
    name: 'Filter 2', standardPrice: new Prisma.Decimal(125), pricingVersion: { increment: 1 }, compatibleModels: ['new'],
  });
  expect(audit).toHaveBeenCalledTimes(1);
  expect(audit.mock.calls[0][0].data).toMatchObject({
    entityType: 'PART', action: 'UPDATE', actorId: 'actor',
    before: { name: 'Filter', standardPrice: '100.00' },
    after: { name: 'Filter 2', standardPrice: '125.00', costPrice: '50.00', receiptReference: 'PN-02' },
  });
  expect(historical).toMatchObject({ name: 'Filter', standardPrice: '100.00', compatibleModels: ['old'] });
  expect(servicePartIdentity(historical as Prisma.JsonValue)).toEqual({
    sku: 'A', name: 'Filter', unit: 'cái', allowFractional: false,
  });
  await repo.receiveBatch('tenant', 'actor', randomUUID(), {
    ...request, lines: [{ sku: 'A', name: 'Filter', standardPrice: '100.00', quantity: '2', shelf: 'A', level: '1', bin: '001' }],
  });
  expect(update).toHaveBeenCalledTimes(1);
  expect(audit).toHaveBeenCalledTimes(1);
});

it('rejects a whole line with unknown codes and resolves valid codes on commit', async () => {
  const repo = new InventoryRepository({
    stockPosition: { findMany: jest.fn().mockResolvedValue([]) },
    part: { findMany: jest.fn().mockResolvedValue([]) },
  } as unknown as PrismaService);
  jest.spyOn(repo, 'warehouse').mockResolvedValue({ branchId: 'branch', status: 'ACTIVE' } as Awaited<ReturnType<typeof repo.warehouse>>);
  const receive = jest.spyOn(repo, 'receiveBatch').mockResolvedValue(null);
  const refs = { modelCatalog: jest.fn().mockResolvedValue([
    { modelCode: 'M1', id: 'id1' },
    { modelCode: 'M2', manufacturerCode: 'A', id: 'id2' },
    { modelCode: 'M2', manufacturerCode: 'B', id: 'id3' },
  ]) };
  const service = new InventoryService(repo, refs as unknown as ReferencesClient);
  const p = { userType: 'TENANT_STAFF', roles: ['INVENTORY_STAFF'], tenantId: randomUUID(), branchId: 'branch' } as unknown as Principal;
  const line = { name: 'Ống', unit: 'm', quantity: '2', shelf: 'A', level: '1', bin: '001' };
  const input = { receivedOn: '2025-01-01', documentReference: 'PN', lines: [
    { ...line, sku: 'OK', compatibleModelCodes: ['M1', ' A:M2 ', 'M1'] },
    { ...line, sku: 'BAD', bin:'002', compatibleModelCodes: ['M1', 'UNKNOWN'] },
    { ...line, sku: 'AMBIGUOUS', bin:'003', compatibleModelCodes: ['M2'] },
  ] };
  const preview = await service.previewReceipt(p, 'warehouse', input);
  expect(preview.rows[0].status).toBe('NEW');
  expect(preview.rows[1]).toMatchObject({ status: 'INVALID', message: expect.stringContaining('UNKNOWN') });
  expect(preview.rows[2]).toMatchObject({ status: 'INVALID', message: expect.stringContaining('M2') });
  await expect(service.receiveBatch(p, randomUUID(), 'warehouse', input)).rejects.toThrow(/UNKNOWN/);
  expect(receive).not.toHaveBeenCalled();
  await service.receiveBatch(p, randomUUID(), 'warehouse', { ...input, lines: [input.lines[0]] });
  expect(receive.mock.calls[0][3].lines[0].compatibleModels).toEqual(['id1', 'id2']);
  const conflicts = await service.previewReceipt(p, 'warehouse', { ...input, lines: [
    { ...line, sku: 'A', shelf: '1', standardPrice: '100' },
    { ...line, sku: 'A', shelf: '2', standardPrice: '150' },
  ] });
  expect(conflicts.rows.map(row => row.status)).toEqual(['INVALID', 'INVALID']);
});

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
  const repository = new InventoryRepository({ part: { findMany }, stockPosition: {findMany: async () => []} } as unknown as PrismaService);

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
    ].map((line,i)=>({...line,shelf:'A',level:'1',bin:String(i+1)})),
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
