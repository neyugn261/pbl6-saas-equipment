import { Prisma } from '../generated/prisma/client.js';
import { conflict, json } from './policy';

type Tx = Prisma.TransactionClient;
type Coordinates = {
  shelf?: string | null;
  level?: string | null;
  bin?: string | null;
};
export const coordinates = (r: Coordinates) => ({
  shelf: r.shelf?.trim() ?? '',
  level: r.level?.trim() ?? '',
  bin: r.bin?.trim() ?? '',
});

export async function receiptPositions(db: Pick<Tx, 'stockPosition'>, tenantId: string, warehouseId: string) {
  const rows = await db.stockPosition.findMany({
    where: {
      tenantId, stock: { warehouseId },
      shelf: { not: '' }, level: { not: '' }, bin: { not: '' },
      OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }],
    },
    select: { shelf: true, level: true, bin: true, stock: { select: { part: { select: { sku: true } } } } },
    distinct: ['stockId', 'shelf', 'level', 'bin'],
  });
  return rows.map(({ stock, ...pos }) => ({ ...pos, sku: stock.part.sku }));
}

const positionKey = (p: Coordinates) => JSON.stringify(Object.values(coordinates(p)).map(v => v.toUpperCase()));

export function checkReceiptPositions(
  lines: (Coordinates & { sku?: string })[],
  occupied: (Coordinates & { sku: string })[],
) {
  const slots = new Map<string, Set<string | symbol>>();
  const errors = new Map<number, string>();
  for (const p of [...occupied, ...lines]) {
    const key = positionKey(p);
    const owners = slots.get(key) ?? new Set<string | symbol>();
    // Each line without a SKU will receive its own generated code.
    owners.add(p.sku || Symbol());
    slots.set(key, owners);
  }
  lines.forEach((p, i) => {
    const { shelf, level, bin } = coordinates(p);
    if (!shelf || !level || !bin) errors.set(i, 'Nhập đủ kệ, tầng và ô.');
    else if (slots.get(positionKey(p))!.size > 1)
      errors.set(i, `Kệ ${shelf}, tầng ${level}, ô ${bin} trùng vị trí với phụ tùng khác trong kho hoặc trong file.`);
  });
  return errors;
}

export async function occupiedPosition(
  tx: Tx, tenantId: string, warehouseId: string, input: Coordinates,
) {
  const { shelf, level, bin } = coordinates(input);
  const position = await tx.stockPosition.findFirst({
    where: {
      tenantId,
      stock: { warehouseId },
      shelf: { equals: shelf, mode: 'insensitive' },
      level: { equals: level, mode: 'insensitive' },
      bin: { equals: bin, mode: 'insensitive' },
      OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }],
    },
    select: { stock: { select: { part: { select: { name: true, sku: true } } } } },
  });
  if (!position) return null;
  const { name, sku } = position.stock.part;
  const location = [`Kệ ${shelf}`, `tầng ${level}`, bin && `ô ${bin}`].filter(Boolean).join(', ');
  return `${location} đã có ${name} (${sku}). Vui lòng nhập vị trí khác.`;
}

export async function positionSummary(tx: Tx, stockId: string) {
  const rows = await tx.stockPosition.findMany({
    where: {
      stockId,
      OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }],
    },
  });
  const locations = new Map(
    rows.map((r) => [JSON.stringify([r.shelf, r.level, r.bin]), r]),
  );
  const stock = await tx.stock.findUniqueOrThrow({ where: { id: stockId } });
  const good = rows.reduce((n, r) => n.plus(r.quantity), new Prisma.Decimal(0));
  const quarantine = rows.reduce(
    (n, r) => n.plus(r.quarantine),
    new Prisma.Decimal(0),
  );
  if (!good.eq(stock.quantity) || !quarantine.eq(stock.quantityQuarantined))
    throw conflict(
      'POSITION_BALANCE_MISMATCH',
      'Tổng tồn các vị trí không khớp tồn kho. Cần đối chiếu dữ liệu trước khi ghi giao dịch.',
    );
  const single = locations.size === 1 ? [...locations.values()][0] : null;
  // Legacy summary columns remain truthful for clients that have not upgraded.
  await tx.stock.update({
    where: { id: stockId },
    data: {
      shelf: single?.shelf || null,
      level: single?.level || null,
      bin: single?.bin || null,
    },
  });
}

