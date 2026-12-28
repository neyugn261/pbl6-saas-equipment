import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service';
import type { Movement } from '../inventory/inventory.repository';
import { fingerprint } from '../inventory/policy';

type Demand = { partId: string; quantityAvailableToFulfill: Prisma.Decimal };
type Allocation = Pick<
  Movement,
  'quantity' | 'lotNumber' | 'serialNumber' | 'expiresOn'
>;
const zero = new Prisma.Decimal(0);

// Pick earliest expiry first. The client confirms the exact lot/serial list shown.
export async function allocationPlan(
  db: PrismaService,
  tenantId: string,
  warehouseId: string,
  lines: Demand[],
) {
  const where = {
    tenantId,
    warehouseId,
    partId: { in: lines.map((l) => l.partId) },
  };
  const today = new Date(
    new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }),
  );
  const [stocks, batches] = await db.$transaction(
    [
      db.stock.findMany({ where, include: { part: true } }),
      db.stockBatch.findMany({
        where: {
          ...where,
          quantity: { gt: 0 },
          OR: [{ expiresOn: null }, { expiresOn: { gte: today } }],
        },
        orderBy: [{ expiresOn: 'asc' }, { traceCode: 'asc' }],
      }),
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  const picks = lines.map((line) => {
    const stock = stocks.find((s) => s.partId === line.partId);
    const part = stock?.part;
    const allocations: Allocation[] = [];
    let available =
      stock && part?.status === 'ACTIVE'
        ? Prisma.Decimal.max(zero, stock.quantity.minus(stock.quantityHeld))
        : zero;
    let remaining = line.quantityAvailableToFulfill;
    if (part && (part.trackingMode !== 'NONE' || part.trackExpiry)) {
      let usable = zero;
      for (const b of batches) {
        if (b.partId !== line.partId) continue;
        const free = b.quantity.minus(b.quantityHeld);
        if (!free.gt(0)) continue;
        usable = usable.plus(free);
        const qty = Prisma.Decimal.min(free, remaining);
        if (qty.gt(0)) {
          allocations.push({
            quantity: qty.toFixed(2),
            ...(part.trackingMode === 'SERIAL'
              ? { serialNumber: b.traceCode }
              : {}),
            ...(part.trackingMode === 'LOT' ? { lotNumber: b.traceCode } : {}),
            ...(b.expiresOn
              ? { expiresOn: b.expiresOn.toISOString().slice(0, 10) }
              : {}),
          });
          remaining = remaining.minus(qty);
        }
      }
      available = Prisma.Decimal.min(available, usable);
    } else if (remaining.gt(0)) {
      allocations.push({ quantity: remaining.toFixed(2) });
    }
    const enough = available.gte(line.quantityAvailableToFulfill);
    return {
      partId: line.partId,
      stockAvailable: available,
      enough,
      allocations: enough ? allocations : [],
    };
  });
  const planId = fingerprint('HANDOVER', {
    warehouseId,
    picks: picks
      .map(({ partId, allocations }) => ({ partId, allocations }))
      .sort((a, b) => a.partId.localeCompare(b.partId)),
  });
  return { picks, planId };
}
