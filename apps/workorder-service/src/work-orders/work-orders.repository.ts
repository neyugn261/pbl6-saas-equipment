import { branchWhere, staffBranchId, assertBranchAccess } from '@pbl6/auth';
import { Injectable } from '@nestjs/common';
import { type Principal, requireTenantId } from '@pbl6/auth';
import {
  enqueueEvent,
  Events,
  type WorkOrderCreatedV1,
} from '@pbl6/event-contracts';
import { getCorrelationId, toPage } from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { conflict, invalid, literalSearch, missing } from '../common/errors';
import {
  CreateWorkOrderDto,
  ListWorkOrdersDto,
  PatchWorkOrderDto,
  QuickDispatchDto,
} from './dto';
import { lockTechnicians, recomputeTechnician } from './technician-locking';
import type { EquipmentRef, RequestRef } from '../references/references.client';
import { allowedWorkOrderActions } from './work-order-policy';
import { nextWorkOrderNumber } from './work-order-number';

export type WorkOrderTx = Prisma.TransactionClient;
export const currentAssignments = { status: { in: ['ASSIGNED', 'ACCEPTED'] } };
export const workOrderInclude = {
  assignments: { where: currentAssignments, include: { technician: true } },
  serviceReports: { select: { id: true } },
};
const include = workOrderInclude;
export type WorkOrderRow = Prisma.WorkOrderGetPayload<{
  include: typeof include;
}>;
/** A second staff role grants its own wider read scope; a technician-only account is assignment scoped. */
export const isTechnicianOnly = (p: Principal) =>
  p.roles.length > 0 && p.roles.every((r) => r === 'TECHNICIAN');
export function workOrderScope(p: Principal): Prisma.WorkOrderWhereInput {
  return {
    tenantId: requireTenantId(p),
    ...branchWhere(p),
    ...(isTechnicianOnly(p)
      ? { assignments: { some: { technician: { userId: p.userId } } } }
      : {}),
  };
}
/** Shared with the future cancellation consumer: take this before reading SR or writing its WO. */
export async function lockServiceRequest(
  tx: WorkOrderTx,
  tenantId: string,
  id: string,
) {
  // PostgreSQL returns void; cast it so Prisma can deserialize the lock result.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${tenantId.toLowerCase() + ':' + id.toLowerCase()}, 0))::text`;
}
export function assertSchedule(start?: Date | null, end?: Date | null) {
  if (start && end && end <= start)
    throw invalid(
      'INVALID_SCHEDULE',
      'scheduledEnd must be later than scheduledStart',
    );
}
// Caller holds the tenant's technician row lock until the write commits.
export async function checkTechnicianSchedule(
  tx: WorkOrderTx, tenantId: string, technicianId: string,
  start: Date | null, end: Date | null, excludeId?: string,
) {
  if (!start || !end || !(end > start))
    throw invalid('INVALID_SCHEDULE', 'Cần giờ bắt đầu và giờ kết thúc muộn hơn giờ bắt đầu.');
  const overlap = await tx.workOrder.findFirst({
    where: {
      tenantId,
      ...(excludeId ? { id: { not: excludeId } } : {}),
      status: { notIn: ['COMPLETED', 'CANCELLED'] },
      assignments: { some: { tenantId, technicianId, ...currentAssignments } },
      scheduledStart: { lt: end },
      scheduledEnd: { gt: start },
    },
    select: { id: true },
  });
  if (overlap)
    throw conflict('TECHNICIAN_SCHEDULE_CONFLICT', 'Kỹ thuật viên đã có lịch trong khoảng này. Vui lòng chọn giờ khác.');
}
export function workOrderView(row: WorkOrderRow, p: Principal) {
  const assignment = row.assignments[0];
  const visit = row.onsite as { step?: string } | null;
  const allowedActions = allowedWorkOrderActions(
    p,
    row.status,
    assignment?.technician.userId,
  ).filter(action => {
    if (!visit) return true;
    if (action === 'assign') return p.permissions.has('service_request:review');
    if (action === 'complete') return visit.step === 'REPAIR' || visit.step === 'REJECTED';
    return true;
  });
  return {
    id: row.id,
    workOrderNo: row.workOrderNo,
    branchId: row.branchId,
    serviceRequestId: row.serviceRequestId,
    maintenanceTaskId: row.maintenanceTaskId,
    equipmentId: row.equipmentId,
    customerId: row.customerId,
    customerSiteId: row.customerSiteId,
    locationId: row.locationId,
    type: row.type,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    scheduledStart: row.scheduledStart,
    scheduledEnd: row.scheduledEnd,
    currentTechnicianId: assignment?.technicianId ?? null,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    cancelledAt: row.cancelledAt,
    currentAssignment: assignment
      ? {
          id: assignment.id,
          technicianId: assignment.technicianId,
          technicianUserId: assignment.technician.userId,
          technicianEmployeeCode: assignment.technician.employeeCode,
          assignedBy: assignment.assignedBy,
          status: assignment.status,
          assignedAt: assignment.assignedAt,
          acceptedAt: assignment.acceptedAt,
          rejectedAt: assignment.rejectedAt,
          unassignedAt: assignment.unassignedAt,
          rejectionReason: assignment.rejectionReason,
        }
      : null,
    serviceReportId: row.serviceReports[0]?.id ?? null,
    ...(row.onsite ? { onsiteManaged:true } : {}),
    ...(row.onsite && (p.permissions.has('service_request:review') ||
      (assignment && assignment.technician.userId === p.userId)) ? { onsite: row.onsite } : {}),
    checklist: row.checklist,
    checklistResults: row.checklistResults,
    checklistVersion: row.checklistVersion,
    policyVersionId: row.policyVersionId,
    allowedActions,
  };
}

