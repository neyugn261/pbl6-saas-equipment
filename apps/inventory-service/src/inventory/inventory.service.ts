import { assignedWarehouseId } from '../warehouse/warehouse-scope';
import { assertBranchAccess, staffBranchId } from '@pbl6/auth';
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  Optional,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { requireTenantId, type Principal } from '@pbl6/auth';
import { DisplayNameLookup, type Page } from '@pbl6/service-kit';
import { isUUID } from 'class-validator';
import { Prisma, type InventoryOperation } from '../generated/prisma/client.js';
import {
  InventoryRepository,
  type Movement,
  type OperationContext,
  type OperationName,
  type RequestBusinessContext,
} from './inventory.repository';
import { ReferencesClient } from './references.client';
import {
  conflict,
  assertFractionalUnit,
  decimal,
  fingerprint,
  invalid,
  inventoryUnit,
  json,
  nonEmptyPatch,
  notFound,
} from './policy';
import type {
  AdjustInput,
  InventoryQuery,
  IssueInput,
  PartInput,
  PartPatch,
  PartPricingInput,
  ReturnInput,
  StockMutation,
  WarehouseInput,
  WarehouseReceiptInput,
  ReceiptLine,
  WarehousePatch,
  ConfirmUseInput,
  ReverseUseInput,
  InspectionInput,
  AuditQuery,
} from './dto';
import { requireRequestableWorkOrder } from '../part-requests/requests.policy';

type FulfillmentLink = Required<
  Pick<
    RequestBusinessContext,
    | 'partRequestId'
    | 'partRequestLineId'
    | 'requestVersion'
    | 'custodianUserId'
    | 'handoverReference'
  >
>;
type ReceiptLink = Required<
  Pick<RequestBusinessContext, 'returnRequestId' | 'requestVersion'>
>;

