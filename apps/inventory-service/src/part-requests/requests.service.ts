import { randomUUID } from 'node:crypto';
import { Prisma } from '../generated/prisma/client.js';
import { allocationPlan } from './handover';
import { assertRequestVersion } from './requests.policy';
import type {
  OperationContext,
  RequestBusinessContext,
} from '../inventory/inventory.repository';
import { conflict } from '../inventory/policy';
import type { CompatibleQuery, HandoverInput } from './requests.dto';
import { DisplayNameLookup } from '@pbl6/service-kit';
import { assignedWarehouseId } from '../warehouse/warehouse-scope';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Optional,
} from '@nestjs/common';
import {
  assertBranchAccess,
  requireTenantId,
  staffBranchId,
  type Principal,
} from '@pbl6/auth';
import { isUUID } from 'class-validator';
import { InventoryRepository } from '../inventory/inventory.repository';
import { InventoryService } from '../inventory/inventory.service';
import {
  ReferencesClient,
  type WorkOrderReference,
} from '../inventory/references.client';
import {
  decimal,
  fingerprint,
  invalid,
  json,
  notFound,
} from '../inventory/policy';
import {
  InventoryRequestsRepository,
  partRequestView,
  returnRequestView,
  type RequestScope,
} from './requests.repository';
import {
  requireDecisionActor,
  requireRequestableWorkOrder,
  requireRequestCreator,
  wideRequestRead,
  type RequestAction,
} from './requests.policy';
import type {
  CreatePartRequestInput,
  CreateReturnRequestInput,
  FulfillmentInput,
  RequestDecisionInput,
  RequestQuery,
  ReturnReceiptInput,
} from './requests.dto';

