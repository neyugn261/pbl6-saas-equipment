import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  assertBranchAccess,
  requireTenantId,
  type Principal,
} from '@pbl6/auth';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { assignedWarehouseId } from '../warehouse/warehouse-scope';
import { ReferencesClient } from './references.client';
import {
  invalid,
  notFound,
  conflict,
  json,
  decimal,
  inventoryUnit,
  assertFractionalUnit,
} from './policy';
import { Draft, RestockAction } from './restock.dto';
import { reconcile, validateCompletion } from './restock-policy';
import type { PartInput } from './dto';

const detail = {
  lines: { orderBy: { id: 'asc' } },
  history: { orderBy: { createdAt: 'asc' } },
  receipts: {
    select: { id: true, actorId: true, createdAt: true, request: true },
    orderBy: { createdAt: 'asc' },
  },
} as const;
const transitions: Record<
  string,
  { from: string[]; to: string; admin: boolean }
> = {
  submit: { from: ['DRAFT', 'RETURNED'], to: 'SUBMITTED', admin: false },
  withdraw: { from: ['SUBMITTED'], to: 'DRAFT', admin: false },
  cancel: { from: ['DRAFT', 'RETURNED'], to: 'CANCELLED', admin: false },
  approve: { from: ['SUBMITTED'], to: 'WAITING', admin: true },
  reject: { from: ['SUBMITTED'], to: 'REJECTED', admin: true },
  return: { from: ['SUBMITTED'], to: 'RETURNED', admin: true },
  complete: { from: ['WAITING'], to: 'COMPLETED', admin: false },
};
function checkQuantity(value: Prisma.Decimal, part: PartInput) {
  if (
    !value.isInteger() &&
    (!part.allowFractional || part.trackingMode === 'SERIAL')
  )
    throw invalid('INVALID_QUANTITY', part.name + ' cần số lượng nguyên.');
}
function normalized(s: string) {
  return s.trim().replace(/\s+/g, ' ');
}
const stale = () =>
  conflict('RESTOCK_CHANGED', 'Phiếu đã thay đổi. Vui lòng tải lại.');