function assertDistinctReceiptLines(lines: ReceiptLine[]) {
  const identities = lines.flatMap((line) =>
    line.sku === undefined
      ? []
      : [
          JSON.stringify([
            line.sku,
            line.lotNumber ?? '',
            line.serialNumber ?? '',
            line.expiresOn ?? '',
            line.shelf?.trim() ?? '',
            line.level?.trim() ?? '',
            line.bin?.trim() ?? '',
          ]),
        ],
  );
  if (new Set(identities).size !== identities.length)
    throw invalid(
      'DUPLICATE_RECEIPT_SKU',
      'Gộp số lượng của cùng mã, lô và vị trí vào một dòng. Có thể nhập cùng phụ tùng ở các vị trí khác nhau.',
    );
}

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);
  constructor(
    private readonly repo: InventoryRepository,
    private readonly refs: ReferencesClient,
    @Optional() private readonly names?: DisplayNameLookup,
  ) {}
  private tenant(p: Principal) {
    if (p.userType !== 'TENANT_STAFF')
      throw new ForbiddenException({
        code: 'STAFF_REQUIRED',
        message: 'Inventory is available to tenant staff only',
      });
    return requireTenantId(p).toLowerCase();
  }
  private async scopedWarehouse(p: Principal, id: string) {
    const warehouse = await this.repo.warehouse(this.tenant(p), id);
    assertBranchAccess(p, warehouse.branchId);
    if (assignedWarehouseId(p) && assignedWarehouseId(p) !== id)
      throw notFound();
    return warehouse;
  }
  private async operationWarehouse(p: Principal, row: InventoryOperation) {
    const request = row.request as unknown as Movement;
    await this.scopedWarehouse(p, request.warehouseId);
  }
  private key(key: string) {
    if (typeof key !== 'string' || !isUUID(key))
      throw new BadRequestException({
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'Idempotency-Key must be a UUID',
      });
    return key.toLowerCase();
  }
  private context(
    p: Principal,
    key: string,
    operation: OperationName,
    request: Movement,
  ): OperationContext {
    return {
      tenantId: this.tenant(p),
      actorId: p.userId,
      key: this.key(key),
      operation,
      request,
    };
  }
  private movement(input: StockMutation): Movement {
    return {
      warehouseId: input.warehouseId.toLowerCase(),
      partId: input.partId.toLowerCase(),
      quantity: decimal(input.quantity, true).toFixed(2),
      ...(input.lotNumber ? { lotNumber: input.lotNumber } : {}),
      ...(input.serialNumber ? { serialNumber: input.serialNumber } : {}),
      ...(input.expiresOn ? { expiresOn: input.expiresOn } : {}),
      ...(input.receivedOn ? { receivedOn: input.receivedOn } : {}),
      ...(input.note === undefined ? {} : { note: input.note }),
      ...(input.documentReference === undefined
        ? {}
        : { documentReference: input.documentReference }),
    };
  }
  parts(p: Principal, q: InventoryQuery) {
    return this.repo.parts(this.tenant(p), q);
  }
  async part(p: Principal, id: string) {
    return json(await this.repo.part(this.tenant(p), id));
  }
  async createPart(p: Principal, input: PartInput) {
    await this.validateModels(p, input.compatibleModels);
    const unit = inventoryUnit(input.unit);
    assertFractionalUnit(unit, input.allowFractional);
    return json(
      await this.repo.createPart(this.tenant(p), { ...input, unit }, p.userId),
    );
  }
  async updatePart(p: Principal, id: string, input: PartPatch) {
    nonEmptyPatch(input);
    await this.validateModels(p, input.compatibleModels);
    return json(
      await this.repo.updatePart(this.tenant(p), id, input, p.userId),
    );
  }
  async pricing(p: Principal, id: string, input: PartPricingInput) {
    if (!p.permissions.has('inventory:manage')) throw new ForbiddenException();
    if (input.costPrice === undefined && input.standardPrice === undefined)
      throw invalid('EMPTY_PRICING', 'Provide at least one price');
    return json(await this.repo.pricing(this.tenant(p), id, input, p.userId));
  }
  async warehouses(p: Principal, q: InventoryQuery) {
    const page = (await this.repo.warehouses(
      this.tenant(p),
      q,
      staffBranchId(p),
      assignedWarehouseId(p),
    )) as unknown as Page<Record<string, unknown> & { branchId: string }>;
    const branches = await this.names?.lookup(
      'branches',
      page.items.map((row) => row.branchId),
      p,
    );
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        branchName: branches?.get(row.branchId.toLowerCase())?.name ?? null,
        branchCode: branches?.get(row.branchId.toLowerCase())?.code ?? null,
      })),
    };
  }
  async warehouse(p: Principal, id: string) {
    return json(await this.scopedWarehouse(p, id));
  }
  async stockGroups(p: Principal, id: string) {
    const warehouse = await this.scopedWarehouse(p, id.toLowerCase());
    return this.repo.stockGroups(this.tenant(p), warehouse.id);
  }
  private requireAdmin(p: Principal) {
    if (!p.roles.includes('TENANT_ADMIN'))
      throw new ForbiddenException({
        code: 'TENANT_ADMIN_REQUIRED',
        message: 'Chỉ Tenant Admin quản trị kho.',
      });
  }
  private async validateModels(p: Principal, ids?: string[]) {
    if (!ids) return;
    for (const id of ids)
      if (!(await this.refs.model(id, p)))
        throw invalid(
          'INVALID_COMPATIBLE_MODEL',
          'Model không thuộc danh mục được phép truy cập.',
        );
  }
  private async activeBranch(id: string, p: Principal) {
    assertBranchAccess(p, id);
    const branch = await this.refs.branch(id, p);
    if (
      !branch ||
      branch.id.toLowerCase() !== id.toLowerCase() ||
      branch.status !== 'ACTIVE'
    )
      throw invalid(
        'INVALID_BRANCH',
        'Branch must exist in this tenant and be ACTIVE',
      );
  }
  async createWarehouse(p: Principal, input: WarehouseInput) {
    this.requireAdmin(p);
    const tenantId = this.tenant(p);
    await this.activeBranch(input.branchId, p);
    return json(
      await this.repo.createWarehouse(
        tenantId,
        {
          ...input,
          branchId: input.branchId.toLowerCase(),
        },
        p.userId,
      ),
    );
  }
  async updateWarehouse(p: Principal, id: string, input: WarehousePatch) {
    this.requireAdmin(p);
    nonEmptyPatch(input);
    const tenantId = this.tenant(p);
    const existing = await this.scopedWarehouse(p, id);
    if (input.status === 'ACTIVE')
      await this.activeBranch(existing.branchId, p);
    return json(await this.repo.updateWarehouse(tenantId, id, input, p.userId));
  }
  async stocks(p: Principal, q: InventoryQuery) {
    const tenantId = this.tenant(p);
    if (q.branchId) assertBranchAccess(p, q.branchId);
    const modelIds =
      q.manufacturerId || q.categoryId
        ? await this.refs.matchingModelIds(p, q.manufacturerId, q.categoryId)
        : undefined;
    return this.repo.stocks(
      tenantId,
      q,
      q.branchId ?? staffBranchId(p),
      assignedWarehouseId(p),
      modelIds,
    );
  }
  ledger(p: Principal, q: InventoryQuery) {
    return this.repo.ledger(
      this.tenant(p),
      q,
      staffBranchId(p),
      assignedWarehouseId(p),
    );
  }
  async threshold(
    p: Principal,
    warehouseId: string,
    partId: string,
    minimum: string,
  ) {
    await this.scopedWarehouse(p, warehouseId);
    return this.repo.threshold(
      this.tenant(p),
      warehouseId,
      partId,
      decimal(minimum).toFixed(2),
      p.userId,
    );
  }
  async receive(p: Principal, key: string, input: StockMutation) {
    await this.scopedWarehouse(p, input.warehouseId);
    this.requireReceiptReference(input);
    if (!input.receivedOn)
      throw invalid('RECEIVED_ON_REQUIRED', 'Nhập ngày thực nhập.');
    if (
      input.receivedOn >
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
    )
      throw invalid('FUTURE_RECEIPT_DATE', 'Ngày thực nhập không ở tương lai.');
    return (
      await this.repo.transact(
        this.context(p, key, 'RECEIVE', this.movement(input)),
      )
    ).response;
  }
  private async prepareReceipt(
    p: Principal,
    warehouseId: string,
    input: WarehouseReceiptInput,
  ) {
    warehouseId = warehouseId.toLowerCase();
    const warehouse = await this.scopedWarehouse(p, warehouseId);
    this.requireReceiptReference(input);
    if (!input.receivedOn)
      throw invalid('RECEIVED_ON_REQUIRED', 'Nhập ngày thực nhập của phiếu.');
    if (
      input.receivedOn >
      new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' })
    )
      throw invalid(
        'FUTURE_RECEIPT_DATE',
        'Ngày thực nhập không được ở tương lai.',
      );
    const catalog = input.lines.some(
      (line) => line.compatibleModelCodes?.length,
    )
      ? await this.refs.modelCatalog(p)
      : [];
    const byCode = new Map<string, Set<string>>();
    for (const item of catalog) {
      const keys = [item.modelCode];
      if (item.manufacturerCode)
        keys.push(`${item.manufacturerCode}:${item.modelCode}`);
      for (const key of keys) {
        const ids = byCode.get(key) ?? new Set<string>();
        byCode.set(key, ids.add(item.id));
      }
    }
    const lineErrors = new Map<number, string>();
    const lines = input.lines.map((line, index) => {
      const codes = [
        ...new Set(line.compatibleModelCodes?.map((code) => code.trim())),
      ];
      const missing = codes.filter((code) => !byCode.has(code));
      const ambiguous = codes.filter(
        (code) => (byCode.get(code)?.size ?? 0) > 1,
      );
      if (codes.length && line.compatibleModels?.length)
        lineErrors.set(
          index,
          'Chỉ dùng một trong hai cột mã model hoặc ID model.',
        );
      else if (missing.length)
        lineErrors.set(index, `Mã model không tồn tại: ${missing.join(', ')}.`);
      else if (ambiguous.length)
        lineErrors.set(
          index,
          `Mã model trùng giữa các hãng: ${ambiguous.join(', ')}. Nhập MÃ_HÃNG:MÃ_MODEL.`,
        );
      return {
        ...line,
        ...(codes.length && !lineErrors.has(index)
          ? {
              compatibleModels: [
                ...new Set(codes.map((code) => [...byCode.get(code)!][0])),
              ],
            }
          : {}),
        quantity: decimal(line.quantity, true).toFixed(2),
        ...(line.unit === undefined ? {} : { unit: inventoryUnit(line.unit) }),
      };
    });
    await this.validateModels(p, [
      ...new Set(input.lines.flatMap((line) => line.compatibleModels ?? [])),
    ]);
    // Several positions may share a SKU. Reject contradictory catalogue values before writing any of them.
    const declarations = new Map<string, Map<string, string>>();
    const conflicts = new Set<string>();
    for (const [index, line] of lines.entries()) {
      if (!line.sku || lineErrors.has(index)) continue;
      const fields = declarations.get(line.sku) ?? new Map<string, string>();
      declarations.set(line.sku, fields);
      for (const key of [
        'name',
        'unit',
        'allowFractional',
        'description',
        'manufacturer',
        'manufacturerCode',
        'specifications',
        'groupName',
        'standardPrice',
        'costPrice',
        'compatibleModels',
        'trackingMode',
        'trackExpiry',
      ] as const) {
        const raw = line[key];
        if (raw === undefined) continue;
        const value = Array.isArray(raw)
          ? [...new Set(raw)].sort().join(',')
          : key === 'standardPrice' || key === 'costPrice'
            ? new Prisma.Decimal(String(raw)).toFixed(2)
            : String(raw).trim();
        if (fields.has(key) && fields.get(key) !== value)
          conflicts.add(line.sku);
        fields.set(key, value);
      }
    }
    lines.forEach((line, index) => {
      if (line.sku && conflicts.has(line.sku) && !lineErrors.has(index))
        lineErrors.set(
          index,
          'Các dòng cùng mã phụ tùng có thông tin hoặc đơn giá khác nhau.',
        );
    });
    return {
      warehouse,
      lineErrors,
      request: {
        warehouseId,
        ...(input.restockId ? { restockId: input.restockId } : {}),
        receivedOn: input.receivedOn,
        note: input.note,
        documentReference: input.documentReference,
        lines,
      },
    };
  }
  async previewReceipt(
    p: Principal,
    warehouseId: string,
    input: WarehouseReceiptInput,
  ) {
    const { warehouse, request, lineErrors } = await this.prepareReceipt(
      p,
      warehouseId,
      input,
    );
    if (warehouse.status !== 'ACTIVE')
      throw invalid('INACTIVE_WAREHOUSE', 'Kho đã ngừng hoạt động.');
    assertDistinctReceiptLines(request.lines);
    return this.repo.previewReceipt(this.tenant(p), request, lineErrors);
  }
  async receiveBatch(
    p: Principal,
    key: string,
    warehouseId: string,
    input: WarehouseReceiptInput,
  ) {
    const { request, lineErrors } = await this.prepareReceipt(
      p,
      warehouseId,
      input,
    );
    const firstError = lineErrors.values().next().value;
    if (firstError) throw invalid('INVALID_RECEIPT_LINE', firstError);
    const operationKey = this.key(key);
    const lines = request.lines.map((line, index) => ({
      ...line,
      sku:
        line.sku ??
        `PT-${fingerprint(operationKey, { index }).slice(0, 12).toUpperCase()}`,
    }));
    assertDistinctReceiptLines(lines);
    return this.repo.receiveBatch(this.tenant(p), p.userId, operationKey, {
      ...request,
      lines,
    });
  }
  private requireReceiptReference(input: {
    documentReference?: string;
    note?: string;
  }) {
    if (!input.documentReference?.trim() && !input.note?.trim())
      throw new BadRequestException({
        code: 'RECEIPT_REFERENCE_REQUIRED',
        message: 'A receipt needs a document reference or explanatory note',
      });
  }
  async adjust(p: Principal, key: string, input: AdjustInput) {
    await this.scopedWarehouse(p, input.warehouseId);
    if (!input.note?.trim())
      throw new BadRequestException({
        code: 'ADJUSTMENT_REASON_REQUIRED',
        message: 'Adjustment requires a reason',
      });
    if (
      (input.reasonCode === 'CORRECTION') !==
      Boolean(input.relatedTransactionId)
    )
      throw invalid(
        'CORRECTION_REFERENCE_REQUIRED',
        'Only CORRECTION must reference an original transaction',
      );
    return (
      await this.repo.transact(
        this.context(p, key, 'ADJUST', {
          ...this.movement(input),
          direction: input.direction,
          reasonCode: input.reasonCode,
          ...(input.relatedTransactionId
            ? { relatedTransactionId: input.relatedTransactionId.toLowerCase() }
            : {}),
        }),
      )
    ).response;
  }
  private async scopedWorkOrder(id: string, p: Principal) {
    const wo = await this.refs.workOrder(id, p);
    if (!wo || wo.id.toLowerCase() !== id.toLowerCase()) throw notFound();
    return wo;
  }
  async usages(p: Principal, workOrderId: string) {
    const tenantId = this.tenant(p);
    await this.scopedWorkOrder(workOrderId, p);
    return this.repo.usages(
      tenantId,
      workOrderId,
      assignedWarehouseId(p) ? staffBranchId(p) : null,
      assignedWarehouseId(p),
    );
  }
  async returnPart(
    p: Principal,
    key: string,
    id: string,
    input: ReturnInput,
    link?: ReceiptLink,
  ) {
    const tenantId = this.tenant(p);
    const usage = await this.repo.usage(tenantId, id);
    await this.scopedWarehouse(p, usage.warehouseId);
    const ctx = this.context(p, key, 'RETURN', {
      warehouseId: usage.warehouseId,
      partId: usage.partId,
      workOrderId: usage.workOrderId,
      workOrderPartId: usage.id,
      quantity: decimal(input.quantity, true).toFixed(2),
      note: input.note,
      condition: input.condition,
    });
    ctx.businessContext = link;
    // Successful retry remains available during an upstream outage; permission
    // is checked afresh by the controller. An uncached return validates scoped WO.
    const cached = await this.repo.cached(ctx);
    if (!cached) await this.scopedWorkOrder(usage.workOrderId, p);
    return (await this.repo.transact(ctx)).response;
  }
  async auditHistory(p: Principal, q: AuditQuery) {
    const history = await this.repo.auditHistory(
      this.tenant(p),
      q,
      staffBranchId(p),
      assignedWarehouseId(p),
    );
    if (q.entityType !== 'PART') return history;
    const page = history as unknown as Page<{ actorId: string }>;
    const actors = await this.names
      ?.lookup(
        'users',
        page.items.map((row) => row.actorId),
        p,
      )
      .catch(() => undefined);
    return {
      ...page,
      items: page.items.map((row) => ({
        ...row,
        actorName: actors?.get(row.actorId.toLowerCase())?.name ?? null,
      })),
    };
  }
  async inspect(p: Principal, key: string, id: string, input: InspectionInput) {
    const original = await this.repo.transaction(this.tenant(p), id);
    await this.scopedWarehouse(p, original.warehouseId);
    const ctx = this.context(p, key, 'INSPECT', {
      warehouseId: original.warehouseId,
      partId: original.partId,
      quantity: decimal(input.quantity, true).toFixed(2),
      relatedTransactionId: original.id,
      ...(original.referenceType === 'WORK_ORDER' && original.referenceId
        ? { workOrderId: original.referenceId }
        : {}),
      disposition: input.disposition,
      note: input.note,
    });
    return (await this.repo.transact(ctx)).response;
  }
  async confirmUse(
    p: Principal,
    key: string,
    id: string,
    input: ConfirmUseInput,
    supportTransferId?: string,
  ) {
    const tenantId = this.tenant(p);
    const usage = await this.repo.usage(tenantId, id);
    if (!p.roles.includes('TECHNICIAN'))
      await this.scopedWarehouse(p, usage.warehouseId);
    const ctx = this.context(p, key, 'CONFIRM_USE', {
      warehouseId: usage.warehouseId,
      partId: usage.partId,
      workOrderPartId: usage.id,
      workOrderId: usage.workOrderId,
      quantity: decimal(input.quantity, true).toFixed(2),
      serviceReportId: input.serviceReportId.toLowerCase(),
      customerReason: input.customerReason,
      removedPartDisposition: input.removedPartDisposition,
      ...(input.removedPartNote
        ? { removedPartNote: input.removedPartNote }
        : {}),
      ...(input.note ? { note: input.note } : {}),
    });
    if (supportTransferId) ctx.businessContext = { supportTransferId };
    const wo = await this.refs.workOrderDetail(usage.workOrderId, p);
    if (!wo || wo.id !== usage.workOrderId) throw notFound();
    const assignments = await this.refs.assignments(usage.workOrderId, p);
    const assignment = Array.isArray(assignments)
      ? assignments.find(
          (row) =>
            row.technicianUserId === p.userId &&
            row.status ===
              (wo.status === 'COMPLETED' ? 'COMPLETED' : 'ACCEPTED'),
        )
      : undefined;
    if (!assignment)
      throw new ForbiddenException({
        code: 'ASSIGNED_TECHNICIAN_REQUIRED',
        message:
          'Only the technician assigned to the completed report may confirm actual use',
      });
    const cached = await this.repo.cached(ctx);
    if (cached) return cached.response;
    if (wo.status !== 'COMPLETED')
      throw conflict(
        'COMPLETED_REPORT_REQUIRED',
        'Confirm actual use against a completed work order and report',
      );
    const report = await this.refs.serviceReport(usage.workOrderId, p);
    if (
      !report ||
      report.id !== ctx.request.serviceReportId ||
      report.workOrderId !== usage.workOrderId ||
      report.technicianId !== assignment.technicianId
    )
      throw invalid(
        'INVALID_SERVICE_REPORT',
        'Service Report must belong to this Work Order and assigned technician',
      );
    if (!wo.equipmentId || !wo.customerId || !wo.workOrderNo)
      throw invalid(
        'INVALID_WORK_ORDER_REFERENCE',
        'Equipment and customer association must be supplied by Work Order',
      );
    if (
      input.removedPartDisposition !== 'NOT_APPLICABLE' &&
      !input.removedPartNote
    )
      throw invalid(
        'REMOVED_PART_NOTE_REQUIRED',
        'Describe the removed component and its disposition',
      );
    return (
      await this.repo.recordUse(ctx, {
        workOrderId: wo.id,
        equipmentId: wo.equipmentId,
        customerId: wo.customerId,
        workOrderNo: wo.workOrderNo,
        serviceReportId: report.id,
      })
    ).response;
  }
  async reverseUse(
    p: Principal,
    key: string,
    id: string,
    input: ReverseUseInput,
  ) {
    const original = await this.repo.confirmation(this.tenant(p), id);
    const usage = await this.repo.usage(
      this.tenant(p),
      original.workOrderPartId,
    );
    await this.scopedWarehouse(p, usage.warehouseId);
    const ctx = this.context(p, key, 'REVERSE_USE', {
      warehouseId: usage.warehouseId,
      partId: usage.partId,
      workOrderId: usage.workOrderId,
      workOrderPartId: usage.id,
      quantity: original.quantity.toFixed(2),
      reversesId: original.id,
      note: input.note,
    });
    const cached = await this.repo.cached(ctx);
    if (cached) return cached.response;
    await this.scopedWorkOrder(usage.workOrderId, p);
    return (
      await this.repo.recordUse(ctx, {
        workOrderId: original.workOrderId,
        equipmentId: original.equipmentId,
        customerId: original.customerId,
        serviceReportId: original.serviceReportId,
        workOrderNo: original.workOrderNo,
      })
    ).response;
  }
  async serviceParts(p: Principal, equipmentId: string, q: InventoryQuery) {
    equipmentId = equipmentId.toLowerCase();
    const tenantId = requireTenantId(p).toLowerCase();
    const equipment = await this.refs.equipment(equipmentId, p);
    if (
      !equipment ||
      equipment.id.toLowerCase() !== equipmentId ||
      (p.userType === 'CUSTOMER' &&
        equipment.customerId.toLowerCase() !== p.customerId?.toLowerCase())
    )
      throw notFound();
    return this.repo.serviceParts(
      tenantId,
      equipmentId,
      equipment.customerId.toLowerCase(),
      q,
    );
  }
  async issue(
    p: Principal,
    key: string,
    workOrderId: string,
    input: IssueInput,
    link?: FulfillmentLink,
  ) {
    if (
      (input.unitCost !== undefined) !==
      (input.unitCostCurrency !== undefined)
    )
      throw invalid(
        'COST_CURRENCY_REQUIRED',
        'Internal reference cost and currency must be supplied together; omit both when unknown',
      );
    const warehouse = await this.scopedWarehouse(p, input.warehouseId);
    const ctx = this.context(p, key, 'ISSUE', {
      ...this.movement(input),
      workOrderId: workOrderId.toLowerCase(),
      ...(input.unitCost === undefined
        ? {}
        : {
            unitCost: decimal(input.unitCost, false, true).toFixed(2),
            unitCostCurrency: input.unitCostCurrency,
          }),
    });
    ctx.businessContext = link;
    const cached = await this.repo.cached(ctx);
    if (cached && cached.state !== 'PENDING') return this.settle(p, cached);
    const wo = await this.scopedWorkOrder(workOrderId, p);
    if (wo.branchId !== warehouse.branchId)
      throw invalid(
        'WAREHOUSE_BRANCH_MISMATCH',
        'Choose a warehouse from the Work Order branch',
      );
    if (link) await this.validateFulfillmentRecipient(p, ctx);
    await this.repo.prepareIssue(ctx);
    return this.runIssue(p, ctx);
  }
  async issueSupport(p: Principal, id: string, expectedVersion: number) {
    const tenantId = this.tenant(p);
    const transfer = await this.repo.db.warehouseTransfer.findFirst({
      where: { tenantId, id },
    });
    if (
      !transfer ||
      assignedWarehouseId(p) !== transfer.sourceWarehouseId ||
      transfer.deliveryMode !== 'TECHNICIAN' ||
      !transfer.workOrderId
    )
      throw notFound();
    const cached = await this.repo.db.inventoryOperation.findUnique({
      where: { tenantId_key: { tenantId, key: id } },
    });
    if (cached) return this.retry(p, id);
    if (transfer.version !== expectedVersion || transfer.status !== 'APPROVED')
      throw conflict('TRANSFER_CHANGED', 'Tải lại phiếu trước khi xuất.');
    const source = await this.repo.warehouse(
      tenantId,
      transfer.sourceWarehouseId,
    );
    const destination = await this.repo.warehouse(
      tenantId,
      transfer.destinationWarehouseId,
    );
    const request = await this.repo.db.partRequest.findFirst({
      where: { tenantId, id: transfer.partRequestId!, status: 'OPEN' },
      include: { lines: true },
    });
    const line = request?.lines.find((l) => l.partId === transfer.partId);
    if (!request || !line)
      throw conflict('REQUEST_NOT_OPEN', 'Phiếu xin cấp không còn hợp lệ.');
    const ctx: OperationContext = {
      tenantId,
      actorId: p.userId,
      key: id,
      operation: 'ISSUE',
      request: {
        warehouseId: source.id,
        partId: transfer.partId,
        workOrderId: transfer.workOrderId,
        quantity: transfer.quantityApproved.toFixed(2),
        ...(transfer.lotNumber ? { lotNumber: transfer.lotNumber } : {}),
        ...(transfer.serialNumber
          ? { serialNumber: transfer.serialNumber }
          : {}),
        ...(transfer.expiresOn
          ? { expiresOn: transfer.expiresOn.toISOString().slice(0, 10) }
          : {}),
        documentReference: transfer.transferNo,
      },
      businessContext: {
        partRequestId: request.id,
        partRequestLineId: line.id,
        requestVersion: request.version,
        supportTransferId: id,
        supportBranchId: destination.branchId,
        supportSourceBranchId: source.branchId,
        custodianUserId: transfer.technicianUserId!,
        handoverReference: transfer.transferNo,
      },
    };
    await this.repo.prepareIssue(ctx);
    return this.runIssue(p, ctx);
  }
  private async validateFulfillmentRecipient(
    p: Principal,
    ctx: OperationContext,
  ) {
    const request = ctx.request;
    const wo = await this.refs.workOrderDetail(request.workOrderId!, p);
    if (!wo || wo.id.toLowerCase() !== request.workOrderId) throw notFound();
    assertBranchAccess(p, wo.branchId);
    requireRequestableWorkOrder(wo.status);
    if (
      wo.currentAssignment?.status !== 'ACCEPTED' ||
      wo.currentAssignment.technicianUserId.toLowerCase() !==
        ctx.businessContext?.custodianUserId
    )
      throw conflict(
        'CUSTODIAN_NOT_CURRENT_TECHNICIAN',
        'Record the actual current accepted Technician receiving the parts; reconcile an old pending issue before creating a replacement',
      );
  }
  private async reserveLine(p: Principal, operation: InventoryOperation) {
    const reservation = await this.refs.reserve(
      operation.workOrderId!,
      { requestId: operation.key, fingerprint: operation.fingerprint },
      p,
    );
    if (reservation.state !== 'HELD')
      throw new ServiceUnavailableException({
        code: 'RESERVATION_STATE_CONFLICT',
        message:
          'Reservation is not held; reconcile this operation before starting another issue',
      });
  }
  // Every line has its own WO proof. A retry or abort of any member must
  // process the complete group under the same ordered locks.
  async runHandover(p: Principal, member: InventoryOperation, abort = false) {
    const group = (member.businessContext as RequestBusinessContext)
      .handoverKey!;
    const root =
      member.key === group
        ? member
        : await this.repo.operation(member.tenantId, group);
    const keys = (root.businessContext as RequestBusinessContext).handoverKeys!;
    const rows = await this.repo.db.inventoryOperation.findMany({
      where: { tenantId: member.tenantId, key: { in: keys } },
    });
    const contexts: OperationContext[] = keys.map((key) => {
      const row = rows.find((r) => r.key === key);
      const b = row?.businessContext as RequestBusinessContext | null;
      if (
        !row ||
        b?.handoverKey !== group ||
        row.workOrderId !== root.workOrderId
      )
        throw notFound();
      return {
        key,
        tenantId: row.tenantId,
        actorId: row.actorId,
        executedBy: p.userId,
        operation: 'ISSUE',
        request: row.request as unknown as Movement,
        businessContext: b,
      };
    });
    const reserve = async (row: InventoryOperation) => {
      if (row.key === group)
        await this.validateFulfillmentRecipient(p, contexts[0]);
      await this.reserveLine(p, row);
    };
    let completed: InventoryOperation[];
    try {
      completed = await this.repo.handover(
        contexts,
        reserve,
        abort
          ? {
              status: 409,
              body: {
                code: 'ISSUE_ABORTED',
                message: 'Đã hủy thao tác bàn giao.',
              },
            }
          : undefined,
      );
    } catch (e) {
      if (
        !(e instanceof HttpException) ||
        ![400, 404, 409, 422].includes(e.getStatus())
      )
        throw e;
      completed = await this.repo.handover(contexts, reserve, {
        status: e.getStatus(),
        body: json(e.getResponse()),
      });
    }
    let result = member;
    for (const row of completed) {
      const settled = await this.settle(p, row);
      if (row.key === member.key) result = settled;
    }
    return result;
  }
  private async runIssue(p: Principal, ctx: OperationContext) {
    let row: InventoryOperation;
    try {
      row = await this.repo.issue(
        { ...ctx, executedBy: p.userId },
        async (operation) => {
          if (
            ctx.businessContext?.partRequestId &&
            !ctx.businessContext.supportTransferId
          )
            await this.validateFulfillmentRecipient(p, ctx);
          await this.reserveLine(p, operation);
        },
      );
    } catch (error) {
      if (
        error instanceof HttpException &&
        [400, 404, 409, 422].includes(error.getStatus())
      ) {
        row = await this.repo.abortIssue(
          { ...ctx, executedBy: p.userId },
          error.getStatus(),
          json(error.getResponse()),
        );
      } else throw error; // Timeouts/unknown commit outcomes stay PENDING; never release on a timer.
    }
    return this.settle(p, row);
  }
  private async settle(p: Principal, row: InventoryOperation) {
    if (row.state === 'PENDING' || row.reservationSettledAt) return row;
    try {
      const result = await this.refs.settle(
        row.workOrderId!,
        {
          requestId: row.key,
          fingerprint: row.fingerprint,
          outcome: row.state as 'COMMITTED' | 'ABORTED',
        },
        p,
      );
      const expected = row.state === 'COMMITTED' ? 'COMMITTED' : 'RELEASED';
      if (result.state !== expected)
        throw new Error('Reservation settlement state mismatch');
      await this.repo.settled(row, p.userId);
      return this.repo.operation(row.tenantId, row.key);
    } catch {
      // Stock success stays success. The proof/read endpoint exposes the durable
      // pending settlement; WO must continue blocking terminal transitions.
      this.logger.warn({
        msg: 'Inventory reservation settlement requires retry',
        key: row.key,
        workOrderId: row.workOrderId,
        state: row.state,
      });
      return row;
    }
  }
  async operation(p: Principal, key: string) {
    const row = await this.repo.operation(this.tenant(p), this.key(key));
    await this.operationWarehouse(p, row);
    if (row.operation !== 'ISSUE') throw notFound();
    return json(this.repo.proof(row));
  }
  operations(p: Principal, q: InventoryQuery) {
    return this.repo.operations(
      this.tenant(p),
      q,
      staffBranchId(p),
      assignedWarehouseId(p),
    );
  }
  async retry(p: Principal, key: string) {
    const row = await this.repo.operation(this.tenant(p), this.key(key));
    await this.operationWarehouse(p, row);
    if (row.operation !== 'ISSUE')
      throw conflict(
        'NOT_AN_ISSUE_OPERATION',
        'Only issue reservations require recovery',
      );
    if ((row.businessContext as RequestBusinessContext|null)?.handoverKey) return this.runHandover(p,row);
    return this.runIssue(p, {
      tenantId: row.tenantId,
      key: row.key,
      actorId: row.actorId,
      operation: 'ISSUE',
      request: row.request as unknown as Movement,
      businessContext:
        (row.businessContext as RequestBusinessContext | null) ?? undefined,
    });
  }
  async abort(p: Principal, key: string) {
    const row = await this.repo.operation(this.tenant(p), this.key(key));
    await this.operationWarehouse(p, row);
    if (row.operation !== 'ISSUE' || row.state === 'COMMITTED')
      throw conflict(
        'OPERATION_NOT_ABORTABLE',
        'Committed stock cannot be cancelled; use a return transaction',
      );
    const request = row.request as unknown as Movement;
    if (fingerprint('ISSUE', request) !== row.fingerprint)
      throw conflict(
        'OPERATION_CORRUPT',
        'Operation must be reconciled by an operator',
      );
    if ((row.businessContext as RequestBusinessContext|null)?.handoverKey) return this.runHandover(p,row,true);
    const aborted = await this.repo.abortIssue(
      {
        tenantId: row.tenantId,
        key: row.key,
        actorId: row.actorId,
        operation: 'ISSUE',
        request,
        businessContext:
          (row.businessContext as RequestBusinessContext | null) ?? undefined,
        executedBy: p.userId,
      },
      409,
      {
        code: 'OPERATION_ABORTED',
        message: 'Issue was aborted before stock commit',
      },
    );
    if (aborted.state === 'COMMITTED')
      throw conflict(
        'OPERATION_NOT_ABORTABLE',
        'Issue already committed; use a return transaction',
      );
    return this.settle(p, aborted);
  }
}
