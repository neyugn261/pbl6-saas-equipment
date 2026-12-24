import type { PrismaService } from '../prisma/prisma.service';
import { InventoryRequestsRepository } from './requests.repository';

it('narrows both request lists and their counts without overriding the assigned warehouse', async () => {
  const queries: unknown[] = [];
  const collection = {
    findMany({ where }: { where: unknown }) { queries.push(where); return []; },
    count({ where }: { where: unknown }) { queries.push(where); return 0; },
  };
  const repo = new InventoryRequestsRepository({
    partRequest: collection,
    partReturnRequest: collection,
    $transaction: (results: unknown[]) => results,
  } as unknown as PrismaService);
  const scope = { tenantId: 'tenant', branchId: 'branch', warehouseId: 'assigned' };
  const query = { page: 1, pageSize: 20, warehouseId: 'selected' };
  await repo.partRequests(scope, query);
  await repo.returnRequests(scope, query);
  expect(queries).toHaveLength(4);
  for (const where of queries) {
    expect(where).toMatchObject({ ...scope, AND: { warehouseId: 'selected' } });
  }
});
