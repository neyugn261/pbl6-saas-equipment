import {
  BadRequestException,
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Events, enqueueEvent } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import {
  MAX_PRICED_PARTS,
  type CatalogPart,
  type InventoryClient,
} from '../inventory/inventory-client';
import type { CostEstimateItemDto } from './dto';

type Tx = Prisma.TransactionClient;

/** Row values for `cost_estimate_items`, ready for a nested `create`. */
export interface EstimateItemValues {
  itemType: string;
  description: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  partId: string | null;
  partSku: string | null;
  partUnit: string | null;
  catalogPricingVersion: number | null;
}

interface StoredPartLine {
  id: string;
  itemType: string;
  description: string;
  quantity: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  partId: string | null;
  partSku: string | null;
  catalogPricingVersion: number | null;
}

export const ESTIMATE_PART_CURRENCY = 'VND';

function unprocessable(code: string, message: string, details?: unknown) {
  return new UnprocessableEntityException({ code, message, details });
}

function partDescription(part: CatalogPart): string {
  return `${part.sku} · ${part.name}`.slice(0, 255);
}

function catalogueById(parts: CatalogPart[]): Map<string, CatalogPart> {
  return new Map(parts.map((part) => [part.id.toLowerCase(), part]));
}

/**
 * Validates the line shape that does not need the catalogue and returns the
 * distinct Part ids to price. PART lines must reference a catalogue Part
 * (ADR 0029); other line types must not.
 */
export function estimatePartIds(items: CostEstimateItemDto[]): string[] {
  const ids: string[] = [];
  for (const [index, item] of items.entries()) {
    if (item.itemType !== 'PART') {
      if (item.partId)
        throw new BadRequestException({
          code: 'ESTIMATE_PART_ONLY_FOR_PART_LINES',
          message: 'Chỉ dòng phụ tùng mới được gắn mã phụ tùng.',
          details: { index },
        });
      if (!item.description?.trim())
        throw new BadRequestException({
          code: 'ESTIMATE_DESCRIPTION_REQUIRED',
          message: 'Nhập mô tả cho dòng chi phí.',
          details: { index },
        });
      if (item.unitPrice === undefined)
        throw new BadRequestException({
          code: 'INVALID_ESTIMATE_UNIT_PRICE',
          message: 'Unit price must fit NUMERIC(14,2)',
          details: { index },
        });
      continue;
    }
    if (!item.partId)
      throw unprocessable(
        'ESTIMATE_PART_REQUIRED',
        'Dòng phụ tùng phải chọn từ danh mục kho. Vật tư ngoài danh mục dùng loại "Khác".',
        { index },
      );
    const id = item.partId.toLowerCase();
    if (ids.includes(id))
      throw unprocessable(
        'ESTIMATE_PART_DUPLICATE',
        'Mỗi phụ tùng chỉ xuất hiện một dòng; hãy gộp số lượng.',
        { index, partId: id },
      );
    ids.push(id);
  }
  if (ids.length > MAX_PRICED_PARTS)
    throw unprocessable(
      'ESTIMATE_TOO_MANY_PARTS',
      `Một báo giá có tối đa ${MAX_PRICED_PARTS} dòng phụ tùng.`,
    );
  return ids;
}

/**
 * Prices estimate lines. PART lines always use the catalogue standard price
 * at this moment; the caller cannot choose another price. A supplied
 * `unitPrice` on a PART line must equal that price, which rejects a save made
 * from a stale picker instead of silently changing the amount.
 */