@Injectable()
export class WorkOrdersRepository {
  constructor(private readonly db: PrismaService) {}
  siteVisits(tenantId: string, customerId: string, customerSiteId: string, equipmentId: string) {
    return this.db.workOrder.findMany({
      where: { tenantId, customerId, customerSiteId, equipmentId,
        OR: [{ status: 'COMPLETED' }, { scheduledStart: { not: null },
          status: { in: ['ASSIGNED', 'ACCEPTED', 'TRAVELLING', 'IN_PROGRESS', 'ON_HOLD'] } }] },
      select: { scheduledStart: true, scheduledEnd: true, completedAt: true, status: true, type: true,
        serviceReports: { select: { result: true, customerNote: true } } },
      orderBy: [{ scheduledStart: 'desc' }, { completedAt: 'desc' }],
    });
  }

  async list(p: Principal, q: ListWorkOrdersDto) {
    const tenantId = requireTenantId(p);
    if (
      q.scheduledFrom &&
      q.scheduledTo &&
      new Date(q.scheduledFrom) > new Date(q.scheduledTo)
    )
      throw invalid(
        'INVALID_SCHEDULE',
        'scheduledFrom must not follow scheduledTo',
      );
    const conditions = [Prisma.sql`w.tenant_id = ${tenantId}::uuid`];
    const branchId = staffBranchId(p);
    if (branchId) conditions.push(Prisma.sql`w.branch_id = ${branchId}::uuid`);
    if (q.branchId) {
      assertBranchAccess(p, q.branchId);
      conditions.push(Prisma.sql`w.branch_id = ${q.branchId}::uuid`);
    }
    if (p.roles.includes('TENANT_ADMIN') && q.unallocated === 'true')
      conditions.push(Prisma.sql`w.branch_id IS NULL`);
    if (isTechnicianOnly(p))
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM work_order_assignments a JOIN technicians t ON t.id = a.technician_id AND t.tenant_id = a.tenant_id WHERE a.work_order_id = w.id AND a.tenant_id = w.tenant_id AND t.user_id = ${p.userId}::uuid)`,
      );
    if (q.mine)
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM work_order_assignments a JOIN technicians t ON t.id = a.technician_id AND t.tenant_id = a.tenant_id WHERE a.work_order_id = w.id AND a.tenant_id = w.tenant_id AND t.user_id = ${p.userId}::uuid AND a.status IN ('ASSIGNED', 'ACCEPTED'))`,
      );
    if (q.technicianId)
      conditions.push(
        Prisma.sql`EXISTS (SELECT 1 FROM work_order_assignments a WHERE a.work_order_id = w.id AND a.tenant_id = w.tenant_id AND a.technician_id = ${q.technicianId}::uuid AND a.status IN ('ASSIGNED', 'ACCEPTED'))`,
      );
    if (q.status)
      conditions.push(Prisma.sql`w.status IN (${Prisma.join(q.status)})`);
    if (q.type) conditions.push(Prisma.sql`w.type = ${q.type}`);
    if (q.priority) conditions.push(Prisma.sql`w.priority = ${q.priority}`);
    if (q.customerId)
      conditions.push(Prisma.sql`w.customer_id = ${q.customerId}::uuid`);
    if (q.equipmentId)
      conditions.push(Prisma.sql`w.equipment_id = ${q.equipmentId}::uuid`);
    if (q.serviceRequestId)
      conditions.push(
        Prisma.sql`w.service_request_id = ${q.serviceRequestId}::uuid`,
      );
    if (q.scheduledFrom)
      conditions.push(
        Prisma.sql`w.scheduled_start >= ${new Date(q.scheduledFrom)}`,
      );
    if (q.scheduledTo)
      conditions.push(
        Prisma.sql`w.scheduled_start <= ${new Date(q.scheduledTo)}`,
      );
    if (q.q) {
      const search = '%' + literalSearch(q.q) + '%';
      conditions.push(
        Prisma.sql`(w.work_order_no ILIKE ${search} OR w.title ILIKE ${search})`,
      );
    }
    const field = q.sort.replace(/^-/, '');
    const ordering =
      field === 'priority'
        ? Prisma.sql`CASE w.priority WHEN 'LOW' THEN 1 WHEN 'NORMAL' THEN 2 WHEN 'HIGH' THEN 3 WHEN 'URGENT' THEN 4 END`
        : field === 'scheduledStart'
          ? Prisma.sql`w.scheduled_start`
          : Prisma.sql`w.created_at`;
    const direction = q.sort.startsWith('-')
      ? Prisma.sql`DESC`
      : Prisma.sql`ASC`;
    const where = Prisma.join(conditions, ' AND ');
    return this.db.$transaction(
      async (tx) => {
        const ids = await tx.$queryRaw<{ id: string }[]>(
          Prisma.sql`SELECT w.id FROM work_orders w WHERE ${where} ORDER BY ${ordering} ${direction} NULLS LAST, w.id ASC LIMIT ${q.pageSize} OFFSET ${(q.page - 1) * q.pageSize}`,
        );
        const [count] = await tx.$queryRaw<{ total: bigint }[]>(
          Prisma.sql`SELECT count(*) AS total FROM work_orders w WHERE ${where}`,
        );
        const rows = await tx.workOrder.findMany({
          where: { tenantId, id: { in: ids.map((i) => i.id) } },
          include,
        });
        const byId = new Map(rows.map((r) => [r.id, r]));
        return toPage(
          ids.map((i) => workOrderView(byId.get(i.id)!, p)),
          Number(count.total),
          q,
        );
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
  async detail(p: Principal, id: string) {
    const row = await this.db.workOrder.findFirst({
      where: { ...workOrderScope(p), id },
      include,
    });
    if (!row) throw missing('WORK_ORDER_NOT_FOUND');
    return workOrderView(row, p);
  }
  async create(
    p: Principal,
    input: CreateWorkOrderDto,
    resolve: () => Promise<{
      source: RequestRef;
      equipment: EquipmentRef;
      effectiveType?: string;
    }>,
  ) {
    const tenantId = requireTenantId(p);
    assertSchedule(
      input.scheduledStart ? new Date(input.scheduledStart) : null,
      input.scheduledEnd ? new Date(input.scheduledEnd) : null,
    );
    return this.db.$transaction(
      async (tx) => {
        await lockServiceRequest(tx, tenantId, input.serviceRequestId);
        if (
          await tx.workOrder.findFirst({
            where: {
              tenantId,
              serviceRequestId: input.serviceRequestId,
              status: { notIn: ['COMPLETED', 'CANCELLED'] },
            },
          })
        )
          throw conflict(
            'ACTIVE_WORK_ORDER_EXISTS',
            'The request already has an active Work Order',
          );
        const { source, equipment, effectiveType } = await resolve();
        if (!source.branchId)
          throw invalid(
            'BRANCH_ROUTING_REQUIRED',
            'Allocate the Service Request to an active branch first',
          );
        assertBranchAccess(p, source.branchId);
        const row = await tx.workOrder.create({
          data: {
            tenantId,
            workOrderNo: await nextWorkOrderNumber(tx, tenantId),
            serviceRequestId: source.id,
            branchId: source.branchId,
            equipmentId: source.equipmentId,
            customerId: source.customerId,
            customerSiteId: equipment.customerSiteId,
            locationId: equipment.locationId,
            type: effectiveType ?? input.type ?? source.type,
            ...(source.onsite ? { onsite: {
              version: 0, step: 'DIAGNOSIS', warranty: source.warrantyResult,
              policy: source.policy ?? null, history: [],
            } as Prisma.InputJsonValue } : {}),
            priority: input.priority ?? source.priority,
            title: input.title ?? source.title,
            description: input.description ?? null,
            scheduledStart: input.scheduledStart
              ? new Date(input.scheduledStart)
              : null,
            scheduledEnd: input.scheduledEnd
              ? new Date(input.scheduledEnd)
              : null,
            createdBy: p.userId,
          },
          include,
        });
        await tx.workOrderStatusHistory.create({
          data: {
            tenantId,
            workOrderId: row.id,
            oldStatus: null,
            newStatus: 'CREATED',
            changedBy: p.userId,
          },
        });
        await tx.workLog.create({
          data: {
            tenantId,
            workOrderId: row.id,
            actorUserId: p.userId,
            eventType: 'CREATE',
          },
        });
        await enqueueEvent(tx, Events.WorkOrderCreated, {
          tenantId,
          aggregateId: row.id,
          correlationId: getCorrelationId(),
          payload: {
            workOrderId: row.id,
            branchId: row.branchId,
            workOrderNo: row.workOrderNo,
            serviceRequestId: row.serviceRequestId,
            maintenanceTaskId: null,
            equipmentId: row.equipmentId,
            customerId: row.customerId,
            ...(source.onsite ? { onsite: true } : {}),
            type: row.type as WorkOrderCreatedV1['type'],
            priority: row.priority as WorkOrderCreatedV1['priority'],
          },
        });
        return workOrderView(row, p);
      },
      { timeout: 20000, maxWait: 5000 },
    );
  }
  async quickDispatch(
    p: Principal,
    input: QuickDispatchDto,
    resolve: () => Promise<{
      source: RequestRef;
      equipment: EquipmentRef;
      effectiveType?: string;
    }>,
  ) {
    const tenantId = requireTenantId(p);
    assertSchedule(
      input.scheduledStart ? new Date(input.scheduledStart) : null,
      input.scheduledEnd ? new Date(input.scheduledEnd) : null,
    );
    return this.db.$transaction(
      async (tx) => {
        await lockServiceRequest(tx, tenantId, input.serviceRequestId);
        if (
          await tx.workOrder.findFirst({
            where: {
              tenantId,
              serviceRequestId: input.serviceRequestId,
              status: { notIn: ['COMPLETED', 'CANCELLED'] },
            },
          })
        )
          throw conflict(
            'ACTIVE_WORK_ORDER_EXISTS',
            'The request already has an active Work Order',
          );
        const { source, equipment, effectiveType } = await resolve();
        if (!source.branchId)
          throw invalid(
            'BRANCH_ROUTING_REQUIRED',
            'Allocate the Service Request to an active branch first',
          );
        assertBranchAccess(p, source.branchId);

        await lockTechnicians(tx, tenantId, [input.technicianId]);
        const technician = await tx.technician.findFirst({
          where: { tenantId, id: input.technicianId },
        });
        if (!technician)
          throw invalid('TECHNICIAN_NOT_FOUND', 'Technician was not found');
        if (technician.branchId !== source.branchId)
          throw invalid(
            'TECHNICIAN_BRANCH_MISMATCH',
            'Choose a technician from the Work Order branch',
          );
        if (!['AVAILABLE', 'BUSY'].includes(technician.status))
          throw invalid(
            'TECHNICIAN_UNAVAILABLE',
            'Technician is OFF_DUTY or INACTIVE',
          );

        await checkTechnicianSchedule(tx, tenantId, technician.id,
          new Date(input.scheduledStart), new Date(input.scheduledEnd));
        const now = new Date();
        const row = await tx.workOrder.create({
          data: {
            tenantId,
            workOrderNo: await nextWorkOrderNumber(tx, tenantId),
            serviceRequestId: source.id,
            branchId: source.branchId,
            equipmentId: source.equipmentId,
            customerId: source.customerId,
            customerSiteId: equipment.customerSiteId,
            locationId: equipment.locationId,
            type: effectiveType ?? input.type ?? source.type,
            ...(source.onsite ? { onsite: {
              version: 0, step: 'DIAGNOSIS', warranty: source.warrantyResult,
              policy: source.policy ?? null, history: [],
            } as Prisma.InputJsonValue } : {}),
            priority: input.priority ?? source.priority,
            title: input.title ?? source.title,
            description: input.description ?? null,
            scheduledStart: input.scheduledStart
              ? new Date(input.scheduledStart)
              : null,
            scheduledEnd: input.scheduledEnd
              ? new Date(input.scheduledEnd)
              : null,
            status: 'ASSIGNED',
            createdBy: p.userId,
          },
        });

        await tx.workOrderStatusHistory.createMany({
          data: [
            {
              tenantId,
              workOrderId: row.id,
              oldStatus: null,
              newStatus: 'CREATED',
              changedBy: p.userId,
              changedAt: now,
            },
            {
              tenantId,
              workOrderId: row.id,
              oldStatus: 'CREATED',
              newStatus: 'ASSIGNED',
              changedBy: p.userId,
              changedAt: new Date(now.getTime() + 1),
            },
          ],
        });

        await tx.workOrderAssignment.create({
          data: {
            tenantId,
            workOrderId: row.id,
            technicianId: technician.id,
            assignedBy: p.userId,
            assignedAt: now,
            status: 'ASSIGNED',
          },
        });

        await tx.workLog.create({
          data: {
            tenantId,
            workOrderId: row.id,
            actorUserId: p.userId,
            eventType: 'CREATE',
          },
        });
        await tx.workLog.create({
          data: {
            tenantId,
            workOrderId: row.id,
            actorUserId: p.userId,
            eventType: 'ASSIGN',
            note: input.dispatchNotes?.trim() || null,
            createdAt: now,
          },
        });

        await recomputeTechnician(tx, tenantId, technician.id);

        const correlationId = getCorrelationId();
        await enqueueEvent(tx, Events.WorkOrderCreated, {
          tenantId,
          aggregateId: row.id,
          correlationId,
          payload: {
            workOrderId: row.id,
            branchId: row.branchId,
            workOrderNo: row.workOrderNo,
            serviceRequestId: row.serviceRequestId,
            maintenanceTaskId: null,
            equipmentId: row.equipmentId,
            customerId: row.customerId,
            ...(source.onsite ? { onsite: true } : {}),
            type: row.type as WorkOrderCreatedV1['type'],
            priority: row.priority as WorkOrderCreatedV1['priority'],
          },
        });
        await enqueueEvent(tx, Events.WorkOrderAssigned, {
          tenantId,
          aggregateId: row.id,
          correlationId,
          payload: {
            workOrderId: row.id,
            branchId: row.branchId,
            workOrderNo: row.workOrderNo,
            technicianId: technician.id,
            technicianUserId: technician.userId,
            assignedBy: p.userId,
            scheduledStart: row.scheduledStart
              ? row.scheduledStart.toISOString()
              : null,
          },
        });

        const refreshed = await tx.workOrder.findUniqueOrThrow({
          where: { id: row.id },
          include,
        });
        return workOrderView(refreshed, p);
      },
      { timeout: 20000, maxWait: 5000 },
    );
  }
  async patch(p: Principal, id: string, input: PatchWorkOrderDto) {
    const tenantId = requireTenantId(p);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM work_orders WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const row = await tx.workOrder.findFirst({
        where: { ...workOrderScope(p), id },
      });
      if (!row) throw missing('WORK_ORDER_NOT_FOUND');
      if (['COMPLETED', 'CANCELLED'].includes(row.status))
        throw conflict(
          'INVALID_STATE_TRANSITION',
          'Cannot update a terminal Work Order',
        );
      const start =
        input.scheduledStart === undefined
          ? row.scheduledStart
          : input.scheduledStart === null
            ? null
            : new Date(input.scheduledStart);
      const end =
        input.scheduledEnd === undefined
          ? row.scheduledEnd
          : input.scheduledEnd === null
            ? null
            : new Date(input.scheduledEnd);
      assertSchedule(start, end);
      if (input.scheduledStart !== undefined || input.scheduledEnd !== undefined) {
        const assigned = await tx.workOrderAssignment.findFirst({
          where: { tenantId, workOrderId: id, ...currentAssignments },
        });
        if (assigned) {
          await lockTechnicians(tx, tenantId, [assigned.technicianId]);
          await checkTechnicianSchedule(tx, tenantId, assigned.technicianId, start, end, id);
        }
      }
      return workOrderView(
        await tx.workOrder.update({
          where: { id },
          data: { ...input, scheduledStart: start, scheduledEnd: end },
          include,
        }),
        p,
      );
    });
  }
  async history(p: Principal, id: string) {
    await this.detail(p, id);
    const rows = await this.db.workOrderStatusHistory.findMany({
      where: { tenantId: requireTenantId(p), workOrderId: id },
      orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      oldStatus: r.oldStatus,
      newStatus: r.newStatus,
      changedBy: r.changedBy,
      reason: r.reason,
      changedAt: r.changedAt,
    }));
  }
}
