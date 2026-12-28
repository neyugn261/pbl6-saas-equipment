import { verifyLinkedReceipt } from './restock-policy';
import { randomUUID } from 'node:crypto';
import { HttpException, Injectable } from '@nestjs/common';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { getCorrelationId, toPage, toSkipTake } from '@pbl6/service-kit';
import { Prisma, type InventoryOperation } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { checkReceiptPositions, movePositions, occupiedPosition, receiptPositions } from './stock-positions';
import type {
  InventoryQuery,
  PartInput,
  PartPatch,
  PartPricingInput,
  WarehouseInput,
  WarehousePatch,
  WarehouseReceiptInput,
  AuditQuery,
} from './dto';
import {
  snapshotPart,
  servicePartIdentity,
  assertFractionalUnit,
  conflict,
  canonical,
  fingerprint,
  invalid,
  inventoryUnit,
  json,
  lowStockPolicy,
  notFound,
} from './policy';
import {
  fulfillmentOutcome, lockFulfillment, prepareFulfillment,
  prepareReturnReceipt, returnReceiptOutcome, requestAudit,
} from '../part-requests/requests.transactions';

type Tx = Prisma.TransactionClient;
export type OperationName =
  | 'RECEIVE'
  | 'ADJUST'
  | 'ISSUE'
  | 'RETURN'
  | 'INSPECT'
  | 'CONFIRM_USE'
  | 'REVERSE_USE';
export interface Movement {
  warehouseId: string;
  partId: string;
  quantity: string;
  note?: string;
  direction?: 'ADJUST_IN' | 'ADJUST_OUT';
  unitCost?: string;
  unitCostCurrency?: string;
  workOrderId?: string;
  workOrderPartId?: string;
  reasonCode?: string;
  documentReference?: string;
  lotNumber?: string; serialNumber?: string; expiresOn?: string;
  transferId?: string;
  receivedOn?: string;
  shelf?: string;
  level?: string;
  bin?: string;
  relatedTransactionId?: string;
  condition?: string;
  disposition?: 'RELEASE' | 'SCRAP';
  serviceReportId?: string;
  customerReason?: string;
  removedPartDisposition?: string;
  removedPartNote?: string;
  reversesId?: string;
}
/** Inventory-only metadata; never enters the strict WO reservation proof request. */
export interface RequestBusinessContext {
  partRequestId?: string;
  partRequestLineId?: string;
  returnRequestId?: string;
  requestVersion?: number;
  supportTransferId?: string;
  supportBranchId?: string;
  supportSourceBranchId?: string;
  custodianUserId?: string;
  handoverReference?: string;
  handoverKey?: string;
  handoverKeys?: string[];
  planId?: string;
}
export interface ConfirmationSource {
  workOrderId: string;
  equipmentId: string;
  customerId: string;
  serviceReportId: string;
  workOrderNo: string;
}
export interface OperationContext {
  tenantId: string;
  key: string;
  actorId: string;
  operation: OperationName;
  request: Movement;
  businessContext?: RequestBusinessContext;
  executedBy?: string;
}
const maxQuantity = new Prisma.Decimal('9999999999.99');

type ReceiptLine = WarehouseReceiptInput['lines'][number];

const receiptFields = ['name', 'description', 'groupName', 'manufacturer', 'manufacturerCode', 'specifications'] as const;

type ReceiptCatalog = Partial<Record<typeof receiptFields[number], string | null>> & {
  standardPrice?: Prisma.Decimal | null;
  costPrice?: Prisma.Decimal | null;
  compatibleModels?: string[];
};

function receiptChanges(part: ReceiptCatalog, line: ReceiptLine) {
  const changes: ReceiptCatalog & { name?: string } = {};
  for (const field of receiptFields) {
    const value = line[field]?.trim();
    if (value && value !== part[field]) changes[field] = value;
  }
  for (const field of ['standardPrice', 'costPrice'] as const) {
    const value = line[field];
    if (value !== undefined && !part[field]?.equals(value)) changes[field] = new Prisma.Decimal(value);
  }
  if (line.compatibleModels?.length) {
    const ids = [...new Set(line.compatibleModels)];
    const previous = new Set(part.compatibleModels);
    if (ids.length !== previous.size || ids.some(id => !previous.has(id))) changes.compatibleModels = ids;
  }
  return changes;
}

function receiptDeclarations(lines: ReceiptLine[], errors = new Map<number, string>()) {
  const result = new Map<string, ReceiptLine>();
  lines.forEach((line, index) => {
    if (!line.sku || errors.has(index)) return;
    const provided = Object.fromEntries(Object.entries(line).filter(([, value]) => value !== undefined));
    result.set(line.sku, { ...(result.get(line.sku) ?? line), ...provided });
  });
  return result;
}

function newReceiptPart(line: ReceiptLine) {
  const { name, unit, ...details } = line;
  if (!name || !unit)
    throw invalid('RECEIPT_PART_DETAILS_REQUIRED', 'Nhập tên và đơn vị cho phụ tùng mới.');
  assertFractionalUnit(unit, details.allowFractional);
  const { sku, allowFractional, description, groupName, manufacturer, manufacturerCode,
    specifications, compatibleModels, trackingMode, trackExpiry } = details;
  return { sku, name, unit, allowFractional, description, groupName, manufacturer,
    standardPrice: line.standardPrice, costPrice: line.costPrice,
    manufacturerCode, specifications, compatibleModels, trackingMode, trackExpiry };
}

function validateReceiptPart(line: ReceiptLine, part: { status: string; unit: string; allowFractional: boolean; trackingMode?: string; trackExpiry?: boolean }) {
  if (part.status !== 'ACTIVE')
    throw invalid('INACTIVE_INVENTORY', 'Phụ tùng không còn hoạt động.');
  if ((line.unit && line.unit !== inventoryUnit(part.unit)) ||
      (line.allowFractional !== undefined && line.allowFractional !== part.allowFractional))
    throw invalid('RECEIPT_PART_UNIT_MISMATCH', 'Đơn vị hoặc cách đếm khác danh mục.');
  if ((line.trackingMode !== undefined && line.trackingMode !== (part.trackingMode ?? 'NONE')) ||
      (line.trackExpiry !== undefined && line.trackExpiry !== (part.trackExpiry ?? false)))
    throw invalid('RECEIPT_TRACKING_MISMATCH', 'Cách theo dõi lô, sê-ri hoặc hạn dùng khác danh mục.');
  if (!part.allowFractional && !new Prisma.Decimal(line.quantity).isInteger())
    throw invalid('WHOLE_QUANTITY_REQUIRED', 'Phụ tùng này yêu cầu số lượng nguyên.');
}

function stockTrace(
  part: { trackingMode?: string; trackExpiry?: boolean },
  row: Pick<ReceiptLine, 'serialNumber' | 'lotNumber' | 'expiresOn'>,
  quantity: Prisma.Decimal,
) {
  const mode = part.trackingMode ?? 'NONE';
  if (mode === 'NONE' && !part.trackExpiry) {
    if (row.lotNumber || row.serialNumber || row.expiresOn)
      throw invalid('TRACKING_NOT_ENABLED', 'Danh mục chưa bật theo dõi lô/serial/hạn dùng.');
    return;
  }
  const trace = mode === 'SERIAL' ? row.serialNumber : mode === 'LOT' ? row.lotNumber : row.expiresOn;
  if (!trace || (part.trackExpiry && !row.expiresOn))
    throw invalid('TRACE_REQUIRED', 'Mặt hàng yêu cầu lô/serial/hạn dùng.');
  if (mode === 'SERIAL' && !quantity.eq(1))
    throw invalid('SERIAL_QUANTITY', 'Mỗi serial có số lượng 1.');
  return trace;
}

@Injectable()
export class InventoryRepository {
  constructor(readonly db: PrismaService) {}