export async function priceEstimateItems(
  items: CostEstimateItemDto[],
  currency: string,
  inventory: InventoryClient,
  accessToken: string,
): Promise<EstimateItemValues[]> {
  const ids = estimatePartIds(items);
  if (ids.length && currency !== ESTIMATE_PART_CURRENCY)
    throw unprocessable(
      'ESTIMATE_CURRENCY_MISMATCH',
      'Báo giá có phụ tùng phải dùng VND theo giá chuẩn của kho.',
    );
  const catalogue = catalogueById(
    ids.length ? await inventory.getParts(ids, accessToken) : [],
  );
  return items.map((item, index) => {
    const quantity = new Prisma.Decimal(item.quantity);
    if (item.itemType !== 'PART')
      return {
        itemType: item.itemType,
        description: item.description!.trim(),
        quantity,
        unitPrice: new Prisma.Decimal(item.unitPrice!),
        partId: null,
        partSku: null,
        partUnit: null,
        catalogPricingVersion: null,
      };
    const id = item.partId!.toLowerCase();
    const part = catalogue.get(id);
    if (!part)
      throw unprocessable(
        'ESTIMATE_PART_NOT_FOUND',
        'Không tìm thấy phụ tùng trong danh mục kho.',
        { index, partId: id },
      );
    if (part.status !== 'ACTIVE')
      throw unprocessable(
        'ESTIMATE_PART_INACTIVE',
        `Phụ tùng ${part.sku} đã ngừng sử dụng.`,
        { index, partId: id },
      );
    if (part.standardPrice === null || part.currency !== ESTIMATE_PART_CURRENCY)
      throw unprocessable(
        'ESTIMATE_PART_PRICE_MISSING',
        `Phụ tùng ${part.sku} chưa có giá chuẩn. Liên hệ kho cập nhật giá trước khi báo giá.`,
        { index, partId: id },
      );
    if (!part.allowFractional && !quantity.isInteger())
      throw unprocessable(
        'ESTIMATE_PART_FRACTIONAL_QUANTITY',
        `Phụ tùng ${part.sku} tính theo ${part.unit}, số lượng phải là số nguyên.`,
        { index, partId: id },
      );
    const standardPrice = new Prisma.Decimal(part.standardPrice);
    if (
      item.unitPrice !== undefined &&
      !new Prisma.Decimal(item.unitPrice).equals(standardPrice)
    )
      throw new ConflictException({
        code: 'ESTIMATE_PART_PRICE_CHANGED',
        message: 'Giá chuẩn của phụ tùng đã thay đổi. Tải lại giá rồi lưu lại.',
        details: [
          {
            partId: id,
            sku: part.sku,
            estimatePrice: new Prisma.Decimal(item.unitPrice).toFixed(2),
            catalogPrice: standardPrice.toFixed(2),
          },
        ],
      });
    return {
      itemType: 'PART',
      description: partDescription(part),
      quantity,
      unitPrice: standardPrice,
      partId: id,
      partSku: part.sku,
      partUnit: part.unit,
      catalogPricingVersion: part.pricingVersion,
    };
  });
}

/** Catalogue rows for the linked PART lines of a stored estimate. */
export async function loadEstimateCatalogue(
  items: StoredPartLine[],
  inventory: InventoryClient,
  accessToken: string,
): Promise<Map<string, CatalogPart>> {
  const ids = [
    ...new Set(
      items.flatMap((item) => (item.partId ? [item.partId.toLowerCase()] : [])),
    ),
  ];
  return catalogueById(
    ids.length ? await inventory.getParts(ids, accessToken) : [],
  );
}

/**
 * A draft may only be sent while every PART line still carries the current
 * standard price, and legacy free-text PART lines must be re-selected.
 */
export function assertEstimatePricesCurrent(
  items: StoredPartLine[],
  catalogue: Map<string, CatalogPart>,
): void {
  const changed: unknown[] = [];
  for (const item of items) {
    if (item.itemType !== 'PART') continue;
    if (!item.partId)
      throw unprocessable(
        'ESTIMATE_PART_REQUIRED',
        'Báo giá còn dòng phụ tùng chưa chọn từ danh mục kho. Chọn lại phụ tùng hoặc đổi sang loại "Khác".',
        { lineId: item.id },
      );
    const part = catalogue.get(item.partId.toLowerCase());
    if (!part)
      throw unprocessable(
        'ESTIMATE_PART_NOT_FOUND',
        'Không tìm thấy phụ tùng trong danh mục kho.',
        { lineId: item.id, partId: item.partId },
      );
    if (part.status !== 'ACTIVE')
      throw unprocessable(
        'ESTIMATE_PART_INACTIVE',
        `Phụ tùng ${part.sku} đã ngừng sử dụng.`,
        { lineId: item.id, partId: item.partId },
      );
    // pricingVersion also moves on cost-only edits, so compare the price itself.
    if (
      part.standardPrice === null ||
      !new Prisma.Decimal(part.standardPrice).equals(item.unitPrice)
    )
      changed.push({
        lineId: item.id,
        partId: item.partId,
        sku: part.sku,
        estimatePrice: item.unitPrice.toFixed(2),
        catalogPrice:
          part.standardPrice === null
            ? null
            : new Prisma.Decimal(part.standardPrice).toFixed(2),
      });
  }
  if (changed.length)
    throw new ConflictException({
      code: 'ESTIMATE_PART_PRICE_CHANGED',
      message:
        'Giá chuẩn của một số phụ tùng đã thay đổi. Cập nhật giá trong bản nháp rồi gửi lại.',
      details: changed,
    });
}