/** Caller holds Part -> Warehouse -> Stock locks. Position changes and ledger
 * commit in that same transaction. Unspecified withdrawals use a stable picking
 * order and return the exact physical allocation in the ledger. */
export async function movePositions(
  tx: Tx,
  input: Coordinates & {
    tenantId: string;
    stockId: string;
    traceCode: string;
    goodDelta: Prisma.Decimal;
    quarantineDelta: Prisma.Decimal;
  },
) {
  const target = coordinates(input);
  const explicit =
    input.shelf !== undefined ||
    input.level !== undefined ||
    input.bin !== undefined;
  const changes: {
    positionId: string;
    shelf: string;
    level: string;
    bin: string;
    traceCode: string;
    quantityDelta: string;
    quarantineDelta: string;
  }[] = [];
  if (
    input.goodDelta.gt(0) &&
    input.goodDelta.eq(input.quarantineDelta.negated())
  ) {
    // Inspection release changes condition in place; it does not move goods.
    let remaining = input.goodDelta;
    const rows = await tx.stockPosition.findMany({
      where: {
        tenantId: input.tenantId,
        stockId: input.stockId,
        traceCode: input.traceCode,
        ...(explicit ? target : {}),
        quarantine: { gt: 0 },
      },
      orderBy: { id: 'asc' },
    });
    for (const row of rows) {
      const take = Prisma.Decimal.min(remaining, row.quarantine);
      await tx.stockPosition.update({
        where: { id: row.id },
        data: {
          quantity: { increment: take },
          quarantine: { decrement: take },
        },
      });
      changes.push({
        positionId: row.id,
        shelf: row.shelf,
        level: row.level,
        bin: row.bin,
        traceCode: row.traceCode,
        quantityDelta: take.toFixed(2),
        quarantineDelta: take.negated().toFixed(2),
      });
      remaining = remaining.minus(take);
      if (remaining.isZero()) break;
    }
    if (remaining.gt(0))
      throw conflict(
        'INSUFFICIENT_POSITION_STOCK',
        'Vị trí không đủ hàng cách ly để giải phóng.',
      );
    await positionSummary(tx, input.stockId);
    return json(changes);
  }
  for (const [field, delta] of [
    ['quantity', input.goodDelta],
    ['quarantine', input.quarantineDelta],
  ] as const) {
    if (delta.isZero()) continue;
    if (delta.gt(0)) {
      const row = await tx.stockPosition.upsert({
        where: {
          stockId_shelf_level_bin_traceCode: {
            stockId: input.stockId,
            ...target,
            traceCode: input.traceCode,
          },
        },
        create: {
          tenantId: input.tenantId,
          stockId: input.stockId,
          ...target,
          traceCode: input.traceCode,
          [field]: delta,
        },
        update: { [field]: { increment: delta } },
      });
      changes.push({
        positionId: row.id,
        ...target,
        traceCode: input.traceCode,
        quantityDelta: field === 'quantity' ? delta.toFixed(2) : '0.00',
        quarantineDelta: field === 'quarantine' ? delta.toFixed(2) : '0.00',
      });
    } else {
      let remaining = delta.negated();
      const rows = await tx.stockPosition.findMany({
        where: {
          tenantId: input.tenantId,
          stockId: input.stockId,
          traceCode: input.traceCode,
          ...(explicit ? target : {}),
          [field]: { gt: 0 },
        },
        orderBy: [
          { shelf: 'asc' },
          { level: 'asc' },
          { bin: 'asc' },
          { id: 'asc' },
        ],
      });
      for (const row of rows) {
        const take = Prisma.Decimal.min(remaining, row[field]);
        await tx.stockPosition.update({
          where: { id: row.id },
          data: { [field]: { decrement: take } },
        });
        changes.push({
          positionId: row.id,
          shelf: row.shelf,
          level: row.level,
          bin: row.bin,
          traceCode: row.traceCode,
          quantityDelta:
            field === 'quantity' ? take.negated().toFixed(2) : '0.00',
          quarantineDelta:
            field === 'quarantine' ? take.negated().toFixed(2) : '0.00',
        });
        remaining = remaining.minus(take);
        if (remaining.isZero()) break;
      }
      if (remaining.gt(0))
        throw conflict(
          'INSUFFICIENT_POSITION_STOCK',
          'Vị trí hoặc lô đã chọn không đủ số lượng. Tải lại tồn vị trí để đối chiếu.',
        );
    }
  }
  await positionSummary(tx, input.stockId);
  return json(changes);
}