  async parts(tenantId: string, q: InventoryQuery) {
    const where: Prisma.PartWhereInput = {
      tenantId,
      status: q.status,
      ...(q.ids ? { id: { in: q.ids } } : {}),
      ...(q.compatibleModelId
        ? { compatibleModels: { has: q.compatibleModelId } }
        : {}),
      ...(q.q
        ? {
            OR: [
              { sku: { contains: q.q, mode: 'insensitive' } },
              { name: { contains: q.q, mode: 'insensitive' } },
        { manufacturerCode: { contains: q.q, mode: 'insensitive' } },
        { specifications: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    if (q.sort === 'name') {
      // Database locales vary across installations. Sort the labels before slicing the page.
      const collator = new Intl.Collator('vi', { numeric: true, sensitivity: 'accent' });
      return this.db.$transaction(async (tx) => {
        const labels = await tx.part.findMany({ where, select: { id: true, name: true } });
        labels.sort((a, b) => collator.compare(a.name, b.name) || a.id.localeCompare(b.id));
        const { skip, take } = toSkipTake(q);
        const ids = labels.slice(skip, skip + take).map(row => row.id);
        const rows = await tx.part.findMany({ where: { tenantId, id: { in: ids } } });
        const byId = new Map(rows.map(row => [row.id, row]));
        return json(toPage(ids.map(id => byId.get(id)!), labels.length, q));
      }, { isolationLevel: 'RepeatableRead' });
    }
    const [items, total] = await this.db.$transaction(
      [
        this.db.part.findMany({
          where,
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.part.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return json(toPage(items, total, q));
  }
  async part(tenantId: string, id: string) {
    const row = await this.db.part.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound();
    return row;
  }
  private audit(
    tx: Tx,
    tenantId: string,
    actorId: string,
    entityType: string,
    entityId: string,
    action: string,
    before: unknown,
    after: unknown,
  ) {
    return tx.inventoryAudit.create({
      data: {
        tenantId,
        actorId,
        entityType,
        entityId,
        action,
        before: before == null ? Prisma.DbNull : json(before),
        after: json(after),
      },
    });
  }
  createPart(tenantId: string, input: PartInput, actorId: string) {
    return this.db.$transaction(async (tx) => {
      if (!input.sku && await tx.part.findFirst({where:{tenantId,name:{equals:input.name,mode:'insensitive'},specifications:input.specifications??null}})) throw conflict('POSSIBLE_DUPLICATE_PART','Đã có phụ tùng cùng tên/thông số. Tra danh mục trước khi tạo mã mới.');
      const row = await tx.part.create({ data: { tenantId, ...input, sku: input.sku ?? `PT-${randomUUID().slice(0, 12).replaceAll("-", "").toUpperCase()}` } });
      await this.audit(
        tx,
        tenantId,
        actorId,
        'PART',
        row.id,
        'CREATE',
        null,
        row,
      );
      return row;
    });
  }
  pricing(tenantId: string, id: string, input: PartPricingInput, actorId: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM parts WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const before = await tx.part.findFirst({ where: { tenantId, id } });
      if (!before) throw notFound();
      if (before.pricingVersion !== input.expectedVersion)
        throw conflict('PRICING_VERSION_CONFLICT', 'Prices changed; reload before saving');
      const after = await tx.part.update({ where: { id }, data: {
        ...(input.costPrice === undefined ? {} : { costPrice: input.costPrice }),
        ...(input.standardPrice === undefined ? {} : { standardPrice: input.standardPrice }),
        pricingVersion: { increment: 1 },
      } });
      await this.audit(tx, tenantId, actorId, 'PART', id, 'PRICING_UPDATED', before, after);
      return after;
    });
  }
  updatePart(tenantId: string, id: string, input: PartPatch, actorId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM parts WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const before = await tx.part.findFirst({ where: { tenantId, id } });
      if (!before) throw notFound();
      const after = await tx.part.update({ where: { id }, data: input });
      await this.audit(
        tx,
        tenantId,
        actorId,
        'PART',
        id,
        'UPDATE',
        before,
        after,
      );
      return after;
    });
  }
  async warehouses(
    tenantId: string,
    q: InventoryQuery,
    branchId: string | null = null,
    warehouseId?: string,
  ) {
    const where = {
      tenantId,
      branchId: branchId ?? q.branchId,
      ...(branchId && q.branchId && q.branchId !== branchId
        ? { id: { in: [] } }
        : {}),
      status: q.status,
      ...(warehouseId ? { id: warehouseId } : {}),
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.warehouse.findMany({
          where,
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.warehouse.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return json(toPage(items, total, q));
  }
  async warehouse(tenantId: string, id: string) {
    const row = await this.db.warehouse.findFirst({ where: { tenantId, id } });
    if (!row) throw notFound();
    return row;
  }
  createWarehouse(tenantId: string, input: WarehouseInput, actorId: string) {
    return this.db.$transaction(async (tx) => {
      const row = await tx.warehouse.create({ data: { tenantId, ...input } });
      await this.audit(
        tx,
        tenantId,
        actorId,
        'WAREHOUSE',
        row.id,
        'CREATE',
        null,
        row,
      );
      return row;
    });
  }
  updateWarehouse(
    tenantId: string,
    id: string,
    input: WarehousePatch,
    actorId: string,
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM warehouses WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const before = await tx.warehouse.findFirst({ where: { tenantId, id } });
      if (!before) throw notFound();
      const after = await tx.warehouse.update({ where: { id }, data: input });
      await this.audit(
        tx,
        tenantId,
        actorId,
        'WAREHOUSE',
        id,
        'UPDATE',
        before,
        after,
      );
      return after;
    });
  }
  async stockGroups(tenantId: string, warehouseId: string) {
    const rows = await this.db.part.groupBy({
      by: ['groupName'],
      where: {
        tenantId,
        groupName: { not: null },
        stocks: { some: { tenantId, warehouseId } },
      },
    });
    return rows.flatMap(({ groupName }) => groupName?.trim() ? [groupName] : []);
  }

  async stocks(
    tenantId: string,
    q: InventoryQuery,
    branchId: string | null = null,
    warehouseId?: string,
    modelIds?: string[],
  ) {
    const compatibleIds = q.compatibleModelId
      ? [q.compatibleModelId].filter(id => !modelIds || modelIds.includes(id))
      : modelIds;
    if (compatibleIds?.length === 0) return json(toPage([], 0, q));
    const date=new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'});
    const filtered=q.lowStock===undefined?null:await this.db.$queryRaw<{id:string}[]>`SELECT s.id FROM stocks s WHERE s.tenant_id=${tenantId}::uuid AND ((s.quantity-s.quantity_held-COALESCE((SELECT SUM(b.quantity-b.quantity_held) FROM stock_batches b WHERE b.tenant_id=s.tenant_id AND b.warehouse_id=s.warehouse_id AND b.part_id=s.part_id AND b.expires_on<${date}::date),0))<s.min_quantity)=${q.lowStock==='true'}`;
    const where: Prisma.StockWhereInput = {
      ...(filtered?{id:{in:filtered.map(r=>r.id)}}:{}),
      ...(branchId ? { warehouse: { branchId } } : {}),
      tenantId,
      warehouseId: warehouseId ?? q.warehouseId,
      partId: q.partId,
      ...(q.quarantined === 'true' ? { quantityQuarantined: { gt: 0 } } : {}),
      ...(q.quarantined === 'false' ? { quantityQuarantined: 0 } : {}),
      ...(q.shelf ? { positions: { some: { shelf: q.shelf, OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }] } } } : {}),
      ...(q.q ? { part: { OR: [
        { sku: { contains: q.q, mode: 'insensitive' } },
        { name: { contains: q.q, mode: 'insensitive' } },
        { manufacturerCode: { contains: q.q, mode: 'insensitive' } },
        { specifications: { contains: q.q, mode: 'insensitive' } },
      ] } } : {}),
      AND: [
        ...(q.groupName ? [{ part: { groupName: q.groupName } }] : []),
        ...(compatibleIds ? [{ part: { compatibleModels: { hasSome: compatibleIds } } }] : []),
      ],

    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.stock.findMany({
          where,
          include: { part: true, warehouse: true, positions: { where: { OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }] }, orderBy: [{ shelf: 'asc' }, { level: 'asc' }, { bin: 'asc' }, { traceCode: 'asc' }] } },
          ...toSkipTake(q),
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.stock.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const today=new Date(new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}));
    const expired=await this.db.stockBatch.findMany({where:{tenantId,warehouseId:{in:items.map(r=>r.warehouseId)},partId:{in:items.map(r=>r.partId)},expiresOn:{lt:today}}});
    return json(
      toPage(
        items.map((row) => { const quantityAvailable=Prisma.Decimal.max(0,row.quantity.minus(row.quantityHeld).minus(expired.filter(b=>b.warehouseId===row.warehouseId&&b.partId===row.partId).reduce((n,b)=>n.plus(b.quantity.minus(b.quantityHeld)),new Prisma.Decimal(0))));return ({
          ...row,
          quantityExpired: expired.filter(b=>b.warehouseId===row.warehouseId&&b.partId===row.partId).reduce((n,b)=>n.plus(b.quantity),new Prisma.Decimal(0)),
          isLowStock: quantityAvailable.lt(row.minQuantity),
          quantityAvailable: Prisma.Decimal.max(0,row.quantity.minus(row.quantityHeld).minus(expired.filter(b=>b.warehouseId===row.warehouseId&&b.partId===row.partId).reduce((n,b)=>n.plus(b.quantity.minus(b.quantityHeld)),new Prisma.Decimal(0)))),
          quantityMeaning: 'USABLE_STOCK_INCLUDING_HELD',
          quarantineMeaning: 'NOT_AVAILABLE_FOR_ISSUE',
          quantityPhysicalAtWarehouse: row.quantity.plus(
            row.quantityQuarantined,
          ),
          shortageQuantity: Prisma.Decimal.max(
            0,
            row.minQuantity.minus(quantityAvailable),
          ),
        });}),
        total,
        q,
      ),
    );
  }
  async ledger(
    tenantId: string,
    q: InventoryQuery,
    branchId: string | null = null,
    warehouseId?: string,
  ) {
    const where = {
      tenantId,
      ...(branchId ? { warehouse: { branchId } } : {}),
      warehouseId: warehouseId ?? q.warehouseId,
      partId: q.partId,
      type: q.type,
      relatedTransactionId: q.relatedTransactionId,
      ...(q.workOrderId
        ? { referenceType: 'WORK_ORDER', referenceId: q.workOrderId }
        : {}),
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.stockTransaction.findMany({
          where,
          include: {
            warehouse: { select: { name: true, code: true } },
            part: { select: { name: true, sku: true } },
          },
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.stockTransaction.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    const processed=await this.db.stockTransaction.groupBy({by:['relatedTransactionId'],where:{tenantId,relatedTransactionId:{in:items.map(r=>r.id)},type:{in:['RELEASE','SCRAP']}},_sum:{quantity:true}});
    return json(toPage(items.map(r=>({...r,quantityPendingInspection:r.type==='RETURN'&&r.returnCondition!=='GOOD'?r.quantity.minus(processed.find(v=>v.relatedTransactionId===r.id)?._sum.quantity??0):new Prisma.Decimal(0)})), total, q));
  }
  async usages(
    tenantId: string,
    workOrderId: string,
    branchId: string | null = null,
    warehouseId?: string,
  ) {
    const rows = await this.db.workOrderPart.findMany({
      where: {
        tenantId,
        workOrderId,
        ...(branchId ? { warehouse: { branchId } } : {}),
        ...(warehouseId ? { warehouseId } : {}),
      },
      include: {
        returns: { orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] },
        confirmations: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return json(
      rows.map((row) => ({
        ...row,
        quantityIssued: row.quantityUsed,
        quantityOutstanding: row.quantityUsed.minus(row.quantityReturned).minus(row.quantityLost),
        quantityConsumed: row.quantityConfirmedUsed,
        quantityUnreconciled: row.quantityUsed
          .minus(row.quantityReturned)
          .minus(row.quantityLost)
          .minus(row.quantityConfirmedUsed),
        costMeaning: 'INTERNAL_REFERENCE_COST_NOT_CUSTOMER_PRICE',
        historicalSnapshotComplete:
          row.partSnapshot !== null && row.warehouseSnapshot !== null,
      })),
    );
  }
  async usage(tenantId: string, id: string) {
    const row = await this.db.workOrderPart.findFirst({
      where: { tenantId, id },
    });
    if (!row) throw notFound();
    return row;
  }
  async transaction(tenantId: string, id: string) {
    const row = await this.db.stockTransaction.findFirst({
      where: { tenantId, id },
    });
    if (!row) throw notFound();
    return row;
  }
  async confirmation(tenantId: string, id: string) {
    const row = await this.db.usageConfirmation.findFirst({
      where: { tenantId, id },
    });
    if (!row) throw notFound();
    return row;
  }
  async auditHistory(
    tenantId: string,
    q: AuditQuery,
    branchId: string | null = null,
    warehouseId?: string,
  ) {
    const warehouses = branchId
      ? await this.db.warehouse.findMany({
          where: { tenantId, branchId, ...(warehouseId ? { id: warehouseId } : {}) },
          select: { id: true },
        })
      : [];
    const stocks = branchId
      ? await this.db.stock.findMany({
          where: { tenantId, warehouseId: { in: warehouses.map((w) => w.id) } },
          select: { id: true },
        })
      : [];
    const where = {
      tenantId,
      entityType: q.entityType,
      entityId: q.entityId,
      ...(branchId
        ? {
            OR: [
              { entityType: 'PART' },
              {
                entityType: 'WAREHOUSE',
                entityId: { in: warehouses.map((w) => w.id) },
              },
              {
                entityType: 'STOCK',
                entityId: { in: stocks.map((row) => row.id) },
              },
            ],
          }
        : {}),
    };
    const [items, total] = await this.db.$transaction(
      [
        this.db.inventoryAudit.findMany({
          where,
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.inventoryAudit.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return json(toPage(items, total, q));
  }
  async serviceParts(
    tenantId: string,
    equipmentId: string,
    customerId: string,
    q: InventoryQuery,
  ) {
    const where = { tenantId, equipmentId, customerId };
    const { rows, total, reversed } = await this.db.$transaction(
      async (tx) => {
        const rows = await tx.usageConfirmation.findMany({
          where,
          include: { usage: true },
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        const total = await tx.usageConfirmation.count({ where });
        const reversed = await tx.usageConfirmation.findMany({
          where: { ...where, reversesId: { in: rows.map((row) => row.id) } },
          select: { reversesId: true },
        });
        return { rows, total, reversed };
      },
      { isolationLevel: 'RepeatableRead' },
    );
    const reversedIds = new Set(reversed.map((row) => row.reversesId));
    // Explicit allowlist: never spread a database row into a customer response.
    const items = rows.map((row) => ({
      id: row.id,
      workOrderId: row.workOrderId,
      workOrderNo: row.workOrderNo,
      serviceReportId: row.serviceReportId,
      equipmentId: row.equipmentId,
      kind: row.kind,
      correctsConfirmationId: row.reversesId,
      isReversed: reversedIds.has(row.id),
      effectiveQuantity:
        row.kind === 'CONFIRM' && !reversedIds.has(row.id)
          ? row.quantity
          : new Prisma.Decimal(0),
      quantity: row.quantity,
      part: servicePartIdentity(row.usage.partSnapshot),
      reason:
        row.kind === 'CONFIRM'
          ? row.customerReason
          : 'Thông tin phụ tùng đã được điều chỉnh; xem bản ghi xác nhận liên quan.',
      removedPartDisposition: row.removedPartDisposition,
      removedPartNote: row.kind === 'CONFIRM' ? row.removedPartNote : null,
      recordedAt: row.createdAt,
      costDisclosure: {
        status: 'NOT_PROVIDED_BY_INVENTORY',
        source: 'SERVICE_REQUEST_APPROVED_ESTIMATE',
      },
      warrantyDisclosure: {
        status: 'NOT_DETERMINED_BY_INVENTORY',
        automaticallyRenewsEquipmentWarranty: false,
      },
    }));
    return json({
      ...toPage(items, total, q),
      meaning: 'CONFIRMED_USE_AND_CORRECTIONS_ONLY',
      legacyHistoryMayBeIncomplete: true,
    });
  }
  private async requireSupportContext(tx: Tx, ctx: OperationContext, usageId: string) {
    const issue = await tx.inventoryOperation.findFirst({
      where: { tenantId: ctx.tenantId, operation: 'ISSUE', state: 'COMMITTED', response: { path: ['id'], equals: usageId } },
      select: { businessContext: true },
    });
    const transferId = (issue?.businessContext as RequestBusinessContext | null)?.supportTransferId;
    if (transferId && ctx.businessContext?.supportTransferId !== transferId)
      throw conflict('SUPPORT_RECONCILIATION_REQUIRED', 'Phụ tùng giao thẳng cần báo cáo và nhận trả trên phiếu hỗ trợ liên kho để hai thủ kho cùng đối soát.');
  }
  async recordUse(ctx: OperationContext, source: ConfirmationSource) {
    return this.db.$transaction(
      async (tx) => {
        await this.keyLock(tx, ctx.tenantId, ctx.key);
        const cached = await this.existing(tx, ctx);
        if (cached) return cached;
        const r = ctx.request;
        // Same lock order as returns; a confirmation and return cannot consume the same outstanding quantity.
        const { part } = await this.lockStock(
          tx,
          ctx.tenantId,
          r.warehouseId,
          r.partId,
          true,
        );
        await tx.$queryRaw`SELECT id FROM work_order_parts WHERE tenant_id = ${ctx.tenantId}::uuid AND id = ${r.workOrderPartId}::uuid FOR UPDATE`;
        const usage = await tx.workOrderPart.findFirst({
          where: { tenantId: ctx.tenantId, id: r.workOrderPartId },
        });
        if (!usage || usage.workOrderId !== source.workOrderId)
          throw notFound();
        await this.requireSupportContext(tx, ctx, usage.id);
        let quantity = new Prisma.Decimal(r.quantity);
        let original;
        if (ctx.operation === 'REVERSE_USE') {
          original = await tx.usageConfirmation.findFirst({
            where: {
              tenantId: ctx.tenantId,
              id: r.reversesId,
              workOrderPartId: usage.id,
              kind: 'CONFIRM',
            },
          });
          if (!original) throw notFound();
          if (
            await tx.usageConfirmation.findFirst({
              where: { reversesId: original.id },
            })
          )
            throw conflict(
              'CONFIRMATION_ALREADY_REVERSED',
              'Confirmation has already been reversed',
            );
          quantity = original.quantity;
        }
        this.assertQuantity(part, quantity);
        const confirmed = original
          ? usage.quantityConfirmedUsed.minus(quantity)
          : usage.quantityConfirmedUsed.plus(quantity);
        if (
          confirmed.lt(0) ||
          confirmed.plus(usage.quantityReturned).plus(usage.quantityLost).gt(usage.quantityUsed)
        )
          throw conflict(
            'EXCESS_CONFIRMED_USE',
            'Confirmed and returned quantities cannot exceed issued quantity',
          );
        const response = await tx.usageConfirmation.create({
          data: {
            tenantId: ctx.tenantId,
            workOrderPartId: usage.id,
            ...source,
            kind: original ? 'REVERSE' : 'CONFIRM',
            quantity,
            reversesId: original?.id,
            customerReason: original?.customerReason ?? r.customerReason!,
            removedPartDisposition:
              original?.removedPartDisposition ?? r.removedPartDisposition!,
            removedPartNote: original?.removedPartNote ?? r.removedPartNote,
            note: r.note,
            actorId: ctx.actorId,
          },
        });
        await tx.workOrderPart.update({
          where: { id: usage.id },
          data: { quantityConfirmedUsed: confirmed },
        });
        return tx.inventoryOperation.create({
          data: {
            tenantId: ctx.tenantId,
            key: ctx.key,
            actorId: ctx.actorId,
            operation: ctx.operation,
            fingerprint: fingerprint(ctx.operation, r),
            request: json(r),
            state: 'COMMITTED',
            httpStatus: 201,
            response: json(response),
          },
        });
      },
      { timeout: 15000, maxWait: 15000 },
    );
  }
  async operation(tenantId: string, key: string) {
    const row = await this.db.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId, key } },
    });
    if (!row) throw notFound();
    return row;
  }
  async operations(
    tenantId: string,
    q: InventoryQuery,
    branchId: string | null = null,
    warehouseId?: string,
  ) {
    const warehouses = branchId
      ? await this.db.warehouse.findMany({
          where: { tenantId, branchId, ...(warehouseId ? { id: warehouseId } : {}) },
          select: { id: true },
        })
      : [];
    const where: Prisma.InventoryOperationWhereInput = {
      ...(branchId
        ? {
            OR: warehouses.length
              ? warehouses.map((w) => ({
                  request: { path: ['warehouseId'], equals: w.id },
                }))
              : [{ id: { in: [] } }],
          }
        : {}),
      tenantId,
      operation: 'ISSUE',
      ...(q.workOrderId ? { workOrderId: q.workOrderId } : {}),
      ...(q.state ? { state: q.state } : {}),
    };
    if (q.reservationPending === 'true') where.reservationSettledAt = null;
    if (q.reservationPending === 'false')
      where.reservationSettledAt = { not: null };
    const [items, total] = await this.db.$transaction(
      [
        this.db.inventoryOperation.findMany({
          where,
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
        this.db.inventoryOperation.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return json(
      toPage(
        items.map((row) => this.proof(row)),
        total,
        q,
      ),
    );
  }
  proof(row: InventoryOperation) {
    return {
      key: row.key,
      tenantId: row.tenantId,
      operation: row.operation,
      supportBranchId: (row.businessContext as RequestBusinessContext | null)?.supportBranchId,
      supportSourceBranchId: (row.businessContext as RequestBusinessContext | null)?.supportSourceBranchId,
      supportCustodianUserId: (row.businessContext as RequestBusinessContext | null)?.supportTransferId ? (row.businessContext as RequestBusinessContext).custodianUserId : undefined,
      fingerprint: row.fingerprint,
      request: row.request,
      actorId: row.actorId,
      workOrderId: row.workOrderId,
      state: row.state,
      httpStatus: row.httpStatus,
      response: row.response,
      reservationSettledAt: row.reservationSettledAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      recovery: {
        stockOutcome:
          row.state === 'COMMITTED'
            ? 'ISSUED'
            : row.state === 'ABORTED'
              ? 'NOT_ISSUED'
              : 'UNCONFIRMED',
        synchronization: row.reservationSettledAt
          ? 'SETTLED'
          : row.state === 'COMMITTED'
            ? 'PENDING_FINALIZE'
            : row.state === 'ABORTED'
              ? 'PENDING_RELEASE'
              : 'PENDING',
        responsibleActorId: row.actorId,
        pendingSince: row.reservationSettledAt ? null : row.createdAt,
        nextActions:
          row.state === 'PENDING'
            ? ['RETRY_SAME_OPERATION', 'ABORT_BEFORE_COMMIT']
            : row.reservationSettledAt
              ? []
              : ['RETRY_SETTLEMENT'],
        mayCreateReplacementOperation:
          row.state === 'ABORTED' && row.reservationSettledAt !== null,
      },
    };
  }

  async threshold(
    tenantId: string,
    warehouseId: string,
    partId: string,
    minQuantity: string,
    actorId: string,
  ) {
    return this.db.$transaction(
      async (tx) => {
        const { part, stock } = await this.lockStock(
          tx,
          tenantId,
          warehouseId,
          partId,
          false,
        );
        this.assertQuantity(part, new Prisma.Decimal(minQuantity));
        const after = await this.saveStock(
          tx,
          stock,
          part.sku,
          stock.quantity,
          new Prisma.Decimal(minQuantity),
        );
        await this.audit(
          tx,
          tenantId,
          actorId,
          'STOCK',
          stock.id,
          'THRESHOLD',
          stock,
          after,
        );
        return json(after);
      },
      { timeout: 15000 },
    );
  }
  private async keyLock(tx: Tx, tenantId: string, key: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`inventory:${tenantId}:${key}`}, 0))::text`;
  }
  private async existing(tx: Tx, ctx: OperationContext) {
    const row = await tx.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId: ctx.tenantId, key: ctx.key } },
    });
    if (row && (row.fingerprint !== fingerprint(ctx.operation, ctx.request) ||
      canonical(row.businessContext ?? null) !== canonical(ctx.businessContext ?? null)))
      throw conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'Idempotency key belongs to a different operation or payload',
      );
    return row;
  }
  async cached(ctx: OperationContext) {
    const row = await this.db.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId: ctx.tenantId, key: ctx.key } },
    });
    if (row && (row.fingerprint !== fingerprint(ctx.operation, ctx.request) ||
      canonical(row.businessContext ?? null) !== canonical(ctx.businessContext ?? null)))
      throw conflict(
        'IDEMPOTENCY_KEY_REUSED',
        'Idempotency key belongs to a different operation or payload',
      );
    return row;
  }
  async prepareIssue(ctx: OperationContext) {
    return this.db.$transaction((tx) => this.prepareLine(tx, ctx));
  }
  async prepareHandover(contexts: OperationContext[]) {
    return this.db.$transaction(
      async (tx) => {
        const first = contexts[0];
        await this.keyLock(tx, first.tenantId, first.key);
        const saved = await tx.inventoryOperation.findUnique({
          where: { tenantId_key: { tenantId: first.tenantId, key: first.key } },
        });
        if (saved) return saved;
        const root = await this.prepareLine(tx, first);
        for (const ctx of contexts.slice(1)) await this.prepareLine(tx, ctx);
        return root;
      },
      { timeout: 30000 },
    );
  }
  private async prepareLine(tx: Tx, ctx: OperationContext) {
    await this.keyLock(tx, ctx.tenantId, ctx.key);
    const row = await this.existing(tx, ctx);
    if (row) return row;
    await prepareFulfillment(tx, ctx);
    return tx.inventoryOperation.create({
      data: {
        tenantId: ctx.tenantId,
        key: ctx.key,
        actorId: ctx.actorId,
        operation: 'ISSUE',
        fingerprint: fingerprint('ISSUE', ctx.request),
        request: json(ctx.request),
        workOrderId: ctx.request.workOrderId,
        partRequestLineId: ctx.businessContext?.partRequestLineId,
        businessContext: ctx.businessContext
          ? json(ctx.businessContext)
          : Prisma.DbNull,
      },
    });
  }
  /** The remote hold stays durable after this local transaction commits or rolls back. */
  issue(
    ctx: OperationContext,
    reserve: (row: InventoryOperation) => Promise<void>,
  ) {
    return this.db.$transaction((tx) => this.issueLine(tx, ctx, reserve), {
      timeout: 15000,
      maxWait: 15000,
    });
  }
  handover(
    contexts: OperationContext[],
    reserve: (row: InventoryOperation) => Promise<void>,
    failure?: { status: number; body: Prisma.InputJsonValue },
  ) {
    return this.db.$transaction(
      async (tx) => {
        const results: InventoryOperation[] = [];
        for (const ctx of contexts) {
          results.push(
            failure
              ? await this.abortLine(tx, ctx, failure.status, failure.body)
              : await this.issueLine(tx, ctx, reserve),
          );
        }
        return results;
      },
      { timeout: 60000, maxWait: 15000 },
    );
  }
  private async issueLine(
    tx: Tx,
    ctx: OperationContext,
    reserve: (row: InventoryOperation) => Promise<void>,
  ) {
    await this.keyLock(tx, ctx.tenantId, ctx.key);
    const row = await this.existing(tx, ctx);
    if (!row) throw notFound();
    if (row.state !== 'PENDING') return row;
    await lockFulfillment(tx, ctx);
    await reserve(row);
    if (ctx.businessContext?.supportTransferId) {
      const id = ctx.businessContext.supportTransferId;
      await tx.$queryRaw`SELECT id FROM warehouse_transfers WHERE tenant_id=${ctx.tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const transfer = await tx.warehouseTransfer.findUniqueOrThrow({
        where: { id },
      });
      if (transfer.status !== 'APPROVED')
        throw conflict('TRANSFER_STATE', 'Phiếu không còn chờ xuất.');
      await this.lockStock(
        tx,
        ctx.tenantId,
        transfer.sourceWarehouseId,
        transfer.partId,
        false,
      );
      await this.holdTrace(tx, transfer, transfer.quantityApproved.negated());
      await tx.stock.update({
        where: {
          warehouseId_partId: {
            warehouseId: transfer.sourceWarehouseId,
            partId: transfer.partId,
          },
        },
        data: { quantityHeld: { decrement: transfer.quantityApproved } },
      });
      const after = await tx.warehouseTransfer.update({
        where: { id },
        data: {
          quantityShipped: transfer.quantityApproved,
          status: 'IN_TRANSIT',
          version: { increment: 1 },
          sourceConfirmedBy: ctx.executedBy ?? ctx.actorId,
        },
      });
      await requestAudit(
        tx,
        ctx.tenantId,
        ctx.executedBy ?? ctx.actorId,
        'TRANSFER',
        id,
        'SHIP_DIRECT',
        transfer,
        after,
      );
    }
    const response = await this.move(tx, { ...ctx, actorId: row.actorId });
    const committed = await tx.inventoryOperation.update({
      where: { id: row.id },
      data: { state: 'COMMITTED', response, httpStatus: 201 },
    });
    await fulfillmentOutcome(tx, { ...ctx, actorId: row.actorId }, 'COMMITTED');
    return committed;
  }
  /** Re-read under the same key lock: never release a hold for a concurrent committed issue. */
  abortIssue(
    ctx: OperationContext,
    httpStatus: number,
    response: Prisma.InputJsonValue,
  ) {
    return this.db.$transaction(
      (tx) => this.abortLine(tx, ctx, httpStatus, response),
      { maxWait: 15000 },
    );
  }
  private async abortLine(
    tx: Tx,
    ctx: OperationContext,
    httpStatus: number,
    response: Prisma.InputJsonValue,
  ) {
    await this.keyLock(tx, ctx.tenantId, ctx.key);
    const row = await this.existing(tx, ctx);
    if (!row) throw notFound();
    if (row.state !== 'PENDING') return row;
    await lockFulfillment(tx, ctx);
    const aborted = await tx.inventoryOperation.update({
      where: { id: row.id },
      data: { state: 'ABORTED', httpStatus, response },
    });
    await fulfillmentOutcome(tx, { ...ctx, actorId: row.actorId }, 'ABORTED');
    return aborted;
  }
  async settled(row: InventoryOperation, actorId = row.actorId) {
    await this.db.$transaction(async (tx) => {
      const changed = await tx.inventoryOperation.updateMany({
        where: {
          id: row.id,
          tenantId: row.tenantId,
          state: row.state,
          reservationSettledAt: null,
        },
        data: { reservationSettledAt: new Date() },
      });
      if (changed.count && row.partRequestLineId) {
        const line = await tx.partRequestLine.findFirstOrThrow({
          where: { tenantId: row.tenantId, id: row.partRequestLineId },
        });
        await requestAudit(tx, row.tenantId, actorId, 'PART_REQUEST',
          line.partRequestId, 'RESERVATION_SETTLED', null,
          { operationKey: row.key, state: row.state, originalActorId: row.actorId },
        );
      }
    });
  }
  transact(ctx: OperationContext) {
    return this.db.$transaction(
      async (tx) => {
        await this.keyLock(tx, ctx.tenantId, ctx.key);
        const existing = await this.existing(tx, ctx);
        if (existing) return existing;
        await prepareReturnReceipt(tx, ctx);
        const response = await this.move(tx, ctx);
        const committed = await tx.inventoryOperation.create({
          data: {
            tenantId: ctx.tenantId,
            key: ctx.key,
            actorId: ctx.actorId,
            operation: ctx.operation,
            fingerprint: fingerprint(ctx.operation, ctx.request),
            request: json(ctx.request),
            state: 'COMMITTED',
            response,
            httpStatus: ctx.operation === 'RETURN' ? 200 : 201,
            returnRequestId: ctx.businessContext?.returnRequestId,
            businessContext: ctx.businessContext ? json(ctx.businessContext) : Prisma.DbNull,
          },
        });
        await returnReceiptOutcome(tx, ctx);
        return committed;
      },
      { timeout: 15000, maxWait: 15000 },
    );
  }
  async previewReceipt(tenantId: string, request: WarehouseReceiptInput & { warehouseId: string }, lineErrors = new Map<number, string>()) {
    if (request.restockId) await verifyLinkedReceipt(this.db, tenantId, request);
    const { lines, warehouseId } = request;
    const positionErrors = checkReceiptPositions(lines, await receiptPositions(this.db, tenantId, warehouseId));
    for (const [index, issue] of positionErrors) if (!lineErrors.has(index)) lineErrors.set(index, issue);
    const skus = lines.flatMap(line => line.sku ? [line.sku] : []);
    const traces = lines.flatMap(line => [line.serialNumber, line.lotNumber, line.expiresOn]
      .filter((value): value is string => Boolean(value)));
    const parts = await this.db.part.findMany({
      where: { tenantId, sku: { in: skus } },
      include: {
        stocks: { where: { warehouseId }, select: { quantity: true } },
        batches: {
          where: { traceCode: { in: traces } },
          select: { warehouseId: true, traceCode: true, expiresOn: true },
        },
      },
    });
    const existingParts = new Map(parts.map(part => [part.sku, part]));
    const declaredParts = receiptDeclarations(lines, lineErrors);
    const quantities = new Map<string, Prisma.Decimal>();
    const receivedTraces = new Map<string, { expiresOn?: string }>();

    return { rows: lines.map((line, index) => {
      if (lineErrors.has(index)) return { status: 'INVALID', message: lineErrors.get(index)! };
      const identity = line.sku ? `sku:${line.sku}` : `row:${index}`;
      try {
        const existing = line.sku ? existingParts.get(line.sku) : undefined;
        const part = existing ?? {
          ...newReceiptPart(line.sku ? declaredParts.get(line.sku) ?? line : line),
          status: 'ACTIVE',
        };
        validateReceiptPart(line, { ...part, allowFractional: part.allowFractional ?? false });
        const quantity = new Prisma.Decimal(line.quantity);
        const trace = stockTrace(part, line, quantity);
        const balance = (quantities.get(identity) ?? existing?.stocks[0]?.quantity ?? new Prisma.Decimal(0)).plus(quantity);
        if (balance.gt(maxQuantity))
          throw invalid('STOCK_CAPACITY_EXCEEDED', 'Số lượng sau khi nhập vượt giới hạn tồn kho.');
        if (trace) {
          const traceKey = JSON.stringify([identity, trace]);
          const incoming = receivedTraces.get(traceKey);
          const matching = existing?.batches.filter(batch => batch.traceCode === trace);
          if (part.trackingMode === 'SERIAL' && (incoming || matching?.length))
            throw invalid('DUPLICATE_SERIAL', 'Serial đã xuất hiện trong file hoặc đã được tiếp nhận.');
          const stored = matching?.find(batch => batch.warehouseId === warehouseId);
          if ((stored && stored.expiresOn?.toISOString().slice(0, 10) !== line.expiresOn) ||
              (incoming && incoming.expiresOn !== line.expiresOn))
            throw invalid('EXPIRY_MISMATCH', 'Hạn dùng khác với lô/serial đã ghi nhận.');
          receivedTraces.set(traceKey, { expiresOn: line.expiresOn });
        }
        quantities.set(identity, balance);
        const changes = existing ? receiptChanges(existing, line) : {};
        return { status: existing ? 'EXISTING' : 'NEW', name: changes.name ?? part.name, unit: part.unit,
          ...(Object.keys(changes).length ? { changedFields: Object.keys(changes) } : {}) };
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const payload = error.getResponse() as { message: string };
        return { status: 'INVALID', message: payload.message };
      }
    }) };
  }
  receiveBatch(
    tenantId: string,
    actorId: string,
    key: string,
    request: WarehouseReceiptInput & { warehouseId: string },
  ) {
    const operation = 'RECEIVE_BATCH';
    const hash = fingerprint(operation, request);
    return this.db.$transaction(async (tx) => {
      await this.keyLock(tx, tenantId, key);
      const existing = await tx.inventoryOperation.findUnique({
        where: { tenantId_key: { tenantId, key } },
      });
      if (existing) {
        if (existing.operation !== operation || existing.fingerprint !== hash)
          throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency key belongs to a different operation or payload');
        return existing.response;
      }

      if (request.restockId) {
        // Serialize different keys for one request. Same-key retries already returned above.
        await tx.$queryRaw`SELECT id FROM restock_requests WHERE id=${request.restockId}::uuid AND tenant_id=${tenantId}::uuid AND warehouse_id=${request.warehouseId}::uuid FOR UPDATE`;
        await verifyLinkedReceipt(tx, tenantId, request);
      }
      const lines = request.lines;
      const skus = lines.map((line) => line.sku!);
      const catalog = await tx.part.findMany({ where: { tenantId, sku: { in: skus } }, select: { sku: true } });
      const known = new Set(catalog.map((part) => part.sku));
      const declarations = receiptDeclarations(lines);
      const newParts = [...declarations.values()].filter(line => !known.has(line.sku!))
        .sort((a, b) => a.sku! < b.sku! ? -1 : a.sku! > b.sku! ? 1 : 0)
        .map(line => ({ ...newReceiptPart(line), tenantId, sku: line.sku! }));
      const createdPartIds: string[] = [];
      if (newParts.length) {
        const created = await tx.part.createManyAndReturn({ data: newParts, skipDuplicates: true });
        for (const part of created) {
          createdPartIds.push(part.id);
          await this.audit(tx, tenantId, actorId, 'PART', part.id, 'CREATE', null, part);
        }
      }

      // Acquire all Part locks before the first move takes the Warehouse lock.
      // A single-line writer holding a later Part cannot deadlock against the batch.
      await tx.$queryRaw`SELECT id FROM parts WHERE tenant_id = ${tenantId}::uuid
        AND sku IN (${Prisma.join(skus)}) ORDER BY id FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM warehouses WHERE tenant_id = ${tenantId}::uuid
        AND id = ${request.warehouseId}::uuid FOR UPDATE`;
      const occupied = await receiptPositions(tx, tenantId, request.warehouseId);
      const issue = checkReceiptPositions(lines, occupied).entries().next().value;
      if (issue) throw conflict('RECEIPT_POSITION_INVALID', `Dòng ${issue[0] + 1}: ${issue[1]}`);
      const parts = await tx.part.findMany({ where: { tenantId, sku: { in: skus } } });
      const bySku = new Map(parts.map((part) => [part.sku, part]));
      const updatedPartIds: string[] = [];
      const movements: Prisma.InputJsonValue[] = [];
      for (const part of parts) {
        const changes = receiptChanges(part, declarations.get(part.sku)!);
        if (!Object.keys(changes).length) continue;
        const priceChanged = changes.standardPrice !== undefined || changes.costPrice !== undefined;
        const updated = await tx.part.update({
          where: { tenantId, id: part.id },
          data: { ...changes, ...(priceChanged ? { pricingVersion: { increment: 1 } } : {}) },
        });
        await this.audit(tx, tenantId, actorId, 'PART', part.id, 'UPDATE', part, {
          ...updated, receiptReference: request.documentReference, receivedOn: request.receivedOn,
        });
        updatedPartIds.push(part.id);
        bySku.set(part.sku, updated);
      }
      for (const line of lines) {
        const part = bySku.get(line.sku!);
        if (!part) throw invalid('INACTIVE_INVENTORY', 'Phụ tùng không còn hoạt động.');
        validateReceiptPart(line, part);
        movements.push(await this.move(tx, {
          tenantId, actorId, key, operation: 'RECEIVE',
          request: {
            warehouseId: request.warehouseId,
            partId: part.id,
            quantity: line.quantity,
            note: request.note,
            documentReference: request.documentReference,
            lotNumber:line.lotNumber,serialNumber:line.serialNumber,expiresOn:line.expiresOn,receivedOn: request.receivedOn, shelf: line.shelf, level: line.level, bin: line.bin,
          },
        }));
      }
      // Invalidate completion forms opened before the receipt.
      if (request.restockId) await tx.restockRequest.update({
        where:{tenantId,id:request.restockId},data:{version:{increment:1}},
      });
      const response = { count: movements.length, receivedOn: request.receivedOn, createdPartIds, updatedPartIds, movements };
      await tx.inventoryOperation.create({
        data: {
          tenantId, actorId, key, operation, fingerprint: hash, restockId: request.restockId,
          request: json(request), state: 'COMMITTED', response, httpStatus: 201,
        },
      });
      return response;
    }, { timeout: 15000, maxWait: 15000 });
  }
  async holdTrace(tx:Tx, row:{tenantId:string;sourceWarehouseId:string;partId:string;lotNumber:string|null;serialNumber:string|null;expiresOn:Date|null}, amount:Prisma.Decimal) {
    const part=await tx.part.findFirstOrThrow({where:{tenantId:row.tenantId,id:row.partId}});
    if(part.trackingMode==='NONE'&&!part.trackExpiry)return;
    const traceCode=part.trackingMode==='SERIAL'?row.serialNumber:part.trackingMode==='LOT'?row.lotNumber:row.expiresOn?.toISOString().slice(0,10);
    if(!traceCode)throw invalid('TRACE_REQUIRED','Chọn lô/serial/hạn dùng khi xin hỗ trợ.');
    const batch=await tx.stockBatch.findUnique({where:{warehouseId_partId_traceCode:{warehouseId:row.sourceWarehouseId,partId:row.partId,traceCode}}});
    if(!batch||batch.quantityHeld.plus(amount).lt(0)||batch.quantityHeld.plus(amount).gt(batch.quantity))throw conflict('INSUFFICIENT_BATCH','Lô/serial không đủ hàng có thể giữ.');
    if(amount.gt(0)&&batch.expiresOn&&batch.expiresOn.toISOString().slice(0,10)<new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}))throw conflict('EXPIRED_PART','Không được giữ hàng hết hạn.');
    await tx.stockBatch.update({where:{id:batch.id},data:{quantityHeld:{increment:amount}}});
  }
  async lockStock(
    tx: Tx,
    tenantId: string,
    warehouseId: string,
    partId: string,
    allowInactive: boolean,
  ) {
    // All stock writers use Part -> Warehouse -> Stock -> Usage; status changes
    // take the same catalog row locks, so an INACTIVE transition cannot race a write.
    await tx.$queryRaw`SELECT id FROM parts WHERE tenant_id = ${tenantId}::uuid AND id = ${partId}::uuid FOR UPDATE`;
    const part = await tx.part.findFirst({ where: { tenantId, id: partId } });
    if (!part)
      throw invalid('INVALID_PART', 'Part is missing or outside tenant');
    await tx.$queryRaw`SELECT id FROM warehouses WHERE tenant_id = ${tenantId}::uuid AND id = ${warehouseId}::uuid FOR UPDATE`;
    const warehouse = await tx.warehouse.findFirst({
      where: { tenantId, id: warehouseId },
    });
    if (!warehouse)
      throw invalid(
        'INVALID_WAREHOUSE',
        'Warehouse is missing or outside tenant',
      );
    if (
      !allowInactive &&
      (part.status !== 'ACTIVE' || warehouse.status !== 'ACTIVE')
    )
      throw invalid(
        'INACTIVE_INVENTORY',
        'Part and warehouse must be ACTIVE for new stock operations',
      );
    const stock = await tx.stock.upsert({
      where: { warehouseId_partId: { warehouseId, partId } },
      create: { tenantId, warehouseId, partId },
      update: {},
    });
    await tx.$queryRaw`SELECT id FROM stocks WHERE id = ${stock.id}::uuid FOR UPDATE`;
    const locked = await tx.stock.findUniqueOrThrow({
      where: { id: stock.id },
    });
    return { part, warehouse, stock: locked };
  }
  private assertQuantity(
    part: { allowFractional: boolean },
    quantity: Prisma.Decimal,
  ) {
    if (!part.allowFractional && !quantity.isInteger())
      throw invalid(
        'WHOLE_QUANTITY_REQUIRED',
        'This part requires a whole quantity',
      );
  }
  private async saveStock(
    tx: Tx,
    stock: {
      id: string;
      tenantId: string;
      warehouseId: string;
      partId: string;
      quantity: Prisma.Decimal;
      minQuantity: Prisma.Decimal;
      lowStockAlertedAt: Date | null;
    },
    sku: string,
    quantity: Prisma.Decimal,
    minimum = stock.minQuantity,
  ) {
    const held = await tx.stock.findUniqueOrThrow({ where: { id: stock.id }, select: { quantityHeld: true } });
    if (quantity.lt(held.quantityHeld)) throw conflict('STOCK_RESERVED', 'Số lượng đã được giữ cho yêu cầu hỗ trợ khác.');
    if (quantity.lt(0))
      throw conflict('INSUFFICIENT_STOCK', 'Insufficient stock');
    if (quantity.gt(maxQuantity))
      throw conflict(
        'STOCK_CAPACITY_EXCEEDED',
        'Stock exceeds NUMERIC(12,2) capacity',
      );
    const policy = lowStockPolicy(
      quantity,
      minimum,
      stock.lowStockAlertedAt !== null,
    );
    if (policy.emit) {
      const warehouse = await tx.warehouse.findFirst({
        where: { tenantId: stock.tenantId, id: stock.warehouseId },
      });
      await enqueueEvent(tx, Events.LowStockDetected, {
        tenantId: stock.tenantId,
        aggregateId: stock.id,
        correlationId: getCorrelationId(),
        payload: {
          stockId: stock.id,
          branchId: warehouse?.branchId ?? null,
          partId: stock.partId,
          partSku: sku,
          warehouseId: stock.warehouseId,
          quantity: quantity.toFixed(2),
          minQuantity: minimum.toFixed(2),
        },
      });
    }
    return tx.stock.update({
      where: { id: stock.id },
      data: {
        quantity,
        minQuantity: minimum,
        lowStockAlertedAt: policy.emit
          ? new Date()
          : policy.clear
            ? null
            : stock.lowStockAlertedAt,
      },
    });
  }
  async move(
    tx: Tx,
    ctx: OperationContext,
  ): Promise<Prisma.InputJsonValue> {
    const r = {...ctx.request};
    const { part, warehouse, stock } = await this.lockStock(
      tx,
      ctx.tenantId,
      r.warehouseId,
      r.partId,
      ctx.operation === 'RETURN' ||
        (ctx.operation === 'INSPECT' && r.disposition === 'SCRAP'),
    );
    // Recheck under the warehouse lock in case another receipt took this slot.
    if (ctx.operation === 'RECEIVE' && r.transferId) {
      const message = await occupiedPosition(tx, ctx.tenantId, r.warehouseId, r);
      if (message) throw conflict('POSITION_OCCUPIED', message);
    }
    if (ctx.operation === 'RECEIVE' && r.receivedOn && (!stock.lastReceivedOn || r.receivedOn > stock.lastReceivedOn.toISOString().slice(0,10)))
      await tx.stock.update({ where: { id: stock.id }, data: { lastReceivedOn: new Date(r.receivedOn) } });
    const quantity = new Prisma.Decimal(r.quantity);
    if (quantity.lte(0))
      throw invalid(
        'QUANTITY_MUST_BE_POSITIVE',
        'Movement quantity must be positive',
      );
    this.assertQuantity(part, quantity);
    const type =
      ctx.operation === 'ADJUST'
        ? r.direction!
        : ctx.operation === 'INSPECT'
          ? r.disposition!
          : ctx.operation;
    if (
      ctx.operation === 'RETURN' &&
      !['GOOD', 'DAMAGED', 'PENDING_INSPECTION'].includes(r.condition ?? '')
    )
      throw invalid(
        'RETURN_CONDITION_REQUIRED',
        'Record the returned component condition',
      );
    if (ctx.operation === 'INSPECT' && !r.relatedTransactionId)
      throw invalid(
        'QUARANTINE_SOURCE_REQUIRED',
        'Inspection must identify the original return',
      );
    if (r.relatedTransactionId) {
      const original = await tx.stockTransaction.findFirst({
        where: {
          tenantId: ctx.tenantId,
          id: r.relatedTransactionId,
          partId: r.partId,
          warehouseId: r.warehouseId,
        },
      });
      if (!original)
        throw invalid(
          'INVALID_RELATED_TRANSACTION',
          'Related transaction must belong to this part and warehouse',
        );
      if (ctx.operation === 'INSPECT') {
        if (
          original.type !== 'RETURN' ||
          !['DAMAGED', 'PENDING_INSPECTION'].includes(
            original.returnCondition ?? '',
          )
        )
          throw invalid(
            'INVALID_QUARANTINE_SOURCE',
            'Inspection must refer to a quarantined return',
          );
      } else if (r.reasonCode === 'CORRECTION') {
        if (
          !['RECEIVE', 'ADJUST_IN', 'ADJUST_OUT'].includes(original.type) ||
          original.reasonCode === 'CORRECTION' ||
          (original.type === 'ADJUST_OUT') === (type === 'ADJUST_OUT')
        )
          throw invalid(
            'INVALID_CORRECTION',
            'Correction requires an opposite-direction receipt or adjustment; correct issue/return through their own workflow',
          );
      }
      const previous = await tx.stockTransaction.aggregate({
        where: { tenantId: ctx.tenantId, relatedTransactionId: original.id },
        _sum: { quantity: true },
      });
      if (
        (previous._sum.quantity ?? new Prisma.Decimal(0))
          .plus(quantity)
          .gt(original.quantity)
      )
        throw conflict(
          'EXCESS_DISPOSITION',
          'Processed quantity exceeds the original transaction',
        );
    }
    let usage;
    if (ctx.operation === 'RETURN') {
      await tx.$queryRaw`SELECT id FROM work_order_parts WHERE tenant_id = ${ctx.tenantId}::uuid AND id = ${r.workOrderPartId}::uuid FOR UPDATE`;
      usage = await tx.workOrderPart.findFirst({
        where: { tenantId: ctx.tenantId, id: r.workOrderPartId },
      });
      if (
        !usage ||
        usage.partId !== r.partId ||
        usage.warehouseId !== r.warehouseId ||
        usage.workOrderId !== r.workOrderId
      )
        throw notFound();
      await this.requireSupportContext(tx, ctx, usage.id);
      if (
        usage.quantityReturned
          .plus(usage.quantityLost)
          .plus(usage.quantityConfirmedUsed)
          .plus(quantity)
          .gt(usage.quantityUsed)
      )
        throw conflict(
          'EXCESS_RETURN',
          'Return exceeds the unreturned issued quantity',
        );
    }
    if(ctx.operation==='RETURN' && usage) {
      const original=await tx.stockTransaction.findUniqueOrThrow({where:{id:usage.stockTransactionId}});
      r.lotNumber=original.lotNumber??undefined;r.serialNumber=original.serialNumber??undefined;r.expiresOn=original.expiresOn?.toISOString().slice(0,10);
    }
    if(ctx.operation==='INSPECT' && r.relatedTransactionId) {
      const original=await tx.stockTransaction.findUniqueOrThrow({where:{id:r.relatedTransactionId}});
      r.lotNumber=original.lotNumber??undefined;r.serialNumber=original.serialNumber??undefined;r.expiresOn=original.expiresOn?.toISOString().slice(0,10);
    }
    const trace = stockTrace(part, r, quantity);
    if (trace) {
      if((type==='ISSUE'||(type==='ADJUST_OUT'&&!['LOSS','DAMAGE','COUNT_VARIANCE','CORRECTION'].includes(r.reasonCode??''))) && r.expiresOn && r.expiresOn<new Date().toLocaleDateString('en-CA',{timeZone:'Asia/Ho_Chi_Minh'}))throw conflict('EXPIRED_PART','Hàng đã hết hạn, không được cấp.');
      if(type==='RECEIVE'&&part.trackingMode==='SERIAL'&&!r.transferId && await tx.stockBatch.count({where:{tenantId:ctx.tenantId,partId:part.id,traceCode:trace}}))throw conflict('DUPLICATE_SERIAL','Serial đã được tiếp nhận; dùng luồng trả/chuyển kho.');
      const batch=await tx.stockBatch.upsert({where:{warehouseId_partId_traceCode:{warehouseId:r.warehouseId,partId:r.partId,traceCode:trace}},create:{tenantId:ctx.tenantId,warehouseId:r.warehouseId,partId:r.partId,traceCode:trace,expiresOn:r.expiresOn?new Date(r.expiresOn):null},update:{}});
      if(batch.expiresOn?.toISOString().slice(0,10)!==r.expiresOn)throw conflict('EXPIRY_MISMATCH','Hạn dùng khác với lô/serial đã lưu.');
      const quarantined=type==='RETURN'&&r.condition!=='GOOD';
      const good=type==='ISSUE'||type==='ADJUST_OUT'?batch.quantity.minus(quantity):quarantined||type==='SCRAP'?batch.quantity:batch.quantity.plus(quantity);
      const quarantine=quarantined?batch.quarantine.plus(quantity):type==='SCRAP'||type==='RELEASE'?batch.quarantine.minus(quantity):batch.quarantine;
      if(good.lt(batch.quantityHeld)||quarantine.lt(0))throw conflict('INSUFFICIENT_BATCH','Lô/serial không đủ số lượng.');
      await tx.stockBatch.update({where:{id:batch.id},data:{quantity:good,quarantine}});
    }
    const quarantinedReturn = type === 'RETURN' && r.condition !== 'GOOD';
    const after =
      type === 'ISSUE' || type === 'ADJUST_OUT'
        ? stock.quantity.minus(quantity)
        : quarantinedReturn || type === 'SCRAP'
          ? stock.quantity
          : stock.quantity.plus(quantity);
    const quarantineAfter = quarantinedReturn
      ? stock.quantityQuarantined.plus(quantity)
      : type === 'RELEASE' || type === 'SCRAP'
        ? stock.quantityQuarantined.minus(quantity)
        : stock.quantityQuarantined;
    if (quarantineAfter.lt(0) || quarantineAfter.gt(maxQuantity))
      throw conflict(
        'INVALID_QUARANTINE_BALANCE',
        'Quarantine balance is outside capacity',
      );
    await this.saveStock(tx, stock, part.sku, after);
    await tx.stock.update({
      where: { id: stock.id },
      data: { quantityQuarantined: quarantineAfter },
    });
    const partSnapshot = snapshotPart(part);
    const warehouseSnapshot = {
      code: warehouse.code,
      name: warehouse.name,
      branchId: warehouse.branchId,
    };
    const positionChanges = await movePositions(tx, {
      tenantId: ctx.tenantId, stockId: stock.id, traceCode: trace ?? '',
      shelf: r.shelf, level: r.level, bin: r.bin,
      goodDelta: after.minus(stock.quantity),
      quarantineDelta: quarantineAfter.minus(stock.quantityQuarantined),
    });
    const ledger = await tx.stockTransaction.create({
      data: {
        positionChanges,
        tenantId: ctx.tenantId,
        warehouseId: r.warehouseId,
        partId: r.partId,
        type,
        quantity,
        lotNumber:r.lotNumber,serialNumber:r.serialNumber,expiresOn:r.expiresOn?new Date(r.expiresOn):undefined,
        transferId: r.transferId,
        referenceType: r.transferId ? 'WAREHOUSE_TRANSFER' : r.workOrderId ? 'WORK_ORDER' : null,
        referenceId: r.transferId ?? r.workOrderId ?? null,
        workOrderPartId: usage?.id ?? null,
        note: r.note ?? null,
        createdBy: ctx.actorId,
        balanceBefore: stock.quantity,
        balanceAfter: after,
        quarantineBefore: stock.quantityQuarantined,
        quarantineAfter,
        reasonCode: r.reasonCode,
        documentReference: r.documentReference,
        receivedOn: r.receivedOn ? new Date(r.receivedOn) : undefined,
        shelf: r.shelf, level: r.level, bin: r.bin,
        relatedTransactionId: r.relatedTransactionId,
        returnCondition: type === 'RETURN' ? r.condition : null,
        partSnapshot,
        warehouseSnapshot,
      },
    });
    if (ctx.operation === 'ISSUE') {
      return json(
        await tx.workOrderPart.create({
          data: {
            tenantId: ctx.tenantId,
            workOrderId: r.workOrderId!,
            partId: r.partId,
            warehouseId: r.warehouseId,
            stockTransactionId: ledger.id,
            quantityUsed: quantity,
            unitCost:
              r.unitCost === undefined ? null : new Prisma.Decimal(r.unitCost),
            unitCostCurrency: r.unitCostCurrency,
            recordedBy: ctx.actorId,
            custodianUserId: ctx.businessContext?.custodianUserId,
            handoverReference: ctx.businessContext?.handoverReference,
            partSnapshot,
            warehouseSnapshot,
          },
        }),
      );
    }
    if (usage)
      return json(
        await tx.workOrderPart.update({
          where: { id: usage.id },
          data: { quantityReturned: usage.quantityReturned.plus(quantity) },
        }),
      );
    return json(ledger);
  }
}