/**
 * Publishes the approved PART lines (CostEstimatePartsSnapshot.v1) in the
 * approval transaction. The caller must already have locked the request row.
 */
export async function enqueueApprovedEstimateParts(
  tx: Tx,
  request: { id: string; tenantId: string },
  estimate: {
    id: string;
    revisionNo: number;
    currency: string;
    items: StoredPartLine[];
  },
): Promise<void> {
  if (estimate.currency.trim() !== ESTIMATE_PART_CURRENCY) return;
  const updated = await tx.serviceRequest.update({
    where: { id: request.id },
    data: {
      estimatePartsVersion: { increment: 1 },
      estimatePartsEstimateId: estimate.id,
    },
    select: { estimatePartsVersion: true },
  });
  await enqueueEvent(tx, Events.CostEstimatePartsSnapshot, {
    tenantId: request.tenantId,
    aggregateId: request.id,
    correlationId: getCorrelationId(),
    payload: {
      serviceRequestId: request.id,
      estimateId: estimate.id,
      estimateRevision: estimate.revisionNo,
      sourceVersion: updated.estimatePartsVersion,
      status: 'APPROVED',
      currency: ESTIMATE_PART_CURRENCY,
      lines: estimate.items
        .filter((item) => item.itemType === 'PART' && item.partId)
        .map((item) => ({
          lineId: item.id,
          partId: item.partId!,
          description: item.description,
          quantity: item.quantity.toFixed(2),
          unitPrice: item.unitPrice.toFixed(2),
        })),
    },
  });
}

/**
 * Withdraws previously published approved parts, e.g. when the request is
 * cancelled or reopened for a new estimate. No-op when nothing is active.
 */
export async function enqueueWithdrawnEstimateParts(
  tx: Tx,
  request: { id: string; tenantId: string },
): Promise<void> {
  const [row] = await tx.$queryRaw<
    Array<{ estimate_parts_estimate_id: string | null }>
  >`SELECT estimate_parts_estimate_id FROM service_requests
    WHERE id = ${request.id}::uuid AND tenant_id = ${request.tenantId}::uuid
    FOR UPDATE`;
  const estimateId = row?.estimate_parts_estimate_id;
  if (!estimateId) return;
  const estimate = await tx.costEstimate.findFirstOrThrow({
    where: { id: estimateId, tenantId: request.tenantId },
    select: { id: true, revisionNo: true },
  });
  const updated = await tx.serviceRequest.update({
    where: { id: request.id },
    data: {
      estimatePartsVersion: { increment: 1 },
      estimatePartsEstimateId: null,
    },
    select: { estimatePartsVersion: true },
  });
  await enqueueEvent(tx, Events.CostEstimatePartsSnapshot, {
    tenantId: request.tenantId,
    aggregateId: request.id,
    correlationId: getCorrelationId(),
    payload: {
      serviceRequestId: request.id,
      estimateId: estimate.id,
      estimateRevision: estimate.revisionNo,
      sourceVersion: updated.estimatePartsVersion,
      status: 'WITHDRAWN',
      currency: ESTIMATE_PART_CURRENCY,
      lines: [],
    },
  });
}