type Tx = Prisma.TransactionClient;
@Injectable()
export class RestockService {
  constructor(
    private db: PrismaService,
    private refs: ReferencesClient,
  ) {}
  private async scope(p: Principal, warehouseId: string, admin?: boolean) {
    const tenantId = requireTenantId(p);
    const isAdmin = p.roles.includes('TENANT_ADMIN');
    if (
      p.userType !== 'TENANT_STAFF' ||
      (admin !== undefined && admin !== isAdmin) ||
      (!isAdmin &&
        (!p.roles.includes('INVENTORY_STAFF') ||
          assignedWarehouseId(p) !== warehouseId))
    )
      throw new ForbiddenException();
    const warehouse = await this.db.warehouse.findFirst({
      where: { tenantId, id: warehouseId },
    });
    if (!warehouse) throw notFound();
    assertBranchAccess(p, warehouse.branchId);
    if (admin !== undefined && warehouse.status !== 'ACTIVE')
      throw invalid('INACTIVE_WAREHOUSE', 'Kho đã ngừng hoạt động.');
    return { tenantId, warehouseId };
  }
  async pending(p: Principal) {
    if (p.userType !== 'TENANT_STAFF' || !p.roles.includes('TENANT_ADMIN'))
      throw new ForbiddenException();
    const rows = await this.db.restockRequest.findMany({
      where: { tenantId: requireTenantId(p), status: 'SUBMITTED' },
      select: {
        code: true,
        warehouseId: true,
        warehouse: { select: { name: true, branchId: true } },
      },
      orderBy: { updatedAt: 'asc' },
    });
    for (const r of rows) assertBranchAccess(p, r.warehouse.branchId);
    return rows;
  }
  async list(p: Principal, w: string) {
    const where = await this.scope(p, w);
    const rows = await this.db.restockRequest.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: detail,
    });
    return rows.map((row) => ({
      ...row,
      ...reconcile(row.lines, row.receipts),
    }));
  }
  async open(p: Principal, w: string) {
    const scope = await this.scope(p, w);
    const rows = await this.db.restockRequest.findMany({
      where: {
        ...scope,
        status: { in: ['DRAFT', 'SUBMITTED', 'RETURNED', 'WAITING'] },
      },
      select: {
        id: true,
        code: true,
        status: true,
        lines: true,
        receipts: detail.receipts,
      },
      orderBy: { updatedAt: 'desc' },
    });
    return rows.map(({ id, code, status, lines, receipts }) => ({
      id,
      code,
      status,
      lines: reconcile(lines, receipts).lines.map(
        ({ partId, approved, difference }) => ({
          partId,
          approved,
          difference,
        }),
      ),
    }));
  }
  async options(p: Principal, w: string) {
    const { tenantId } = await this.scope(p, w, false);
    const [groups, positions] = await Promise.all([
      this.db.part.findMany({
        where: { tenantId, groupName: { not: null } },
        select: { groupName: true },
        distinct: ['groupName'],
      }),
      this.db.stockPosition.findMany({
        where: {
          tenantId,
          stock: { warehouseId: w },
          quantity: { gt: 0 },
          shelf: { not: '' },
          level: { not: '' },
        },
        select: {
          shelf: true,
          level: true,
          bin: true,
          stock: { select: { part: { select: { sku: true } } } },
        },
        distinct: ['stockId', 'shelf', 'level', 'bin'],
      }),
    ]);
    return {
      groups: groups.map((g) => g.groupName).filter(Boolean),
      positions: positions.map(({ stock, ...pos }) => ({
        ...pos,
        sku: stock.part.sku,
      })),
    };
  }
  private async lock(
    tx: Tx,
    where: { tenantId: string; warehouseId: string },
    id: string,
    version?: number,
  ) {
    await tx.$queryRaw`SELECT id FROM restock_requests WHERE id=${id}::uuid AND tenant_id=${where.tenantId}::uuid AND warehouse_id=${where.warehouseId}::uuid FOR UPDATE`;
    const row = await tx.restockRequest.findFirst({
      where: { ...where, id },
      include: detail,
    });
    if (!row) throw notFound();
    if (row.version !== version) throw stale();
    return row;
  }
  async draft(p: Principal, w: string, d: Draft) {
    const where = await this.scope(p, w, false);
    const { tenantId } = where;
    const models = new Set(
      d.lines.flatMap((l) => l.part?.compatibleModels ?? []),
    );
    if (models.size) {
      const allowed = new Set(
        (await this.refs.modelCatalog(p)).map((m) => m.id),
      );
      if ([...models].some((id) => !allowed.has(id)))
        throw invalid('INVALID_MODEL', 'Model không thuộc doanh nghiệp.');
    }
    return this.db.$transaction(async (tx) => {
      if (d.id) {
        const current = await this.lock(tx, where, d.id, d.version);
        if (!['DRAFT', 'RETURNED'].includes(current.status)) throw stale();
      }
      const ids = d.lines.flatMap((l) => (l.partId ? [l.partId] : []));
      const parts = await tx.part.findMany({
        where: { tenantId, id: { in: ids }, status: 'ACTIVE' },
      });
      if (parts.length !== ids.length)
        throw invalid('INVALID_PART', 'Mã trùng, thiếu hoặc ngừng hoạt động.');
      const names = new Set<string>();
      const lines = d.lines.map((l) => {
        const existing = parts.find((x) => x.id === l.partId);
        if (Boolean(existing) === Boolean(l.part))
          throw invalid(
            'INVALID_LINE',
            'Chọn một phụ tùng có sẵn hoặc khai báo mới.',
          );
        let part: PartInput;
        if (existing) {
          const {
            sku,
            name,
            unit,
            groupName,
            manufacturer,
            manufacturerCode,
            specifications,
            compatibleModels,
            trackingMode,
            trackExpiry,
            allowFractional,
          } = existing;
          part = {
            sku,
            name,
            unit,
            groupName: groupName ?? undefined,
            manufacturer: manufacturer ?? undefined,
            manufacturerCode: manufacturerCode ?? undefined,
            specifications: specifications ?? undefined,
            compatibleModels,
            trackingMode,
            trackExpiry,
            allowFractional,
          };
        } else {
          const input = l.part!;
          if (
            input.sku !== undefined ||
            input.standardPrice !== undefined ||
            input.costPrice !== undefined
          )
            throw invalid(
              'INVALID_PART',
              'Mã tự sinh khi duyệt. Không khai báo giá trong đề xuất.',
            );
          part = {
            ...input,
            name: normalized(input.name),
            unit: inventoryUnit(input.unit),
            groupName: normalized(input.groupName ?? '') || undefined,
            specifications: input.specifications?.trim() || undefined,
          };
          assertFractionalUnit(part.unit, part.allowFractional);
          const key = JSON.stringify([
            part.name,
            part.specifications,
          ]).toLowerCase();
          if (names.has(key))
            throw invalid(
              'DUPLICATE_PART',
              'Phụ tùng mới trùng tên và thông số.',
            );
          names.add(key);
        }
        const requested = decimal(l.quantity, true);
        checkQuantity(requested, part);
        return { tenantId, requested, partId: l.partId, snapshot: json(part) };
      });
      const data = {
        reason: d.reason,
        neededOn: d.neededOn ? new Date(d.neededOn) : null,
      };
      const row = d.id
        ? await tx.restockRequest.update({
            where: { id: d.id, tenantId },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.restockRequest.create({
            data: {
              ...where,
              ...data,
              createdBy: p.userId,
              code: 'DXBS-' + randomUUID().slice(0, 8).toUpperCase(),
            },
          });
      if (d.id)
        await tx.restockLine.deleteMany({
          where: { requestId: row.id, tenantId },
        });
      await tx.restockLine.createMany({
        data: lines.map((l) => ({ ...l, requestId: row.id })),
      });
      await tx.restockHistory.create({
        data: {
          tenantId,
          requestId: row.id,
          actorId: p.userId,
          action: 'SAVE',
        },
      });
      return row;
    });
  }
  private async approve(
    tx: Tx,
    row: Prisma.RestockRequestGetPayload<{ include: typeof detail }>,
    d: RestockAction,
    p: Principal,
  ) {
    const { tenantId } = row;
    const choices = new Map(d.decisions?.map((x) => [x.id, x]));
    if (
      choices.size !== row.lines.length ||
      d.decisions?.length !== choices.size
    )
      throw invalid('INVALID_DECISION', 'Duyệt đủ từng dòng.');
    let accepted = false;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'restock:' + tenantId},0))::text`;
    for (const line of row.lines) {
      const choice = choices.get(line.id);
      if (!choice) throw stale();
      const approved = decimal(choice.quantity);
      const part = line.snapshot as unknown as PartInput;
      checkQuantity(approved, part);
      if (
        approved.gt(line.requested) ||
        (approved.lt(line.requested) && !choice.note)
      )
        throw invalid(
          'INVALID_APPROVAL',
          'Không duyệt vượt đề xuất. Ghi lý do khi giảm hoặc từ chối.',
        );
      let partId = line.partId;
      if (approved.gt(0)) {
        accepted = true;
        if (!partId) {
          if (
            await tx.part.findFirst({
              where: {
                tenantId,
                name: { equals: part.name, mode: 'insensitive' },
                specifications: part.specifications ?? null,
              },
            })
          )
            throw conflict(
              'DUPLICATE_PART',
              part.name + ' có thể đã tồn tại. Trả lại để chọn từ danh mục.',
            );
          if (part.groupName) {
            const groups = await tx.part.findMany({
              where: { tenantId, groupName: { not: null } },
              select: { groupName: true },
              distinct: ['groupName'],
            });
            part.groupName =
              groups.find(
                (x) =>
                  normalized(x.groupName!).toLowerCase() ===
                  part.groupName!.toLowerCase(),
              )?.groupName ?? part.groupName;
          }
          part.sku =
            'PT-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
          const created = await tx.part.create({
            data: { ...part, tenantId, sku: part.sku },
          });
          partId = created.id;
          await tx.inventoryAudit.create({
            data: {
              tenantId,
              entityType: 'PART',
              entityId: partId,
              action: 'CREATE',
              actorId: p.userId,
              after: json(created),
            },
          });
        } else if (
          !(await tx.part.findFirst({
            where: { tenantId, id: partId, status: 'ACTIVE' },
          }))
        )
          throw invalid('INACTIVE_PART', 'Phụ tùng đã ngừng hoạt động.');
      }
      await tx.restockLine.update({
        where: { id: line.id, tenantId },
        data: { approved, partId, snapshot: json(part), note: choice.note },
      });
    }
    if (!accepted)
      throw invalid('EMPTY_APPROVAL', 'Chọn Từ chối nếu không duyệt dòng nào.');
  }
  async action(p: Principal, w: string, id: string, d: RestockAction) {
    const rule = transitions[d.action];
    const where = await this.scope(p, w, rule.admin);
    const { tenantId } = where;
    return this.db.$transaction(
      async (tx) => {
        const row = await this.lock(tx, where, id, d.version);
        if (!rule.from.includes(row.status)) throw stale();
        if (['reject', 'return'].includes(d.action) && !d.note)
          throw invalid('REASON_REQUIRED', 'Vui lòng ghi lý do.');
        if (d.action === 'approve') await this.approve(tx, row, d, p);
        let event = rule.to;
        if (d.action === 'complete') {
          const { discrepancy } = reconcile(row.lines, row.receipts);
          validateCompletion(row.receipts.length, discrepancy, d.note);
          if (discrepancy) event = 'DISCREPANCY';
        }
        const result = await tx.restockRequest.update({
          where: { tenantId, id },
          data: { status: rule.to, version: { increment: 1 } },
        });
        await tx.restockHistory.create({
          data: {
            tenantId,
            requestId: id,
            actorId: p.userId,
            action: rule.to,
            note: d.note,
          },
        });
        if (
          [
            'SUBMITTED',
            'WAITING',
            'RETURNED',
            'REJECTED',
            'DISCREPANCY',
          ].includes(event)
        ) {
          await enqueueEvent(tx, Events.RestockChanged, {
            tenantId,
            aggregateId: id,
            correlationId: getCorrelationId(),
            payload: {
              warehouseId: w,
              code: row.code,
              action: event,
              recipientId: rule.admin ? row.createdBy : null,
            },
          });
        }
        return result;
      },
      { timeout: 15000 },
    );
  }
}
