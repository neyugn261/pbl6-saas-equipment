import type { PrismaService } from '../prisma/prisma.service';
import { InventoryRepository } from './inventory.repository';

const query = { page: 1, pageSize: 20 };

it('returns an empty page for no compatible models or a conflicting exact model', async () => {
  const repo = new InventoryRepository({} as PrismaService);
  expect(await repo.stocks('tenant', query, null, 'warehouse', []))
    .toMatchObject({ items: [], total: 0 });
  expect(await repo.stocks('tenant', { ...query, compatibleModelId: 'other' }, null, 'warehouse', ['model']))
    .toMatchObject({ items: [], total: 0 });
});

it('applies model overlap to both the stock page and count within the assigned warehouse', async () => {
  const stock = { findMany: jest.fn(), count: jest.fn() };
  const repo = new InventoryRepository({
    stock,
    stockBatch: { findMany: jest.fn().mockResolvedValue([]) },
    $transaction: jest.fn().mockResolvedValue([[], 0]),
  } as unknown as PrismaService);
  const ids = ['a', 'b'];
  await repo.stocks('tenant', query, 'branch', 'warehouse', ids);
  const where = expect.objectContaining({
    tenantId: 'tenant', warehouseId: 'warehouse', warehouse: { branchId: 'branch' },
    AND: [{ part: { compatibleModels: { hasSome: ids } } }],
  });
  expect(stock.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  expect(stock.count).toHaveBeenCalledWith({ where });
});

it('sorts Vietnamese part names before pagination and keeps the compatibility filter', async () => {
  const rows = ['Quạt', 'Ống', 'Bơm', 'Áp kế'].map((name, id) => ({ name, id: String(id) }));
  const findMany = jest.fn().mockResolvedValueOnce(rows).mockResolvedValueOnce(rows.slice(0, 2));
  const repo = new InventoryRepository({
    $transaction: (run: (tx: unknown) => unknown) => run({ part: { findMany } }),
  } as unknown as PrismaService);
  const result = await repo.parts('tenant', {
    page: 2, pageSize: 2, sort: 'name', compatibleModelId: 'model', status: 'ACTIVE',
  });
  expect(findMany.mock.calls[0][0].where).toEqual({
    tenantId: 'tenant', compatibleModels: { has: 'model' }, status: 'ACTIVE',
  });
  expect(result).toMatchObject({ total: 4, items: [{ name: 'Ống' }, { name: 'Quạt' }] });
});
