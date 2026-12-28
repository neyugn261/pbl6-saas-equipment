import { Injectable } from '@nestjs/common';
import { siteScopeWhere, type DataScope } from '@pbl6/auth';
import { planScopeWhere } from './plan-scope';
import { randomUUID } from 'node:crypto';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import type { EquipmentRef } from '../asset/asset.client';
import {
  calendarDate,
  dateText,
  occurrence,
  vietnamToday,
  type FrequencyUnit,
} from '../common/calendar';
import { conflict, missing, sameId } from '../common/errors';
import { changes, recordHistory } from '../common/audit';
import type {
  CreatePlanDto,
  ListPlansDto,
  ListTasksDto,
  PatchPlanDto,
} from './dto';

export type Tx = Prisma.TransactionClient;
export async function lockEquipment(
  tx: Tx,
  tenantId: string,
  equipmentId: string,
) {
  const key = `equipment-snapshot:${tenantId.toLowerCase()}:${equipmentId.toLowerCase()}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
}
export async function lockPlan(tx: Tx, tenantId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM maintenance_plans WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
}

@Injectable()
export class PlansRepository {
  constructor(private readonly db: PrismaService) {}
  async list(scope: DataScope, q: ListPlansDto) {
    const today = calendarDate(vietnamToday());
    const where: Prisma.MaintenancePlanWhereInput = {
      ...planScopeWhere(scope, q.branchId),
      ...(q.taskStatus ? {
        tasks: {
          some: q.taskStatus === 'FAILED_CHECKS'
            ? {
                status: 'COMPLETED',
                completionSummary: { path: ['checklist'], array_contains: [{ status: 'FAILED' }] },
              }
            : { status: q.taskStatus },
        },
      } : {}),
      ...(!scope.customerSiteId && q.siteId
        ? { customerSiteId: q.siteId }
        : {}),
      ...(q.dueDays
        ? {
            AND: [
              {
                status: 'ACTIVE',
                nextDueDate: {
                  gte: today,
                  lt: new Date(today.getTime() + Number(q.dueDays) * 86400000),
                },
              },
              {
                OR: [
                  { endDate: null },
                  {
                    nextDueDate: {
                      lte: this.db.maintenancePlan.fields.endDate,
                    },
                  },
                ],
              },
            ],
          }
        : {}),
      ...(q.equipmentId ? { equipmentId: q.equipmentId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' as const } } : {}),
    };
    const [items, total] = await Promise.all([
      this.db.maintenancePlan.findMany({
        where,
        include: {
          _count: { select: { tasks: { where: { status: 'COMPLETED' } } } },
          commitment: { select: { maintenanceCount: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.db.maintenancePlan.count({ where }),
    ]);
    return { items, total };
  }
  async detail(scope: DataScope, id: string) {
    const row = await this.db.maintenancePlan.findFirst({
      where: { ...siteScopeWhere(scope), id },
    });
    if (!row) throw missing();
    return row;
  }
  create(
    tenantId: string,
    input: CreatePlanDto & { branchId?: string },
    equipment: EquipmentRef,
    fixtureId?: string,
    actorId?: string,
    roles: readonly string[] = [],
    transaction?: Tx,
    setup?: {
      setupRegistrationId: string;
      setupInputHash: string;
      setupLinkedAt: Date;
    },
    term?: { termMode: string; termYears: number | null; endDate: Date | null },
  ) {
    const write = async (tx: Tx) => {
      await lockEquipment(tx, tenantId, equipment.id);
      let snapshot = await tx.equipmentSnapshot.findUnique({
        where: {
          tenantId_equipmentId: { tenantId, equipmentId: equipment.id },
        },
      });
      if (!snapshot || snapshot.snapshotVersion < equipment.snapshotVersion) {
        const data = {
          tenantId,
          equipmentId: equipment.id,
          customerId: equipment.customerId,
          customerSiteId: equipment.customerSiteId,
          snapshotVersion: equipment.snapshotVersion,
          changedAt: new Date(),
        };
        snapshot = await tx.equipmentSnapshot.upsert({
          where: {
            tenantId_equipmentId: { tenantId, equipmentId: equipment.id },
          },
          create: data,
          update: data,
        });
        const affected = await tx.maintenancePlan.findMany({
          where: {
            tenantId,
            equipmentId: equipment.id,
            snapshotVersion: { lt: snapshot.snapshotVersion },
          },
        });
        await tx.maintenancePlan.updateMany({
          where: {
            tenantId,
            equipmentId: equipment.id,
            snapshotVersion: { lt: snapshot.snapshotVersion },
          },
          data: {
            customerId: snapshot.customerId,
            customerSiteId: snapshot.customerSiteId,
            snapshotVersion: snapshot.snapshotVersion,
          },
        });
        for (const before of affected)
          await recordHistory(
            tx,
            before,
            'EQUIPMENT_SNAPSHOT_REFRESHED',
            changes(
              {
                customerId: before.customerId,
                customerSiteId: before.customerSiteId,
                snapshotVersion: before.snapshotVersion,
              },
              {
                customerId: snapshot.customerId,
                customerSiteId: snapshot.customerSiteId,
                snapshotVersion: snapshot.snapshotVersion,
              },
            ),
            { actorId, roles },
          );
      }
      const anchorDate = calendarDate(input.nextDueDate);
      occurrence(anchorDate, input.frequencyUnit, input.frequencyValue, 1);
      const row = await tx.maintenancePlan.create({
        data: {
          ...(fixtureId ? { id: fixtureId } : {}),
          ...setup,
          ...term,
          tenantId,
          branchId: input.branchId,
          equipmentId: equipment.id,
          customerId: snapshot.customerId,
          customerSiteId: snapshot.customerSiteId,
          snapshotVersion: snapshot.snapshotVersion,
          name: input.name.trim(),
          description: input.description ?? null,
          frequencyUnit: input.frequencyUnit,
          frequencyValue: input.frequencyValue,
          anchorDate,
          nextDueDate: anchorDate,
        },
      });
      await recordHistory(
        tx,
        row,
        'PLAN_CREATED',
        changes(
          {},
          {
            name: row.name,
            description: row.description,
            frequencyUnit: row.frequencyUnit,
            frequencyValue: row.frequencyValue,
            anchorDate: dateText(row.anchorDate),
            nextDueDate: dateText(row.nextDueDate),
            termMode: row.termMode,
            termYears: row.termYears,
            endDate: row.endDate ? dateText(row.endDate) : null,
            status: row.status,
          },
        ),
        { actorId, roles },
      );
      return row;
    };
    return transaction ? write(transaction) : this.db.$transaction(write);
  }
  patch(
    scope: DataScope,
    id: string,
    input: PatchPlanDto,
    actorId?: string,
    roles: readonly string[] = [],
  ) {
    return this.db.$transaction(async (tx) => {
      await lockPlan(tx, scope.tenantId, id);
      const before = await tx.maintenancePlan.findFirst({
        where: {
          ...planScopeWhere(scope),
          id,
        },
      });
      if (!before) throw missing();
      if (
        input.expectedUpdatedAt &&
        before.updatedAt.getTime() !==
          new Date(input.expectedUpdatedAt).getTime()
      )
        throw conflict(
          'PLAN_VERSION_CONFLICT',
          'Kế hoạch đã được cập nhật. Đóng và mở lại biểu mẫu để lấy dữ liệu mới.',
        );
      const frequencyChanged =
        (input.frequencyUnit !== undefined &&
          input.frequencyUnit !== before.frequencyUnit) ||
        (input.frequencyValue !== undefined &&
          input.frequencyValue !== before.frequencyValue);
      if (frequencyChanged && (before.commitmentId || before.policyVersionId))
        throw conflict(
          'COMMITMENT_FREQUENCY_LOCKED',
          'Chu kỳ đã cam kết được giữ nguyên. Chỉ điều chỉnh ngày thực hiện và nội dung trong gói hiện có.',
        );
      const fixedMode = before.scheduleMode === 'FIXED_DATES';
      if (
        fixedMode &&
        (frequencyChanged ||
          (input.nextDueDate !== undefined &&
            input.nextDueDate !== dateText(before.nextDueDate)))
      )
        throw conflict(
          'FIXED_SCHEDULE_REQUIRED',
          'Điều chỉnh các ngày chưa sinh công việc trong danh sách lịch cố định.',
        );
      if (!fixedMode && input.fixedDates !== undefined)
        throw conflict(
          'SCHEDULE_MODE_LOCKED',
          'Không đổi kiểu lịch trong thao tác điều chỉnh.',
        );
      let changedFixedDates: string[] | undefined;
      let fixedNextDate: Date | undefined;
      if (input.fixedDates !== undefined) {
        const original = Array.isArray(before.fixedDates)
          ? before.fixedDates.map(String).sort()
          : [];
        const requested = [...new Set(input.fixedDates)].sort();
        if (
          requested.length !== input.fixedDates.length ||
          requested.length !== original.length
        )
          throw conflict(
            'COMMITMENT_COUNT_LOCKED',
            'Giữ nguyên số lần bảo trì đã cam kết và không nhập ngày trùng.',
          );
        if (JSON.stringify(original) !== JSON.stringify(requested)) {
          const generated = await tx.maintenanceTask.findMany({
            where: { tenantId: scope.tenantId, maintenancePlanId: id },
            select: { scheduledDate: true },
          });
          const dates = new Set(
            generated.map((task) => dateText(task.scheduledDate)),
          );
          if ([...dates].some((date) => !requested.includes(date)))
            throw conflict(
              'GENERATED_TASK_IMMUTABLE',
              'Không đổi ngày của công việc đã sinh.',
            );
          const pending = requested.filter((date) => !dates.has(date));
          if (
            !pending.length ||
            pending.some(
              (date) =>
                (!original.includes(date) && date < vietnamToday()) ||
                (before.endDate && calendarDate(date) > before.endDate),
            )
          )
            throw conflict(
              'INVALID_PENDING_SCHEDULE',
              'Ngày thực hiện mới phải từ hôm nay, nằm trong thời hạn và còn kỳ chưa sinh.',
            );
          changedFixedDates = requested;
          fixedNextDate = calendarDate(pending[0]);
        }
      }
      const scheduleChanged =
        !!changedFixedDates ||
        (input.frequencyUnit !== undefined &&
          input.frequencyUnit !== before.frequencyUnit) ||
        (input.frequencyValue !== undefined &&
          input.frequencyValue !== before.frequencyValue) ||
        (input.nextDueDate !== undefined &&
          input.nextDueDate !== dateText(before.nextDueDate));
      const resuming = before.status === 'PAUSED' && input.status === 'ACTIVE';
      if (
        before.status === 'INACTIVE' &&
        (scheduleChanged ||
          input.name !== undefined ||
          input.description !== undefined ||
          input.checklist !== undefined ||
          (input.status && input.status !== 'INACTIVE'))
      )
        throw conflict(
          'PLAN_INACTIVE',
          'Inactive plans cannot resume or change their schedule',
        );
      if (resuming && scheduleChanged)
        throw conflict(
          'RESUME_SCHEDULE_CONFLICT',
          'Resume and schedule edits must be separate requests',
        );
      const nextDueDate =
        fixedNextDate ??
        (resuming
          ? calendarDate(vietnamToday())
          : input.nextDueDate
            ? calendarDate(input.nextDueDate)
            : before.nextDueDate);
      if (input.nextDueDate !== undefined && scheduleChanged && !fixedMode) {
        const latest = await tx.maintenanceTask.findFirst({
          where: { tenantId: scope.tenantId, maintenancePlanId: id },
          orderBy: { scheduledDate: 'desc' },
          select: { scheduledDate: true },
        });
        if (
          dateText(nextDueDate) < vietnamToday() ||
          (latest && nextDueDate <= latest.scheduledDate)
        )
          throw conflict(
            'INVALID_NEXT_DUE_DATE',
            'Ngày mới phải từ hôm nay và sau công việc đã sinh gần nhất.',
          );
      }
      if (
        (resuming || scheduleChanged) &&
        before.endDate &&
        (nextDueDate > before.endDate ||
          calendarDate(vietnamToday()) > before.endDate)
      )
        throw conflict(
          'MAINTENANCE_TERM_ENDED',
          'Lịch mới phải nằm trong thời hạn bảo trì đã áp dụng.',
        );
      const anchorDate =
        scheduleChanged || resuming ? nextDueDate : before.anchorDate;
      occurrence(
        anchorDate,
        (input.frequencyUnit ?? before.frequencyUnit) as FrequencyUnit,
        input.frequencyValue ?? before.frequencyValue,
        1,
      );
      const row = await tx.maintenancePlan.update({
        where: { id },
        data: {
          ...(changedFixedDates ? { fixedDates: changedFixedDates } : {}),
          ...(input.checklist !== undefined
            ? { checklist: input.checklist as unknown as Prisma.InputJsonValue }
            : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.description !== undefined
            ? { description: input.description }
            : {}),
          ...(input.frequencyUnit !== undefined
            ? { frequencyUnit: input.frequencyUnit }
            : {}),
          ...(input.frequencyValue !== undefined
            ? { frequencyValue: input.frequencyValue }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          anchorDate,
          nextDueDate,
        },
      });
      const fields = (p: typeof row) => ({
        name: p.name,
        description: p.description,
        checklist: p.checklist,
        fixedDates: p.fixedDates,
        frequencyUnit: p.frequencyUnit,
        frequencyValue: p.frequencyValue,
        anchorDate: dateText(p.anchorDate),
        nextDueDate: dateText(p.nextDueDate),
        status: p.status,
      });
      const delta = changes(fields(before), fields(row));
      if (Object.keys(delta as object).length)
        await recordHistory(tx, before, 'PLAN_UPDATED', delta, {
          actorId,
          roles,
          reason: input.reason?.trim(),
        });
      return row;
    });
  }
  async listTasks(scope: DataScope, q: ListTasksDto) {
    const where: Prisma.MaintenanceTaskWhereInput = {
      tenantId: scope.tenantId,
      maintenancePlan: {
        ...planScopeWhere(scope, q.branchId),
        ...(!scope.customerSiteId && q.siteId
          ? { customerSiteId: q.siteId }
          : {}),
        ...(q.equipmentId ? { equipmentId: q.equipmentId } : {}),
      },
      ...(q.planId ? { maintenancePlanId: q.planId } : {}),
      ...(q.status ? { status: q.status } : {}),
      ...(q.failedChecks
        ? {
            AND: [
              {
                status: 'COMPLETED',
                completionSummary: {
                  path: ['checklist'],
                  array_contains: [{ status: 'FAILED' }],
                },
              },
            ],
          }
        : {}),
      ...(q.overdue === 'true'
        ? {
            status: { in: ['PENDING', 'WORK_ORDER_CREATED'] },
            scheduledDate: { lt: calendarDate(vietnamToday()) },
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      this.db.maintenanceTask.findMany({
        where,
        include: { maintenancePlan: { select: { equipmentId: true } } },
        orderBy: [
          { scheduledDate: q.status === 'PENDING' ? 'asc' : 'desc' },
          { id: 'asc' },
        ],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.db.maintenanceTask.count({ where }),
    ]);
    return { items, total };
  }
  generatedDates(scope: DataScope, id: string, all: boolean) {
    return this.db.maintenanceTask.findMany({
      where: { tenantId: scope.tenantId, maintenancePlanId: id },
      select: { scheduledDate: true },
      orderBy: { scheduledDate: 'desc' },
      ...(all ? {} : { take: 1 }),
    });
  }
  async task(scope: DataScope, id: string) {
    const task = await this.db.maintenanceTask.findFirst({
      where: {
        tenantId: scope.tenantId,
        id,
        maintenancePlan: planScopeWhere(scope),
      },
      include: { maintenancePlan: { select: { equipmentId: true } } },
    });
    if (!task) throw missing();
    return task;
  }
  replacement(
    scope: DataScope,
    id: string,
    requestId: string,
    requestedBy: string,
    roles: readonly string[] = [],
  ) {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM maintenance_tasks WHERE tenant_id = ${scope.tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const task = await tx.maintenanceTask.findFirst({
        where: { id, tenantId: scope.tenantId, maintenancePlan: planScopeWhere(scope) },
        include: { maintenancePlan: true },
      });
      if (!task) throw missing();
      const existing = await tx.maintenanceReplacementRequest.findUnique({
        where: { requestId },
      });
      if (existing) {
        if (
          !sameId(existing.tenantId, scope.tenantId) ||
          !sameId(existing.taskId, id) ||
          !sameId(existing.requestedBy, requestedBy)
        )
          throw conflict('REQUEST_ID_REUSED', 'Request ID is already in use');
        return existing;
      }
      const link = task.workOrderId
        ? await tx.maintenanceWorkOrderLink.findUnique({
            where: { workOrderId: task.workOrderId },
          })
        : null;
      if (task.status !== 'PENDING' || !link || link.state !== 'CANCELLED')
        throw conflict(
          'REPLACEMENT_NOT_ALLOWED',
          'Task must be waiting after a cancelled Work Order',
        );
      if (
        await tx.maintenanceReplacementRequest.findFirst({
          where: { taskId: id, status: 'PENDING' },
        })
      )
        throw conflict(
          'REPLACEMENT_PENDING',
          'A replacement request is already pending',
        );
      const row = await tx.maintenanceReplacementRequest.create({
        data: {
          requestId,
          tenantId: scope.tenantId,
          taskId: id,
          previousWorkOrderId: link.workOrderId,
          replacementWorkOrderId: randomUUID(),
          requestedBy,
        },
      });
      await enqueueEvent(
        tx,
        task.policyVersionId
          ? Events.MaintenanceWorkOrderReplacementRequestedV2
          : Events.MaintenanceWorkOrderReplacementRequested,
        {
          tenantId: scope.tenantId,
          aggregateId: id,
          correlationId: getCorrelationId(),
          payload: {
            requestId,
            previousWorkOrderId: row.previousWorkOrderId,
            replacementWorkOrderId: row.replacementWorkOrderId,
            requestedBy,
            maintenanceTaskId: id,
            maintenancePlanId: task.maintenancePlanId,
            equipmentId: task.maintenancePlan.equipmentId,
            customerId: task.customerId,
            customerSiteId: task.customerSiteId,
            scheduledDate: dateText(task.scheduledDate),
            title: task.instructionTitle ?? task.maintenancePlan.name,
            ...(task.policyVersionId
              ? {
                  policyVersionId: task.policyVersionId,
                  checklist: task.checklist,
                }
              : {}),
          },
        },
      );
      await tx.maintenanceTask.update({
        where: { id },
        data: { attemptCount: { increment: 1 }, lastError: null },
      });
      await recordHistory(
        tx,
        task.maintenancePlan,
        'REPLACEMENT_REQUESTED',
        changes(
          {},
          {
            requestId: row.requestId,
            previousWorkOrderId: row.previousWorkOrderId,
            replacementWorkOrderId: row.replacementWorkOrderId,
            status: row.status,
          },
        ),
        { taskId: id, actorId: requestedBy, roles },
      );
      return row;
    });
  }
}