@Injectable()
export class InventoryRequestsService {
  constructor(
    private readonly repo: InventoryRequestsRepository,
    private readonly inventoryRepo: InventoryRepository,
    private readonly inventory: InventoryService,
    private readonly refs: ReferencesClient,
    @Optional() private readonly names?: DisplayNameLookup,
  ) {}
  private scope(p: Principal): RequestScope {
    if (p.userType !== 'TENANT_STAFF')
      throw new ForbiddenException({
        code: 'STAFF_REQUIRED',
        message: 'Internal inventory requests require tenant staff',
      });
    const branchId = staffBranchId(p);
    return {
      tenantId: requireTenantId(p).toLowerCase(),
      ...(branchId ? { branchId: branchId.toLowerCase() } : {}),
      ...(assignedWarehouseId(p)
        ? { warehouseId: assignedWarehouseId(p) }
        : {}),
    };
  }
  private command(p: Principal, key: string, kind: string, payload: unknown) {
    const scope = this.scope(p);
    if (typeof key !== 'string' || !isUUID(key))
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'Idempotency-Key must be a UUID',
      });
    return {
      tenantId: scope.tenantId,
      actorId: p.userId.toLowerCase(),
      key: key.toLowerCase(),
      fingerprint: fingerprint(kind, {
        actorId: p.userId.toLowerCase(),
        payload,
      }),
    };
  }
  private async workOrder(p: Principal, id: string) {
    const wo = await this.refs.workOrderDetail(id, p);
    if (!wo || wo.id.toLowerCase() !== id) throw notFound();
    assertBranchAccess(p, wo.branchId);
    return wo;
  }
  private assigned(p: Principal, wo: WorkOrderReference) {
    return (
      wo.currentAssignment?.technicianUserId.toLowerCase() ===
        p.userId.toLowerCase() && wo.currentAssignment.status === 'ACCEPTED'
    );
  }
  private async modelId(p: Principal, wo: WorkOrderReference) {
    if (!wo.equipmentId) throw notFound();
    const equipment = await this.refs.equipment(wo.equipmentId, p);
    if (!equipment?.modelId || equipment.customerId !== wo.customerId)
      throw invalid(
        'MODEL_REQUIRED',
        'Không xác định được model của thiết bị.',
      );
    return equipment.modelId;
  }
  async compatible(p: Principal, id: string, q: CompatibleQuery) {
    requireRequestCreator(p);
    const wo = await this.workOrder(p, id.toLowerCase());
    if (!p.permissions.has('work_order:manage') && !this.assigned(p, wo))
      throw notFound();
    if (!wo.branchId) throw notFound();
    const modelId = await this.modelId(p, wo);
    const { tenantId } = this.scope(p);
    const db = this.inventoryRepo.db;
    const warehouses = await db.warehouse.findMany({
      where: {
        tenantId,
        branchId: wo.branchId,
        status: 'ACTIVE',
        id: q.warehouseId,
      },
    });
    if (q.warehouseId && !warehouses.length) throw notFound();
    const warehouse = warehouses.length === 1 ? warehouses[0] : undefined;
    const where: Prisma.PartWhereInput = {
      tenantId,
      status: 'ACTIVE',
      compatibleModels: { has: modelId },
      ...(q.q
        ? {
            OR: [
              { name: { contains: q.q, mode: 'insensitive' } },
              { sku: { contains: q.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const [items, total] = await db.$transaction([
      db.part.findMany({
        where,
        select: {
          id: true,
          name: true,
          sku: true,
          unit: true,
          allowFractional: true,
          status: true,
          standardPrice: true,
          currency: true,
        },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      db.part.count({ where }),
    ]);
    const plan = warehouse
      ? await allocationPlan(
          db,
          tenantId,
          warehouse.id,
          items.map((r) => ({
            partId: r.id,
            quantityAvailableToFulfill: new Prisma.Decimal(0),
          })),
        )
      : null;
    return json({
      items: items.map((r, i) => ({
        ...r,
        stockAvailable: plan?.picks[i].stockAvailable ?? null,
      })),
      total,
      page: q.page,
      pageSize: q.pageSize,
      warehouses: warehouses.map(({ id, name }) => ({ id, name })),
    });
  }
  async createPartRequest(
    p: Principal,
    key: string,
    workOrderId: string,
    input: CreatePartRequestInput,
  ) {
    requireRequestCreator(p);
    workOrderId = workOrderId.toLowerCase();
    const normalized = {
      warehouseId: input.warehouseId?.toLowerCase(),
      reason: input.reason,
      lines: input.lines
        .map((line) => ({
          partId: line.partId.toLowerCase(),
          quantity: decimal(line.quantity, true).toFixed(2),
        }))
        .sort((a, b) => a.partId.localeCompare(b.partId)),
    };
    const ctx = this.command(p, key, 'CREATE_PART_REQUEST', {
      workOrderId,
      ...normalized,
    });
    const cached = await this.repo.cachedCommand(ctx);
    if (cached) {
      assertBranchAccess(p, cached.branchId as string);
      return cached;
    }
    const wo = await this.workOrder(p, workOrderId);
    requireRequestableWorkOrder(wo.status);
    if (wo.onsiteManaged) {
      const visit = wo.onsite;
      if (
        visit?.step !== 'SUBMITTING' ||
        visit.key !== ctx.key ||
        !this.assigned(p, wo) ||
        visit.warehouseId !== normalized.warehouseId ||
        !visit.demand?.length ||
        visit.demand.length !== normalized.lines.length ||
        !visit.demand.every((item) =>
          normalized.lines.some(
            (line) =>
              line.partId === item.partId &&
              decimal(line.quantity, true).eq(item.quantity),
          ),
        )
      )
        throw invalid(
          'ONSITE_DEMAND_REQUIRED',
          'Phiếu phải khớp phương án tại hiện trường.',
        );
    }
    if (!p.permissions.has('work_order:manage') && !this.assigned(p, wo))
      throw new ForbiddenException({
        code: 'ASSIGNED_TECHNICIAN_REQUIRED',
        message: 'Only the current accepted Technician may request these parts',
      });
    if (!wo.branchId || !wo.equipmentId || !wo.customerId || !wo.workOrderNo)
      throw invalid(
        'INVALID_WORK_ORDER_REFERENCE',
        'Work Order must supply branch, equipment, customer and business number',
      );
    const warehouses = await this.inventoryRepo.db.warehouse.findMany({
      where: {
        tenantId: ctx.tenantId,
        branchId: wo.branchId!,
        status: 'ACTIVE',
      },
    });
    const selected = normalized.warehouseId
      ? warehouses.find((w) => w.id === normalized.warehouseId)
      : warehouses.length === 1
        ? warehouses[0]
        : null;
    if (!selected)
      throw invalid(
        'REQUEST_WAREHOUSE_REQUIRED',
        'Chọn kho xử lý phiếu trong chi nhánh của lệnh.',
      );
    const modelId = await this.modelId(p, wo);
    return this.repo.createPartRequest(
      ctx,
      wo,
      { ...normalized, warehouseId: selected.id },
      modelId,
    );
  }
  private async readablePart(p: Principal, id: string) {
    const row = await this.repo.partRequest(this.scope(p), id.toLowerCase());
    if (!wideRequestRead(p) && row.requestedBy !== p.userId.toLowerCase()) {
      if (!p.permissions.has('work_order:execute')) throw notFound();
      const wo = await this.workOrder(p, row.workOrderId);
      if (!this.assigned(p, wo)) throw notFound();
    }
    return row;
  }
  async partRequest(p: Principal, id: string) {
    const row = await this.readablePart(p, id);
    const view = partRequestView(row);
    const actions: string[] = [];
    if (row.status === 'OPEN' && !view.pendingRecovery) {
      if (p.permissions.has('inventory:issue')) actions.push('fulfill');
      if (p.permissions.has('work_order:manage')) actions.push('close');
      if (view.fulfillmentStatus === 'NOT_ISSUED') {
        if (p.permissions.has('work_order:manage')) actions.push('reject');
        if (
          p.permissions.has('work_order:manage') ||
          (p.permissions.has('work_order:execute') &&
            row.requestedBy === p.userId.toLowerCase())
        )
          actions.push('cancel');
      }
    }
    const plan =
      actions.includes('fulfill') && row.warehouseId
        ? await allocationPlan(
            this.inventoryRepo.db,
            row.tenantId,
            row.warehouseId,
            view.lines,
          )
        : null;
    const totals = assignedWarehouseId(p)
      ? await this.repo.reconciliation(row)
      : [];
    const names = await this.names?.lookup(
      'users',
      totals.flatMap((line) =>
        line.receipts.map((receipt) => receipt.custodianUserId),
      ),
      p,
    );
    return json({
      ...view,
      planId: plan?.planId,
      lines: view.lines.map((line, i) => {
        const pick = plan?.picks[i];
        const match = totals.find((total) => total.id === line.id);
        if (!match) return { ...line, ...pick };
        return {
          ...line,
          ...pick,
          quantityHeld: match.quantityHeld,
          quantityReturned: match.quantityReturned,
          recipients: match.receipts.map((receipt) => ({
            name: receipt.custodianUserId
              ? names?.get(receipt.custodianUserId)?.name
              : null,
            reference: receipt.handoverReference,
          })),
        };
      }),
      allowedActions: actions,
      fulfillmentRequiresLiveWorkOrderValidation: true,
    });
  }
  async partRequests(p: Principal, q: RequestQuery) {
    const scope = this.scope(p);
    if (!wideRequestRead(p)) {
      scope.requestedBy = p.userId.toLowerCase();
      if (q.workOrderId && p.permissions.has('work_order:execute')) {
        const wo = await this.workOrder(p, q.workOrderId.toLowerCase());
        if (this.assigned(p, wo)) delete scope.requestedBy;
      }
    }
    return this.repo.partRequests(scope, q);
  }
  async handover(p: Principal, key: string, id: string, input: HandoverInput) {
    const row = await this.readablePart(p, id);
    const warehouseId = row.warehouseId;
    if (!warehouseId || warehouseId !== assignedWarehouseId(p))
      throw notFound();
    const cmd = this.command(p, key, 'HANDOVER', input);
    const replay = (
      op: Awaited<ReturnType<InventoryRepository['operation']>>,
    ) => {
      const b = op.businessContext as RequestBusinessContext | null;
      if (
        b?.handoverKey !== cmd.key ||
        b.partRequestId !== row.id ||
        b.requestVersion !== input.expectedVersion ||
        b.custodianUserId !== input.custodianUserId ||
        b.planId !== input.planId ||
        op.actorId !== cmd.actorId
      )
        throw conflict(
          'IDEMPOTENCY_KEY_REUSED',
          'Mã thao tác đã được sử dụng.',
        );
      return this.inventory.runHandover(p, op);
    };
    const cached = await this.inventoryRepo.db.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId: cmd.tenantId, key: cmd.key } },
    });
    if (cached) return replay(cached);
    assertRequestVersion(row, input.expectedVersion);
    const view = partRequestView(row);
    if (view.pendingRecovery)
      throw conflict('REQUEST_PENDING_ISSUE', 'Phiếu đang chờ đối soát.');
    const plan = await allocationPlan(
      this.inventoryRepo.db,
      cmd.tenantId,
      warehouseId,
      view.lines,
    );
    if (plan.picks.some((r) => !r.enough) || plan.planId !== input.planId)
      throw conflict(
        'STOCK_CHANGED',
        'Tồn kho hoặc lô hàng đã thay đổi. Hãy tải lại phiếu.',
      );
    const contexts: OperationContext[] = [];
    for (const pick of plan.picks.sort((a, b) =>
      a.partId.localeCompare(b.partId),
    )) {
      const line = view.lines.find((l) => l.partId === pick.partId)!;
      for (const allocation of pick.allocations) {
        contexts.push({
          tenantId: cmd.tenantId,
          actorId: cmd.actorId,
          key: contexts.length ? randomUUID() : cmd.key,
          operation: 'ISSUE',
          request: {
            warehouseId,
            workOrderId: row.workOrderId,
            partId: line.partId,
            ...allocation,
          },
          businessContext: {
            partRequestId: row.id,
            partRequestLineId: line.id,
            requestVersion: input.expectedVersion + contexts.length,
            custodianUserId: input.custodianUserId,
            handoverReference: row.requestNo,
            handoverKey: cmd.key,
            planId: input.planId,
          },
        });
      }
    }
    if (!contexts.length) throw notFound();
    contexts[0].businessContext!.handoverKeys = contexts.map((c) => c.key);
    return replay(await this.inventoryRepo.prepareHandover(contexts));
  }
  async fulfill(
    p: Principal,
    key: string,
    id: string,
    input: FulfillmentInput,
  ) {
    const row = await this.readablePart(p, id);
    const line = row.lines.find(
      (item) => item.id === input.lineId.toLowerCase(),
    );
    if (!line || row.warehouseId !== input.warehouseId) throw notFound();
    return this.inventory.issue(
      p,
      key,
      row.workOrderId,
      {
        warehouseId: input.warehouseId,
        partId: line.partId,
        quantity: input.quantity,
        lotNumber: input.lotNumber,
        serialNumber: input.serialNumber,
        expiresOn: input.expiresOn,
        ...(input.note ? { note: input.note } : {}),
      },
      {
        partRequestId: row.id,
        partRequestLineId: line.id,
        requestVersion: input.expectedVersion,
        custodianUserId: input.custodianUserId.toLowerCase(),
        handoverReference: input.handoverReference,
      },
    );
  }
  async decidePart(
    p: Principal,
    id: string,
    action: RequestAction,
    input: RequestDecisionInput,
  ) {
    const row = await this.readablePart(p, id);
    if (action !== 'cancel' && !p.permissions.has('work_order:manage'))
      throw new ForbiddenException();
    requireDecisionActor(p, action, row.requestedBy);
    await this.repo.decidePartRequest(
      this.scope(p),
      p.userId.toLowerCase(),
      row.id,
      action,
      input,
    );
    return this.partRequest(p, row.id);
  }
  async createReturnRequest(
    p: Principal,
    key: string,
    usageId: string,
    input: CreateReturnRequestInput,
  ) {
    requireRequestCreator(p);
    usageId = usageId.toLowerCase();
    const scope = this.scope(p);
    const normalized = {
      ...input,
      quantity: decimal(input.quantity, true).toFixed(2),
    };
    const ctx = this.command(p, key, 'CREATE_RETURN_REQUEST', {
      usageId,
      ...normalized,
    });
    const cached = await this.repo.cachedCommand(ctx);
    if (cached) {
      assertBranchAccess(p, cached.branchId as string);
      return cached;
    }
    const usage = await this.inventoryRepo.usage(scope.tenantId, usageId);
    const warehouse = await this.inventoryRepo.warehouse(
      scope.tenantId,
      usage.warehouseId,
    );
    assertBranchAccess(p, warehouse.branchId);
    if (
      !p.permissions.has('work_order:manage') &&
      usage.custodianUserId !== p.userId.toLowerCase()
    )
      throw new ForbiddenException({
        code: 'ORIGINAL_CUSTODIAN_REQUIRED',
        message:
          'The original recorded recipient remains responsible for return after reassignment',
      });
    return this.repo.createReturnRequest(
      ctx,
      usageId,
      normalized,
      scope.branchId,
    );
  }
  private returnScope(p: Principal) {
    return {
      ...this.scope(p),
      ...(!wideRequestRead(p) ? { requestedBy: p.userId.toLowerCase() } : {}),
    };
  }
  async returnRequest(p: Principal, id: string) {
    const row = await this.repo.returnRequest(
      this.returnScope(p),
      id.toLowerCase(),
    );
    const view = returnRequestView(row);
    const actions: string[] = [];
    if (row.status === 'OPEN') {
      if (
        p.permissions.has('inventory:issue') &&
        view.quantityReceivableNow.gt(0)
      )
        actions.push('receive');
      if (
        p.permissions.has('inventory:issue') ||
        p.permissions.has('work_order:manage')
      )
        actions.push('close');
      if (
        view.quantityReceived.eq(0) &&
        (p.permissions.has('work_order:manage') ||
          (p.permissions.has('work_order:execute') &&
            row.custodianUserId === p.userId.toLowerCase()))
      )
        actions.push('cancel');
    }
    return json({ ...view, allowedActions: actions });
  }
  returnRequests(p: Principal, q: RequestQuery) {
    return this.repo.returnRequests(this.returnScope(p), q);
  }
  async receipt(
    p: Principal,
    key: string,
    id: string,
    input: ReturnReceiptInput,
  ) {
    const row = await this.repo.returnRequest(
      this.returnScope(p),
      id.toLowerCase(),
    );
    return this.inventory.returnPart(
      p,
      key,
      row.workOrderPartId,
      {
        quantity: input.quantity,
        condition: input.condition,
        note: input.note,
      },
      { returnRequestId: row.id, requestVersion: input.expectedVersion },
    );
  }
  async decideReturn(
    p: Principal,
    id: string,
    action: 'cancel' | 'close',
    input: RequestDecisionInput,
  ) {
    const row = await this.repo.returnRequest(
      this.returnScope(p),
      id.toLowerCase(),
    );
    requireDecisionActor(p, action, row.custodianUserId);
    await this.repo.decideReturnRequest(
      this.scope(p),
      p.userId.toLowerCase(),
      row.id,
      action,
      input,
    );
    return this.returnRequest(p, row.id);
  }
  async history(
    p: Principal,
    kind: 'PART_REQUEST' | 'RETURN_REQUEST',
    id: string,
    q: RequestQuery,
  ) {
    if (kind === 'PART_REQUEST') await this.readablePart(p, id);
    else await this.repo.returnRequest(this.returnScope(p), id.toLowerCase());
    return this.repo.history(this.scope(p).tenantId, kind, id.toLowerCase(), q);
  }
}
