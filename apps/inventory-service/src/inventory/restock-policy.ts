import { Prisma, type RestockLine } from '../generated/prisma/client.js';
import { invalid, conflict, notFound } from './policy';
import type { WarehouseReceiptInput } from './dto';

export async function verifyLinkedReceipt(
  db: Prisma.TransactionClient,
  tenantId: string,
  request: WarehouseReceiptInput & { warehouseId: string },
) {
  const row = await db.restockRequest.findFirst({
    where: {
      tenantId,
      warehouseId: request.warehouseId,
      id: request.restockId,
    },
    include: {
      receipts: { select: { id: true }, take: 1 },
      lines: {
        where: { approved: { gt: 0 } },
        select: { part: { select: { sku: true } } },
      },
    },
  });
  if (!row) throw notFound();
  if (row.status !== 'WAITING')
    throw conflict('RESTOCK_CLOSED', 'Phiếu không còn chờ phụ tùng.');
  if (row.receipts.length)
    throw conflict(
      'RESTOCK_ALREADY_RECEIVED',
      'Phiếu đã nhập kho. Hãy tải lại phiếu để kiểm tra và hoàn tất.',
    );
  const allowed = new Set(row.lines.map((line) => line.part?.sku));
  if (request.lines.some((line) => !line.sku || !allowed.has(line.sku)))
    throw invalid(
      'RESTOCK_SKU',
      'Chỉ nhập mã phụ tùng đã được duyệt trong phiếu. Tách các mã khác sang phiếu nhập độc lập.',
    );
}

export type ReceiptLog = {
  id: string;
  actorId: string;
  createdAt: Date;
  request: Prisma.JsonValue;
};
export function reconcile(
  lines: RestockLine[],
  receipts: ReceiptLog[],
) {
  const totals = new Map<string, Prisma.Decimal>();
  const logs = receipts.map(({ request, ...meta }) => {
    const input = request as unknown as WarehouseReceiptInput;
    const entries = input.lines.map(
      ({ sku, quantity, shelf, level, bin, lotNumber, serialNumber }) => {
        if (sku)
          totals.set(
            sku,
            (totals.get(sku) ?? new Prisma.Decimal(0)).plus(quantity),
          );
        return { sku, quantity, shelf, level, bin, lotNumber, serialNumber };
      },
    );
    return {
      ...meta,
      reference: input.documentReference,
      receivedOn: input.receivedOn,
      entries,
    };
  });
  const compared = lines.map((line) => {
    const { sku } = line.snapshot as { sku?: string };
    const received = totals.get(sku ?? '') ?? new Prisma.Decimal(0);
    return {
      ...line,
      received: received.toString(),
      difference: received.minus(line.approved ?? 0).toString(),
    };
  });
  return {
    lines: compared,
    receipts: logs,
    discrepancy: compared.some((line) => line.difference !== '0'),
  };
}
export function validateCompletion(
  count: number,
  discrepancy: boolean,
  note?: string,
) {
  if (!count)
    throw invalid(
      'RECEIPT_REQUIRED',
      'Nhập kho theo phiếu trước khi hoàn tất.',
    );
  if (discrepancy && !note?.trim())
    throw invalid('REASON_REQUIRED', 'Nhập lý do chênh lệch.');
}
