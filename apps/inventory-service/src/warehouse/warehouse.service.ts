import { randomUUID } from 'node:crypto';
import { ForbiddenException, Injectable } from '@nestjs/common';
import {
  assertBranchAccess,
  requireTenantId,
  staffBranchId,
  type Principal,
} from '@pbl6/auth';
import { toPage, toSkipTake } from '@pbl6/service-kit';
import { isUUID } from 'class-validator';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryRepository } from '../inventory/inventory.repository';
import { InventoryService } from '../inventory/inventory.service';
import { ReferencesClient } from '../inventory/references.client';
import {
  conflict,
  decimal,
  fingerprint,
  invalid,
  json,
  notFound,
} from '../inventory/policy';
import { requestAudit } from '../part-requests/requests.transactions';
import { InventoryRequestsRepository } from '../part-requests/requests.repository';
import { assignedWarehouseId } from './warehouse-scope';
import { coordinates, positionSummary } from '../inventory/stock-positions';
import type {
  AssignmentInput,
  LocationInput,
  PositionMoveInput,
  SupportDocumentInput,
  StockCountInput,
  SupportAction,
  SupportInput,
  SupportQuery,
} from './warehouse.dto';

@Injectable()
export class WarehouseOperationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly repo: InventoryRepository,
    private readonly inventory: InventoryService,
    private readonly refs: ReferencesClient,
    private readonly commands: InventoryRequestsRepository,
  ) {}
  private admin(p: Principal) {
    if (!p.roles.includes('TENANT_ADMIN')) throw new ForbiddenException();
  }
  private staff(p: Principal) {
    if (
      !p.roles.includes('INVENTORY_STAFF') ||
      p.roles.includes('TENANT_ADMIN')
    )
      throw new ForbiddenException({
        code: 'WAREHOUSE_STAFF_REQUIRED',
        message: 'Thủ kho được phân công mới được ký giao dịch.',
      });
  }
  private async own(p: Principal, id: string) {
    const row = await this.repo.warehouse(requireTenantId(p), id);
    assertBranchAccess(p, row.branchId);
    if (assignedWarehouseId(p) && assignedWarehouseId(p) !== id)
      throw notFound();
    return row;
  }
  private command(
    p: Principal,
    key: string,
    kind: string,
    body: unknown,
    run: (tx: Prisma.TransactionClient) => Promise<Prisma.InputJsonValue>,
  ) {
    if (!isUUID(key))
      throw invalid('INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key phải là UUID.');
    return this.commands.command(
      {
        tenantId: requireTenantId(p),
        actorId: p.userId,
        key,
        fingerprint: fingerprint(kind, body),
      },
      run,
    );
  }
  async assignments(p: Principal) {
    const tenantId = requireTenantId(p);
    return json(
      await this.db.warehouseAssignment.findMany({
        where: {
          tenantId,
          ...(p.roles.includes('TENANT_ADMIN') ? {} : { userId: p.userId }),
        },
        include: { warehouse: true },
        orderBy: { userName: 'asc' },
      }),
    );
  }
  async assign(p: Principal, userId: string, input: AssignmentInput) {
    this.admin(p);
    const tenantId = requireTenantId(p);
    const warehouse = await this.own(p, input.warehouseId);
    const user = await this.refs.user(userId, p);
    const branchUsers = await this.refs.branchUsers(warehouse.branchId, p);
    if (
      warehouse.status !== 'ACTIVE' ||
      !user ||
      user.tenantId !== tenantId ||
      user.userType !== 'TENANT_STAFF' ||
      user.status !== 'ACTIVE' ||
      !user.roles.includes('INVENTORY_STAFF') ||
      !branchUsers.some((u) => u.userId === userId && u.isPrimary)
    )
      throw invalid(
        'INVALID_WAREHOUSE_STAFF',
        'Nhân viên phải hoạt động, có vai trò thủ kho và chi nhánh chính trùng với kho.',
      );
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`warehouse-user:${tenantId}:${userId}`},0))::text`;
      const before = await tx.warehouseAssignment.findUnique({
        where: { tenantId_userId: { tenantId, userId } },
      });
      const after = await tx.warehouseAssignment.upsert({
        where: { tenantId_userId: { tenantId, userId } },
        create: {
          tenantId,
          userId,
          userName: user.fullName,
          warehouseId: warehouse.id,
          assignedBy: p.userId,
        },
        update: {
          warehouseId: warehouse.id,
          userName: user.fullName,
          assignedBy: p.userId,
        },
      });
      await requestAudit(
        tx,
        tenantId,
        p.userId,
        'WAREHOUSE_ASSIGNMENT',
        userId,
        'ASSIGN',
        before,
        { ...after, reason: input.reason },
      );
      const unstaffed =
        before &&
        before.warehouseId !== warehouse.id &&
        !(await tx.warehouseAssignment.count({
          where: { tenantId, warehouseId: before.warehouseId },
        }));
      return json({
        ...after,
        warning: unstaffed
          ? 'Kho cũ không còn người phụ trách; cần bàn giao công việc đang mở.'
          : null,
      });
    });
  }
  async assignRequestWarehouse(p: Principal, id: string, b: AssignmentInput) {
    this.admin(p);
    const tenantId = requireTenantId(p);
    const warehouse = await this.repo.warehouse(tenantId, b.warehouseId);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM part_requests WHERE tenant_id=${tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const row = await tx.partRequest.findFirst({
        where: { tenantId, id },
        include: { lines: { include: { fulfillments: true } } },
      });
      if (!row) throw notFound();
      if (
        row.warehouseId ||
        row.status !== 'OPEN' ||
        warehouse.branchId !== row.branchId ||
        warehouse.status !== 'ACTIVE' ||
        row.lines.some((l) => l.fulfillments.length)
      )
        throw conflict(
          'REQUEST_WAREHOUSE_LOCKED',
          'Chỉ phân bổ phiếu cũ chưa có kho, còn mở và chưa có giao dịch.',
        );
      const after = await tx.partRequest.update({
        where: { id },
        data: { warehouseId: warehouse.id, version: { increment: 1 } },
      });
      await requestAudit(
        tx,
        tenantId,
        p.userId,
        'PART_REQUEST',
        id,
        'WAREHOUSE_ALLOCATED',
        row,
        { ...after, reason: b.reason },
      );
      return json(after);
    });
  }
  async assignmentHistory(p: Principal, q: SupportQuery) {
    this.admin(p);
    const where = {
      tenantId: requireTenantId(p),
      entityType: 'WAREHOUSE_ASSIGNMENT',
    };
    const [items, total] = await this.db.$transaction([
      this.db.inventoryAudit.findMany({
        where,
        ...toSkipTake(q),
        orderBy: { createdAt: 'desc' },
      }),
      this.db.inventoryAudit.count({ where }),
    ]);
    return json(toPage(items, total, q));
  }
  async availability(p: Principal, q: SupportQuery) {
    this.staff(p);
    if (!q.partId) throw invalid('PART_REQUIRED', 'Chọn phụ tùng cần tìm.');
    const where = {
      tenantId: requireTenantId(p),
      partId: q.partId,
      warehouse: { status: 'ACTIVE' },
      part: { status: 'ACTIVE' },
    };
    const [rows, total] = await this.db.$transaction([
      this.db.stock.findMany({
        where,
        ...toSkipTake(q),
        include: { warehouse: true },
        orderBy: { warehouseId: 'asc' },
      }),
      this.db.stock.count({ where }),
    ]);
    const expired = await this.db.stockBatch.findMany({
      where: {
        tenantId: requireTenantId(p),
        partId: q.partId,
        warehouseId: { in: rows.map((r) => r.warehouseId) },
        expiresOn: {
          lt: new Date(
            new Date().toLocaleDateString('en-CA', {
              timeZone: 'Asia/Ho_Chi_Minh',
            }),
          ),
        },
      },
    });
    return json(
      toPage(
        rows.map((r) => ({
          warehouseId: r.warehouseId,
          warehouseCode: r.warehouse.code,
          warehouseName: r.warehouse.name,
          branchId: r.warehouse.branchId,
          quantityAvailable: Prisma.Decimal.max(
            0,
            r.quantity
              .minus(r.quantityHeld)
              .minus(
                expired
                  .filter((b) => b.warehouseId === r.warehouseId)
                  .reduce(
                    (n, b) => n.plus(b.quantity.minus(b.quantityHeld)),
                    new Prisma.Decimal(0),
                  ),
              ),
          ),
        })),
        total,
        q,
      ),
    );
  }
  private async prepareSupport(p: Principal, b: SupportInput) {
    this.staff(p);
    const tenantId = requireTenantId(p);
    const destination = await this.own(p, b.destinationWarehouseId);
    const source = await this.repo.warehouse(tenantId, b.sourceWarehouseId);
    if (
      source.id === destination.id ||
      source.status !== 'ACTIVE' ||
      destination.status !== 'ACTIVE'
    )
      throw invalid(
        'INVALID_TRANSFER_WAREHOUSES',
        'Chọn hai kho khác nhau đang hoạt động.',
      );
    const part = await this.repo.part(tenantId, b.partId);
    const quantity = decimal(b.quantity, true);
    if (!b.reason.trim())
      throw invalid('REASON_REQUIRED', 'Nhập lý do xin hỗ trợ.');
    const trace =
      part.trackingMode === 'SERIAL'
        ? b.serialNumber
        : part.trackingMode === 'LOT'
          ? b.lotNumber
          : part.trackExpiry
            ? b.expiresOn
            : undefined;
    if (
      ((part.trackingMode !== 'NONE' || part.trackExpiry) && !trace) ||
      (part.trackExpiry && !b.expiresOn)
    )
      throw invalid(
        'TRACE_REQUIRED',
        'Chọn lô/serial/hạn dùng cho từng dòng phụ tùng.',
      );
    if (part.trackingMode === 'SERIAL' && !quantity.eq(1))
      throw invalid('SERIAL_QUANTITY', 'Mỗi serial có số lượng 1.');
    if (
      (b.lotNumber && part.trackingMode !== 'LOT') ||
      (b.serialNumber && part.trackingMode !== 'SERIAL')
    )
      throw invalid(
        'TRACE_MODE_MISMATCH',
        'Thông tin lô/serial phải đúng chế độ theo dõi của phụ tùng.',
      );
    if (
      part.trackingMode === 'NONE' &&
      !part.trackExpiry &&
      (b.lotNumber || b.serialNumber || b.expiresOn)
    )
      throw invalid(
        'TRACKING_NOT_ENABLED',
        'Danh mục chưa bật theo dõi lô/serial/hạn dùng.',
      );
    if (
      part.status !== 'ACTIVE' ||
      (!part.allowFractional && !quantity.isInteger())
    )
      throw invalid(
        'INVALID_TRANSFER_PART',
        'Phụ tùng hoặc số lượng không hợp lệ.',
      );
    const request = b.partRequestId
      ? await this.db.partRequest.findFirst({
          where: {
            tenantId,
            id: b.partRequestId,
            warehouseId: destination.id,
            status: 'OPEN',
          },
          include: { lines: true },
        })
      : null;
    if (
      b.partRequestId &&
      (!request ||
        !request.lines.some(
          (l) => l.partId === part.id && l.quantityRequested.gte(quantity),
        ))
    )
      throw notFound();
    const wo = request
      ? await this.refs.workOrderDetail(request.workOrderId, p)
      : null;
    if (
      b.deliveryMode === 'TECHNICIAN' &&
      (!request || !wo || wo.currentAssignment?.status !== 'ACCEPTED')
    )
      throw invalid(
        'DIRECT_DELIVERY_REQUIRES_ORDER',
        'Giao thẳng cần phiếu xin cấp và kỹ thuật viên đã nhận lệnh.',
      );
    const id = randomUUID();
    return {
      id,
      tenantId,
      transferNo: `CK-${id.slice(0, 8).toUpperCase()}`,
      sourceWarehouseId: source.id,
      destinationWarehouseId: destination.id,
      partId: part.id,
      partRequestId: request?.id,
      workOrderId: request?.workOrderId,
      workOrderNo: request?.workOrderNo,
      technicianUserId: wo?.currentAssignment?.technicianUserId,
      lotNumber: b.lotNumber,
      serialNumber: b.serialNumber,
      expiresOn: b.expiresOn ? new Date(b.expiresOn) : null,
      deliveryMode: b.deliveryMode,
      quantityRequested: quantity,
      reason: b.reason,
      urgent: b.urgent ?? false,
      neededOn: b.neededOn ? new Date(b.neededOn) : null,
      requestedBy: p.userId,
      destinationConfirmedBy: p.userId,
    } satisfies Prisma.WarehouseTransferUncheckedCreateInput;
  }
  async create(p: Principal, key: string, b: SupportInput) {
    this.staff(p);
    await this.own(p, b.destinationWarehouseId);
    if (
      isUUID(key) &&
      (await this.db.inventoryRequestCommand.findUnique({
        where: { tenantId_key: { tenantId: requireTenantId(p), key } },
      }))
    )
      return this.command(p, key, 'SUPPORT_CREATE', b, async () => {
        throw notFound();
      });
    const data = await this.prepareSupport(p, b);
    return this.command(p, key, 'SUPPORT_CREATE', b, async (tx) => {
      await tx.warehouseSupportDocument.create({
        data: {
          id: data.id,
          tenantId: data.tenantId,
          documentNo: data.transferNo,
        },
      });
      const row = await tx.warehouseTransfer.create({
        data: { ...data, documentId: data.id },
      });
      await requestAudit(
        tx,
        data.tenantId,
        p.userId,
        'TRANSFER',
        row.id,
        'REQUEST',
        null,
        row,
      );
      return json(row);
    });
  }
  async createDocument(p: Principal, key: string, b: SupportDocumentInput) {
    this.staff(p);
    await this.own(p, b.destinationWarehouseId);
    if (
      isUUID(key) &&
      (await this.db.inventoryRequestCommand.findUnique({
        where: { tenantId_key: { tenantId: requireTenantId(p), key } },
      }))
    )
      return this.command(p, key, 'SUPPORT_DOCUMENT', b, async () => {
        throw notFound();
      });
    // Validate every row before a write. The entire document is one idempotent
    // transaction; one invalid row prevents all rows from being created.
    const identities = b.lines.map((l) =>
      JSON.stringify([
        l.partId,
        l.serialNumber ?? l.lotNumber ?? l.expiresOn ?? '',
      ]),
    );
    if (new Set(identities).size !== identities.length)
      throw invalid(
        'DUPLICATE_SUPPORT_LINE',
        'Gộp số lượng của cùng phụ tùng và lô trong một dòng.',
      );
    const prepared: Prisma.WarehouseTransferUncheckedCreateInput[] = [];
    for (const line of b.lines)
      prepared.push(await this.prepareSupport(p, { ...b, ...line }));
    if (
      prepared.some(
        (line) => line.technicianUserId !== prepared[0].technicianUserId,
      )
    )
      throw conflict(
        'ASSIGNMENT_CHANGED',
        'Kỹ thuật viên của lệnh đã thay đổi trong khi lập phiếu. Tải lại để xác nhận người nhận.',
      );
    if (b.partRequestId) {
      const request = await this.db.partRequest.findFirstOrThrow({
        where: { tenantId: requireTenantId(p), id: b.partRequestId },
        include: { lines: true },
      });
      for (const requested of request.lines) {
        const total = prepared
          .filter((l) => l.partId === requested.partId)
          .reduce(
            (n, l) => n.plus(String(l.quantityRequested)),
            new Prisma.Decimal(0),
          );
        if (total.gt(requested.quantityRequested))
          throw invalid(
            'EXCESS_REQUEST',
            'Tổng lượng của các lô vượt lượng trên phiếu xin cấp.',
          );
      }
    }
    return this.command(p, key, 'SUPPORT_DOCUMENT', b, async (tx) => {
      if (b.partRequestId) {
        await tx.$queryRaw`SELECT id FROM part_requests WHERE tenant_id=${requireTenantId(p)}::uuid AND id=${b.partRequestId}::uuid FOR UPDATE`;
        const current = await tx.partRequest.findFirst({
          where: {
            tenantId: requireTenantId(p),
            id: b.partRequestId,
            warehouseId: b.destinationWarehouseId,
            status: 'OPEN',
          },
        });
        if (!current)
          throw conflict(
            'REQUEST_NOT_OPEN',
            'Phiếu xin cấp đã đóng hoặc thay đổi kho. Tải lại trước khi lập phiếu hỗ trợ.',
          );
      }
      const id = randomUUID();
      const document = await tx.warehouseSupportDocument.create({
        data: {
          id,
          tenantId: requireTenantId(p),
          documentNo: `CK-${id.slice(0, 8).toUpperCase()}`,
        },
      });
      const lines = [];
      for (const [index, data] of prepared.entries()) {
        const line = await tx.warehouseTransfer.create({
          data: {
            ...data,
            documentId: id,
            transferNo: `${document.documentNo}/${index + 1}`,
          },
        });
        await requestAudit(
          tx,
          document.tenantId,
          p.userId,
          'TRANSFER',
          line.id,
          'REQUEST',
          null,
          line,
        );
        lines.push(line);
      }
      return json({ ...document, lines });
    });
  }
  async documents(p: Principal, q: SupportQuery) {
    const scope = await this.scope(p);
    const matches = {
      ...scope,
      ...(q.partId ? { partId: q.partId } : {}),
      ...(q.partRequestId ? { partRequestId: q.partRequestId } : {}),
      ...(q.workOrderId ? { workOrderId: q.workOrderId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const where = { tenantId: requireTenantId(p), lines: { some: matches } };
    const [items, total] = await this.db.$transaction(
      [
        this.db.warehouseSupportDocument.findMany({
          where,
          ...toSkipTake(q),
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            lines: {
              where: scope,
              orderBy: { transferNo: 'asc' },
              include: {
                sourceWarehouse: {
                  select: { id: true, name: true, code: true },
                },
                destinationWarehouse: {
                  select: { id: true, name: true, code: true },
                },
                part: {
                  select: { id: true, name: true, sku: true, unit: true },
                },
              },
            },
          },
        }),
        this.db.warehouseSupportDocument.count({ where }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return json(
      toPage(
        items.map((d) => ({
          ...d,
          isComplete: d.lines.every((l) =>
            ['CLOSED', 'REJECTED', 'CANCELLED'].includes(l.status),
          ),
          lines: d.lines.map((l) => ({
            ...l,
            source: l.sourceWarehouse,
            destination: l.destinationWarehouse,
          })),
        })),
        total,
        q,
      ),
    );
  }
  private async scope(
    p: Principal,
  ): Promise<Prisma.WarehouseTransferWhereInput> {
    const tenantId = requireTenantId(p);
    if (p.roles.includes('TENANT_ADMIN')) return { tenantId };
    if (p.roles.includes('INVENTORY_STAFF')) {
      const w = assignedWarehouseId(p);
      if (!w) throw new ForbiddenException();
      return {
        tenantId,
        OR: [{ sourceWarehouseId: w }, { destinationWarehouseId: w }],
      };
    }
    if (p.roles.includes('TECHNICIAN'))
      return { tenantId, technicianUserId: p.userId };
    if (p.roles.includes('SERVICE_MANAGER')) {
      const ws = await this.db.warehouse.findMany({
        where: { tenantId, branchId: staffBranchId(p) ?? undefined },
        select: { id: true },
      });
      return { tenantId, destinationWarehouseId: { in: ws.map((w) => w.id) } };
    }
    throw new ForbiddenException();
  }
  async list(p: Principal, q: SupportQuery) {
    const where = {
      ...(await this.scope(p)),
      ...(q.partId ? { partId: q.partId } : {}),
      ...(q.partRequestId ? { partRequestId: q.partRequestId } : {}),
      ...(q.workOrderId ? { workOrderId: q.workOrderId } : {}),
      ...(q.status ? { status: q.status } : {}),
    };
    const [items, total] = await this.db.$transaction([
      this.db.warehouseTransfer.findMany({
        where,
        ...toSkipTake(q),
        orderBy: { createdAt: 'desc' },
      }),
      this.db.warehouseTransfer.count({ where }),
    ]);
    const ids = [
      ...new Set(
        items.flatMap((r) => [r.sourceWarehouseId, r.destinationWarehouseId]),
      ),
    ];
    const warehouses = await this.db.warehouse.findMany({
      where: { tenantId: requireTenantId(p), id: { in: ids } },
      select: { id: true, name: true, code: true },
    });
    const parts = await this.db.part.findMany({
      where: {
        tenantId: requireTenantId(p),
        id: { in: items.map((r) => r.partId) },
      },
      select: { id: true, sku: true, name: true, unit: true },
    });
    return json(
      toPage(
        items.map((r) => ({
          ...r,
          source: warehouses.find((w) => w.id === r.sourceWarehouseId),
          destination: warehouses.find(
            (w) => w.id === r.destinationWarehouseId,
          ),
          part: parts.find((v) => v.id === r.partId),
        })),
        total,
        q,
      ),
    );
  }
  async detail(p: Principal, id: string) {
    const row = await this.db.warehouseTransfer.findFirst({
      where: { ...(await this.scope(p)), id },
    });
    if (!row) throw notFound();
    const history = await this.db.inventoryAudit.findMany({
      where: { tenantId: row.tenantId, entityType: 'TRANSFER', entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    return json({ ...row, history });
  }
  async action(
    p: Principal,
    key: string,
    id: string,
    action: string,
    b: SupportAction,
  ) {
    const initial = await this.db.warehouseTransfer.findFirst({
      where: { ...(await this.scope(p)), id },
    });
    if (!initial) throw notFound();
    const technician =
      (action === 'receive' && initial.deliveryMode === 'TECHNICIAN') ||
      action === 'report';
    if (technician) {
      if (
        !p.roles.includes('TECHNICIAN') ||
        initial.technicianUserId !== p.userId
      )
        throw new ForbiddenException();
    } else this.staff(p);
    const source = [
      'approve',
      'reject',
      'ship',
      'return',
      'resolve',
      'confirm-source',
    ].includes(action);
    if (
      !technician &&
      assignedWarehouseId(p) !==
        (source ? initial.sourceWarehouseId : initial.destinationWarehouseId)
    )
      throw notFound();
    if (action === 'ship' && initial.deliveryMode === 'TECHNICIAN')
      return this.inventory.issueSupport(p, id, b.expectedVersion);
    if (
      action === 'report' &&
      !['REPORTED', 'CLOSED'].includes(initial.status)
    ) {
      // Validate the transfer before recording actual use. That operation has its
      // own durable key so a failed response can be recovered without double use.
      if (
        initial.status !== 'RECEIVED' ||
        initial.version !== b.expectedVersion
      )
        throw conflict(
          'TRANSFER_CHANGED',
          'Nhận đủ và tải lại phiếu trước khi báo cáo.',
        );
      const quantity = decimal(b.quantity ?? '');
      const part = await this.repo.part(initial.tenantId, initial.partId);
      if (
        !b.note?.trim() ||
        !b.serviceReportId ||
        quantity.gt(initial.quantityReceived) ||
        (!part.allowFractional && !quantity.isInteger())
      )
        throw invalid(
          'REPORT_REQUIRED',
          'Nhập lượng thực dùng hợp lệ, báo cáo kỹ thuật và căn cứ.',
        );
      const report = b.serviceReportId
        ? await this.refs.serviceReport(initial.workOrderId!, p)
        : null;
      if (!report || report.id !== b.serviceReportId)
        throw invalid(
          'REPORT_REQUIRED',
          'Chọn báo cáo kỹ thuật của đúng lệnh.',
        );
      if (quantity.isZero()) {
        const wo = await this.refs.workOrderDetail(initial.workOrderId!, p);
        const assignments = await this.refs.assignments(
          initial.workOrderId!,
          p,
        );
        if (
          wo?.status !== 'COMPLETED' ||
          report.workOrderId !== initial.workOrderId ||
          !assignments.some(
            (a) =>
              a.technicianUserId === p.userId &&
              a.technicianId === report.technicianId &&
              a.status === 'COMPLETED',
          )
        )
          throw conflict(
            'COMPLETED_REPORT_REQUIRED',
            'Cần báo cáo hoàn tất của đúng kỹ thuật viên và lệnh.',
          );
      } else {
        const op = await this.db.inventoryOperation.findUniqueOrThrow({
          where: { tenantId_key: { tenantId: initial.tenantId, key: id } },
        });
        const usage = op.response as { id?: string };
        if (!usage.id) throw notFound();
        await this.inventory.confirmUse(
          p,
          `${((parseInt(id[0], 16) + 1) % 16).toString(16)}${id.slice(1)}`,
          usage.id,
          {
            quantity: quantity.toFixed(2),
            serviceReportId: report.id,
            customerReason: b.note ?? 'Đã dùng cho lệnh',
            removedPartDisposition: 'NOT_APPLICABLE',
          },
          id,
        );
      }
    }
    return this.command(
      p,
      key,
      `SUPPORT_${action}`,
      { id, ...b },
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM warehouse_transfers WHERE tenant_id=${initial.tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
        const row = await tx.warehouseTransfer.findUniqueOrThrow({
          where: { id },
        });
        if (row.version !== b.expectedVersion)
          throw conflict(
            'TRANSFER_CHANGED',
            'Phiếu đã thay đổi. Tải lại trước khi xử lý.',
          );
        const q =
          b.quantity === undefined
            ? null
            : decimal(b.quantity, action !== 'report');
        const data: Prisma.WarehouseTransferUpdateInput = {
          version: { increment: 1 },
        };
        const part = await tx.part.findFirst({
          where: { tenantId: row.tenantId, id: row.partId },
        });
        if (!part) throw notFound();
        if (q && !part.allowFractional && !q.isInteger())
          throw invalid(
            'WHOLE_QUANTITY_REQUIRED',
            'Phụ tùng yêu cầu lượng nguyên.',
          );
        const need = (status: string[]) => {
          if (!status.includes(row.status))
            throw conflict(
              'TRANSFER_STATE',
              'Thao tác không phù hợp trạng thái phiếu.',
            );
        };
        if (action === 'approve') {
          need(['REQUESTED']);
          if (!q || q.gt(row.quantityRequested))
            throw invalid(
              'INVALID_APPROVAL',
              'Nhập lượng đồng ý không vượt lượng xin.',
            );
          const locked = await this.repo.lockStock(
            tx,
            row.tenantId,
            row.sourceWarehouseId,
            row.partId,
            false,
          );
          if (locked.stock.quantity.minus(locked.stock.quantityHeld).lt(q))
            throw conflict(
              'INSUFFICIENT_STOCK',
              'Kho không đủ lượng khả dụng.',
            );
          await this.repo.holdTrace(tx, row, q);
          await tx.stock.update({
            where: { id: locked.stock.id },
            data: { quantityHeld: { increment: q } },
          });
          Object.assign(data, {
            status: 'APPROVED',
            quantityApproved: q,
            sourceConfirmedBy: p.userId,
          });
        } else if (action === 'reject' || action === 'cancel') {
          need(['REQUESTED', 'APPROVED']);
          if (
            row.deliveryMode === 'TECHNICIAN' &&
            (await tx.inventoryOperation.count({
              where: { tenantId: row.tenantId, key: row.id },
            }))
          )
            throw conflict(
              'ISSUE_NEEDS_RECOVERY',
              'Đối soát lần xuất trước khi hủy cam kết.',
            );
          if (!b.note?.trim()) throw invalid('REASON_REQUIRED', 'Nhập lý do.');
          if (row.status === 'APPROVED') {
            await this.repo.lockStock(
              tx,
              row.tenantId,
              row.sourceWarehouseId,
              row.partId,
              false,
            );
            await this.repo.holdTrace(tx, row, row.quantityApproved.negated());
            await tx.stock.update({
              where: {
                warehouseId_partId: {
                  warehouseId: row.sourceWarehouseId,
                  partId: row.partId,
                },
              },
              data: { quantityHeld: { decrement: row.quantityApproved } },
            });
          }
          data.status = action === 'reject' ? 'REJECTED' : 'CANCELLED';
        } else if (action === 'ship') {
          need(['APPROVED']);
          await this.repo.lockStock(
            tx,
            row.tenantId,
            row.sourceWarehouseId,
            row.partId,
            false,
          );
          await this.repo.holdTrace(tx, row, row.quantityApproved.negated());
          await tx.stock.update({
            where: {
              warehouseId_partId: {
                warehouseId: row.sourceWarehouseId,
                partId: row.partId,
              },
            },
            data: { quantityHeld: { decrement: row.quantityApproved } },
          });
          await this.repo.move(tx, {
            tenantId: row.tenantId,
            actorId: p.userId,
            key,
            operation: 'ADJUST',
            request: {
              warehouseId: row.sourceWarehouseId,
              partId: row.partId,
              quantity: row.quantityApproved.toFixed(2),
              direction: 'ADJUST_OUT',
              reasonCode: 'TRANSFER',
              lotNumber: row.lotNumber ?? undefined,
              serialNumber: row.serialNumber ?? undefined,
              expiresOn: row.expiresOn?.toISOString().slice(0, 10),
              transferId: id,
              note: b.note ?? row.reason,
              documentReference: row.transferNo,
            },
          });
          Object.assign(data, {
            status: 'IN_TRANSIT',
            quantityShipped: row.quantityApproved,
            sourceConfirmedBy: p.userId,
          });
        } else if (action === 'receive') {
          need(['IN_TRANSIT']);
          if (
            !q ||
            row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .gt(row.quantityShipped)
          )
            throw invalid('EXCESS_RECEIPT', 'Số nhận vượt phần đang chuyển.');
          if (row.deliveryMode === 'WAREHOUSE') {
            if (!b.shelf?.trim() || !b.level?.trim())
              throw invalid('LOCATION_REQUIRED', 'Nhập kệ và tầng nhận.');
            await this.repo.move(tx, {
              tenantId: row.tenantId,
              actorId: p.userId,
              key,
              operation: 'RECEIVE',
              request: {
                warehouseId: row.destinationWarehouseId,
                partId: row.partId,
                quantity: q.toFixed(2),
                receivedOn: new Date().toLocaleDateString('en-CA', {
                  timeZone: 'Asia/Ho_Chi_Minh',
                }),
                shelf: b.shelf,
                level: b.level,
                bin: b.bin,
                lotNumber: row.lotNumber ?? undefined,
                serialNumber: row.serialNumber ?? undefined,
                expiresOn: row.expiresOn?.toISOString().slice(0, 10),
                transferId: id,
                note: b.note ?? row.reason,
                documentReference: row.transferNo,
              },
            });
          }
          Object.assign(data, {
            quantityReceived: { increment: q },
            status: row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .eq(row.quantityShipped)
              ? 'RECEIVED'
              : 'IN_TRANSIT',
            ...(row.deliveryMode === 'WAREHOUSE' &&
            row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .eq(row.quantityShipped)
              ? { sourceConfirmedBy: null, destinationConfirmedBy: null }
              : {}),
          });
        } else if (action === 'resolve') {
          need(['IN_TRANSIT']);
          if (
            !q ||
            !b.note?.trim() ||
            row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .gt(row.quantityShipped)
          )
            throw invalid(
              'INVALID_VARIANCE',
              'Nhập lượng xử lý và căn cứ chênh lệch.',
            );
          if (row.deliveryMode === 'TECHNICIAN') {
            const op = await tx.inventoryOperation.findUniqueOrThrow({
              where: { tenantId_key: { tenantId: row.tenantId, key: id } },
            });
            const usage = op.response as { id: string };
            await tx.workOrderPart.update({
              where: { id: usage.id },
              data: { quantityLost: { increment: q } },
            });
          }
          Object.assign(data, {
            quantityResolved: { increment: q },
            ...(row.deliveryMode === 'WAREHOUSE' &&
            row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .eq(row.quantityShipped)
              ? { sourceConfirmedBy: null, destinationConfirmedBy: null }
              : {}),
            status: row.quantityReceived
              .plus(row.quantityResolved)
              .plus(q)
              .eq(row.quantityShipped)
              ? 'RECEIVED'
              : 'IN_TRANSIT',
          });
        } else if (action === 'return') {
          need(['REPORTED']);
          if (!q || !b.note?.trim())
            throw invalid(
              'RETURN_REQUIRED',
              'Nhập lượng thực nhận trả và ghi chú.',
            );
          const op = await tx.inventoryOperation.findUniqueOrThrow({
            where: { tenantId_key: { tenantId: row.tenantId, key: id } },
          });
          const usage = op.response as { id?: string };
          if (!usage.id) throw notFound();
          await this.repo.move(tx, {
            tenantId: row.tenantId,
            actorId: p.userId,
            key,
            operation: 'RETURN',
            businessContext: { supportTransferId: id },
            request: {
              warehouseId: row.sourceWarehouseId,
              partId: row.partId,
              quantity: q.toFixed(2),
              workOrderId: row.workOrderId!,
              workOrderPartId: usage.id,
              condition: b.condition ?? 'GOOD',
              note: b.note,
            },
          });
          data.quantityReturned = { increment: q };
        } else if (action === 'report') {
          need(['RECEIVED']);
          if (
            !q ||
            q.gt(row.quantityReceived) ||
            !b.note?.trim() ||
            !b.serviceReportId
          )
            throw invalid(
              'REPORT_REQUIRED',
              'Nhập lượng đã dùng, báo cáo kỹ thuật và căn cứ.',
            );
          Object.assign(data, {
            quantityUsed: q,
            technicianReport: b.note,
            serviceReportId: b.serviceReportId,
            status: 'REPORTED',
            sourceConfirmedBy: null,
            destinationConfirmedBy: null,
          });
        } else if (
          action === 'confirm-source' ||
          action === 'confirm-destination'
        ) {
          need(row.deliveryMode === 'TECHNICIAN' ? ['REPORTED'] : ['RECEIVED']);
          if (
            row.deliveryMode === 'TECHNICIAN' &&
            !row.quantityUsed
              .plus(row.quantityReturned)
              .eq(row.quantityReceived)
          )
            throw conflict(
              'RECONCILIATION_PENDING',
              'Nhận trả hết phần chưa dùng trước khi hai kho ký đối soát.',
            );
          if (action === 'confirm-source') data.sourceConfirmedBy = p.userId;
          else data.destinationConfirmedBy = p.userId;
          if (
            (action === 'confirm-source'
              ? row.destinationConfirmedBy
              : row.sourceConfirmedBy) &&
            (row.deliveryMode === 'WAREHOUSE' ||
              row.quantityUsed
                .plus(row.quantityReturned)
                .eq(row.quantityReceived))
          )
            data.status = 'CLOSED';
        } else throw invalid('INVALID_ACTION', 'Thao tác không được hỗ trợ.');
        const after = await tx.warehouseTransfer.update({
          where: { id },
          data,
        });
        await requestAudit(
          tx,
          row.tenantId,
          p.userId,
          'TRANSFER',
          id,
          action.toUpperCase(),
          row,
          { ...after, note: b.note },
        );
        return json(after);
      },
    );
  }
  async desk(p: Principal, w: string) {
    await this.own(p, w);
    const tenantId = requireTenantId(p);
    const [
      openRequests,
      openReturns,
      incomingTransfers,
      supportToFollow,
      quarantinedParts,
      lowStock,
    ] = await Promise.all([
      this.db.partRequest.count({
        where: { tenantId, warehouseId: w, status: 'OPEN' },
      }),
      this.db.partReturnRequest.count({
        where: { tenantId, warehouseId: w, status: 'OPEN' },
      }),
      this.db.warehouseSupportDocument.count({
        where: {
          tenantId,
          lines: {
            some: {
              destinationWarehouseId: w,
              deliveryMode: 'WAREHOUSE',
              status: 'IN_TRANSIT',
            },
          },
        },
      }),
      this.db.warehouseSupportDocument.count({
        where: {
          tenantId,
          lines: {
            some: {
              OR: [{ sourceWarehouseId: w }, { destinationWarehouseId: w }],
              status: {
                in: [
                  'REQUESTED',
                  'APPROVED',
                  'IN_TRANSIT',
                  'RECEIVED',
                  'REPORTED',
                ],
              },
            },
          },
        },
      }),
      this.db.stock.count({
        where: { tenantId, warehouseId: w, quantityQuarantined: { gt: 0 } },
      }),
      this.repo.stocks(
        tenantId,
        { warehouseId: w, lowStock: 'true', page: 1, pageSize: 1 },
        null,
        w,
      ),
    ]);
    return {
      warehouseId: w,
      openRequests,
      openReturns,
      incomingTransfers,
      supportToFollow,
      quarantinedParts,
      lowStockParts: (lowStock as { total: number }).total,
    };
  }
  async batches(p: Principal, w: string, partId: string) {
    await this.own(p, w);
    return json(
      await this.db.stockBatch.findMany({
        where: { tenantId: requireTenantId(p), warehouseId: w, partId },
        orderBy: { traceCode: 'asc' },
      }),
    );
  }
  async location(p: Principal, w: string, partId: string, b: LocationInput) {
    this.staff(p);
    await this.own(p, w);
    if (!b.shelf.trim() || !b.level.trim() || !b.reason.trim())
      throw invalid('LOCATION_REQUIRED', 'Nhập kệ, tầng và lý do chuyển.');
    return this.db.$transaction(async (tx) => {
      const { stock } = await this.repo.lockStock(
        tx,
        requireTenantId(p),
        w,
        partId,
        true,
      );
      const before = await tx.stockPosition.findMany({
        where: {
          stockId: stock.id,
          OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }],
        },
      });
      if (
        new Set(before.map((r) => JSON.stringify([r.shelf, r.level, r.bin])))
          .size > 1
      )
        throw conflict(
          'MULTIPLE_STOCK_POSITIONS',
          'Phụ tùng đang ở nhiều vị trí. Chọn vị trí nguồn và số lượng cần chuyển.',
        );
      for (const row of before) {
        const target = coordinates(b);
        if (
          row.shelf === target.shelf &&
          row.level === target.level &&
          row.bin === target.bin
        )
          continue;
        await tx.stockPosition.upsert({
          where: {
            stockId_shelf_level_bin_traceCode: {
              stockId: stock.id,
              ...target,
              traceCode: row.traceCode,
            },
          },
          create: {
            tenantId: stock.tenantId,
            stockId: stock.id,
            ...target,
            traceCode: row.traceCode,
            quantity: row.quantity,
            quarantine: row.quarantine,
          },
          update: {
            quantity: { increment: row.quantity },
            quarantine: { increment: row.quarantine },
          },
        });
        await tx.stockPosition.update({
          where: { id: row.id },
          data: { quantity: 0, quarantine: 0 },
        });
      }
      await positionSummary(tx, stock.id);
      const after = await tx.stockPosition.findMany({
        where: { stockId: stock.id },
      });
      await requestAudit(
        tx,
        requireTenantId(p),
        p.userId,
        'STOCK',
        stock.id,
        'LOCATION_MOVED',
        before,
        { positions: after, reason: b.reason },
      );
      return json(after);
    });
  }
  async positions(p: Principal, w: string, partId: string) {
    await this.own(p, w);
    return json(
      await this.db.stockPosition.findMany({
        where: {
          tenantId: requireTenantId(p),
          stock: { warehouseId: w, partId },
          OR: [{ quantity: { gt: 0 } }, { quarantine: { gt: 0 } }],
        },
        orderBy: [
          { shelf: 'asc' },
          { level: 'asc' },
          { bin: 'asc' },
          { traceCode: 'asc' },
        ],
      }),
    );
  }
  async positionMove(
    p: Principal,
    key: string,
    w: string,
    partId: string,
    b: PositionMoveInput,
  ) {
    this.staff(p);
    await this.own(p, w);
    return this.command(
      p,
      key,
      'POSITION_MOVE',
      { w, partId, ...b },
      async (tx) => {
        const { stock, part } = await this.repo.lockStock(
          tx,
          requireTenantId(p),
          w,
          partId,
          true,
        );
        const from = await tx.stockPosition.findFirst({
          where: {
            id: b.sourcePositionId,
            tenantId: stock.tenantId,
            stockId: stock.id,
          },
        });
        if (!from) throw notFound();
        const field = b.condition === 'GOOD' ? 'quantity' : 'quarantine';
        const amount = decimal(b.quantity, true);
        if (!part.allowFractional && !amount.isInteger())
          throw invalid(
            'WHOLE_QUANTITY_REQUIRED',
            'Phụ tùng yêu cầu lượng nguyên.',
          );
        if (!from[field].eq(decimal(b.expectedQuantity)))
          throw conflict(
            'POSITION_CHANGED',
            'Số lượng tại vị trí đã thay đổi. Tải lại trước khi chuyển.',
          );
        if (amount.gt(from[field]))
          throw conflict(
            'INSUFFICIENT_POSITION_STOCK',
            'Vị trí nguồn không đủ số lượng cần chuyển.',
          );
        const target = coordinates(b);
        if (!target.shelf || !target.level || !b.reason.trim())
          throw invalid('LOCATION_REQUIRED', 'Nhập kệ, tầng và lý do chuyển.');
        if (
          from.shelf === target.shelf &&
          from.level === target.level &&
          from.bin === target.bin
        )
          throw invalid('SAME_POSITION', 'Vị trí đích phải khác vị trí nguồn.');
        const to = await tx.stockPosition.upsert({
          where: {
            stockId_shelf_level_bin_traceCode: {
              stockId: stock.id,
              ...target,
              traceCode: from.traceCode,
            },
          },
          create: {
            tenantId: stock.tenantId,
            stockId: stock.id,
            ...target,
            traceCode: from.traceCode,
            [field]: amount,
          },
          update: { [field]: { increment: amount } },
        });
        const source = await tx.stockPosition.update({
          where: { id: from.id },
          data: { [field]: { decrement: amount } },
        });
        await positionSummary(tx, stock.id);
        const result = {
          source,
          destination: to,
          quantity: amount.toFixed(2),
          condition: b.condition,
          reason: b.reason,
        };
        await requestAudit(
          tx,
          stock.tenantId,
          p.userId,
          'STOCK',
          stock.id,
          'POSITION_MOVED',
          from,
          result,
        );
        return json(result);
      },
    );
  }
  async count(
    p: Principal,
    key: string,
    w: string,
    partId: string,
    b: StockCountInput,
  ) {
    this.staff(p);
    await this.own(p, w);
    if (!b.reason.trim()) throw invalid('REASON_REQUIRED', 'Nhập lý do kiểm kê.');
    return this.command(
      p,
      key,
      'STOCK_COUNT',
      { w, partId, ...b },
      async (tx) => {
        const { stock, part } = await this.repo.lockStock(
          tx,
          requireTenantId(p),
          w,
          partId,
          true,
        );
        const position = b.positionId
          ? await tx.stockPosition.findFirst({
              where: {
                id: b.positionId,
                stockId: stock.id,
                tenantId: stock.tenantId,
              },
            })
          : null;
        if (b.positionId && !position) throw notFound();
        if (
          !b.positionId &&
          !b.lotNumber &&
          !b.serialNumber &&
          !b.expiresOn &&
          !stock.quantity.eq(decimal(b.expectedQuantity))
        )
          throw conflict(
            'STOCK_CHANGED_DURING_COUNT',
            'Có giao dịch phát sinh sau mốc đếm. Đếm/đối chiếu lại trước khi xác nhận.',
          );
        const trace =
          position?.traceCode || b.serialNumber || b.lotNumber || b.expiresOn;
        const batch = trace
          ? await tx.stockBatch.findUnique({
              where: {
                warehouseId_partId_traceCode: {
                  warehouseId: w,
                  partId,
                  traceCode: trace,
                },
              },
            })
          : null;
        const base = position?.quantity ?? batch?.quantity ?? stock.quantity;
        if (!base.eq(decimal(b.expectedQuantity)))
          throw conflict(
            'STOCK_CHANGED_DURING_COUNT',
            'Số lượng đã thay đổi. Đối chiếu lại.',
          );
        const difference = decimal(b.countedQuantity).minus(base);
        if (difference.eq(0)) return json({ unchanged: true });
        return this.repo.move(tx, {
          tenantId: requireTenantId(p),
          actorId: p.userId,
          key,
          operation: 'ADJUST',
          request: {
            warehouseId: w,
            partId,
            quantity: difference.abs().toFixed(2),
            direction: difference.gt(0) ? 'ADJUST_IN' : 'ADJUST_OUT',
            reasonCode: 'COUNT_VARIANCE',
            note: b.reason,
            ...(position
              ? {
                  shelf: position.shelf,
                  level: position.level,
                  bin: position.bin,
                }
              : {}),
            lotNumber: part.trackingMode === 'LOT' ? trace : b.lotNumber,
            serialNumber:
              part.trackingMode === 'SERIAL' ? trace : b.serialNumber,
            expiresOn:
              batch?.expiresOn?.toISOString().slice(0, 10) ?? b.expiresOn,
          },
        });
      },
    );
  }
}
