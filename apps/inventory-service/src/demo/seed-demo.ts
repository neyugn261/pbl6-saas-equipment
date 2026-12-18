import { ForbiddenException } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { InventoryRepository } from '../inventory/inventory.repository';
import type { ReferencesClient } from '../inventory/references.client';
const catalog = require('../../../../scripts/demo/catalog.cjs');
export const INVENTORY_DEMO = {
  tenantId: catalog.tenant.id as string,
  branchId: catalog.branches[0].id as string,
  partId: catalog.parts[0].id as string,
  warehouseId: catalog.warehouses[0].id as string,
  receiptKey: catalog.id(5201) as string,
};
/** Own DB only; initial receipts have stable idempotency keys and never reset balances. */
export async function seedInventory(
  repo: InventoryRepository,
  refs: Pick<ReferencesClient, 'branch'>,
  p: Principal,
  nodeEnv: string,
  branchId = INVENTORY_DEMO.branchId,
) {
  if (
    !['development', 'test'].includes(nodeEnv) ||
    p.userType !== 'TENANT_STAFF' ||
    p.tenantId !== INVENTORY_DEMO.tenantId ||
    !p.permissions.has('inventory:manage')
  )
    throw new ForbiddenException(
      'Inventory demo seed requires DEMO Inventory staff outside production',
    );
  const wi = catalog.warehouses.findIndex(
    (w: { branchId: string }) => w.branchId === branchId,
  );
  if (wi < 0) throw new Error('Unknown demo Branch');
  const fixture = catalog.warehouses[wi];
  const branch = await refs.branch(branchId, p);
  if (!branch || branch.id !== branchId || branch.status !== 'ACTIVE')
    throw new Error('Run Organization demo seed first; Branch must be ACTIVE');
  const warehouse = await repo.db.warehouse.upsert({
    where: { tenantId_code: { tenantId: p.tenantId, code: fixture.code } },
    create: {
      id: fixture.id,
      tenantId: p.tenantId,
      branchId,
      code: fixture.code,
      name: fixture.name,
    },
    update: {},
  });
  if (warehouse.branchId !== branchId)
    throw new Error('Demo warehouse belongs to another Branch');
  const partIds: string[] = [];
  for (const [i, fixturePart] of catalog.parts.entries()) {
    const part = await repo.db.part.upsert({
      where: { tenantId_sku: { tenantId: p.tenantId, sku: fixturePart.sku } },
      create: {
        id: fixturePart.id,
        tenantId: p.tenantId,
        sku: fixturePart.sku,
        name: fixturePart.name,
        unit: fixturePart.unit,
        groupName: fixturePart.groupName,
        compatibleModels: fixturePart.compatibleModels,
        standardPrice: fixturePart.standardPrice,
        costPrice: fixturePart.costPrice,
      },
      update: {},
    });
    // Only enrich the original bare fixtures. Preserve imported catalogue data.
    if (part.id === fixturePart.id && part.status === 'ACTIVE' &&
        part.name === fixturePart.name && !part.groupName && !part.compatibleModels.length) {
      await repo.updatePart(p.tenantId, part.id, {
        groupName: fixturePart.groupName,
        compatibleModels: fixturePart.compatibleModels,
      }, p.userId);
    }
    if (
      fixturePart.standardPrice &&
      part.id === fixturePart.id &&
      part.status === 'ACTIVE' &&
      part.currency === 'VND' &&
      (part.standardPrice === null || part.costPrice === null) &&
      part.pricingVersion === 1
    ) {
      await repo.pricing(p.tenantId, part.id, {
        ...(part.standardPrice === null ? { standardPrice: fixturePart.standardPrice } : {}),
        ...(part.costPrice === null ? { costPrice: fixturePart.costPrice } : {}),
        expectedVersion: part.pricingVersion,
      }, p.userId);
    }
    partIds.push(part.id);
    await repo.db.stock.upsert({
      where: {
        warehouseId_partId: { warehouseId: warehouse.id, partId: part.id },
      },
      create: {
        tenantId: p.tenantId,
        warehouseId: warehouse.id,
        partId: part.id,
        minQuantity: fixturePart.minimum,
        shelf: `A${i + 1}`,
        level: '1',
        bin: '001',
      },
      update: {},
    });
    const receiptKey = catalog.id(5201 + wi * 3 + i);
    const prior = await repo.db.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId: p.tenantId, key: receiptKey } },
    });
    if (prior) {
      if (prior.operation !== 'RECEIVE' || prior.state !== 'COMMITTED')
        throw new Error('Initial stock receipt requires inspection');
      continue;
    }
    if (Number(fixture.receipts[i]) > 0)
      await repo.transact({
        tenantId: p.tenantId,
        key: receiptKey,
        actorId: p.userId,
        operation: 'RECEIVE',
        request: {
          warehouseId: warehouse.id,
          partId: part.id,
          quantity: fixture.receipts[i],
          receivedOn: new Date().toISOString().slice(0, 10),
          shelf: `A${i + 1}`,
          level: '1',
          bin: '001',
          note: 'Nhập tồn đầu kỳ',
        },
      });
  }
  return {
    partId: partIds[0],
    warehouseId: warehouse.id,
    receiptKey: catalog.id(5201 + wi * 3),
    partIds,
    existingValuesPreserved: true,
  };
}
