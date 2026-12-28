import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  assertBranchAccess,
  branchDataScope,
  dataScope,
  type Principal,
} from '@pbl6/auth';
import { validChecklist } from '@pbl6/event-contracts';
import { toPage } from '@pbl6/service-kit';
import { ASSET_CLIENT, type AssetClient } from '../asset/asset.client';
import { dateText, vietnamToday } from '../common/calendar';
import { invalid, sameId } from '../common/errors';
import type {
  MaintenancePlan,
  MaintenanceTask,
} from '../generated/prisma/client.js';
import type {
  CreatePlanDto,
  ListPlansDto,
  ListTasksDto,
  PatchPlanDto,
} from './dto';
import { PlansRepository } from './plans.repository';

export function planResponse(row: MaintenancePlan) {
  return {
    id: row.id,
    equipmentId: row.equipmentId,
    customerId: row.customerId,
    customerSiteId: row.customerSiteId,
    branchId: row.branchId,
    scheduleMode: row.scheduleMode,
    maxOccurrences: row.maxOccurrences,
    fixedDates: row.fixedDates,
    commitmentId: row.commitmentId,
    name: row.name,
    description: row.description,
    policyVersionId: row.policyVersionId,
    checklist: row.checklist,
    frequencyUnit: row.frequencyUnit,
    frequencyValue: row.frequencyValue,
    termMode: row.termMode,
    termYears: row.termYears,
    endDate: row.endDate ? dateText(row.endDate) : null,
    hasNextOccurrence:
      row.status === 'ACTIVE' &&
      (!row.endDate ||
        (dateText(row.endDate) >= vietnamToday() &&
          row.nextDueDate <= row.endDate)),
    nextDueDate: dateText(row.nextDueDate),
    status: row.status,
    lastCompletedAt: row.lastCompletedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
export function taskResponse(
  row: MaintenanceTask & { maintenancePlan?: { equipmentId: string } },
) {
  return {
    id: row.id,
    equipmentId: row.maintenancePlan?.equipmentId ?? null,
    customerId: row.customerId,
    maintenancePlanId: row.maintenancePlanId,
    completionSummary: row.completionSummary,
    instructionTitle: row.instructionTitle,
    policyVersionId: row.policyVersionId,
    checklist: row.checklist,
    scheduledDate: dateText(row.scheduledDate),
    workOrderId: row.workOrderId,
    status: row.status,
    attemptCount: row.attemptCount,
    // Error diagnostics are operational; no database/transport messages in customer responses.
    lastError: row.lastError ? 'Work Order requires attention' : null,
    completedAt: row.completedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
@Injectable()
export class PlansService {
  constructor(
    private readonly repo: PlansRepository,
    @Inject(ASSET_CLIENT) private readonly asset: AssetClient,
  ) {}
  async list(p: Principal, q: ListPlansDto) {
    if (q.branchId) assertBranchAccess(p, q.branchId);
    const { items, total } = await this.repo.list(branchDataScope(p), q);
    return toPage(items.map(row=>({...planResponse(row), completedVisits:row._count.tasks, visitLimit:row.maxOccurrences ?? row.commitment?.maintenanceCount ?? null})), total, q);
  }
  async create(p: Principal, input: CreatePlanDto) {
    if (!input.name.trim())
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Plan name cannot be blank',
      });
    const scope = branchDataScope(p);
    const ref = await this.asset.equipment(input.equipmentId, p);
    if (!ref || !sameId(ref.id, input.equipmentId) || !ref.customerId)
      throw invalid(
        'EQUIPMENT_NOT_FOUND',
        'Equipment reference cannot be validated',
      );
    if (ref.serviceSetupPending)
      throw invalid(
        'REGISTRATION_NOT_COMPLETED',
        'Complete the handover and its service setup before adding a plan',
      );
    if (ref.status === 'RETIRED')
      throw invalid(
        'EQUIPMENT_RETIRED',
        'Retired equipment cannot have a new plan',
      );
    if (!Number.isSafeInteger(ref.snapshotVersion) || ref.snapshotVersion < 0)
      throw invalid(
        'EQUIPMENT_SNAPSHOT_INVALID',
        'Equipment snapshot version is missing or invalid',
      );
    try {
      return planResponse(
        await this.repo.create(
          scope.tenantId,
          { ...input, branchId: scope.branchId },
          ref,
          undefined,
          p.userId,
          p.roles,
        ),
      );
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException({
          code: 'INVALID_SCHEDULE',
          message: error.message,
        });
      throw error;
    }
  }
  async detail(p: Principal, id: string) {
    const row = await this.repo.detail(dataScope(p), id);
    if (p.userType === 'TENANT_STAFF') assertBranchAccess(p, row.branchId);
    return planResponse(row);
  }
  async patch(p: Principal, id: string, input: PatchPlanDto) {
    if (input.checklist !== undefined && !validChecklist(input.checklist))
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Danh sách nội dung bảo trì không hợp lệ.',
      });
    if (
      Object.entries(input)
        .filter(([key]) => !['expectedUpdatedAt', 'reason'].includes(key))
        .every(([, v]) => v === undefined) ||
      (input.name !== undefined && !input.name.trim())
    )
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Provide at least one valid plan field',
      });
    try {
      return planResponse(
        await this.repo.patch(branchDataScope(p), id, input, p.userId, p.roles),
      );
    } catch (error) {
      if (error instanceof RangeError)
        throw new BadRequestException({
          code: 'INVALID_SCHEDULE',
          message: error.message,
        });
      throw error;
    }
  }
  async adjustmentContext(p: Principal, id: string) {
    const plan = await this.detail(p, id);
    const generated = await this.repo.generatedDates(
      dataScope(p),
      id,
      plan.scheduleMode === 'FIXED_DATES',
    );
    return {
      plan,
      generatedDates: generated.map((task) => dateText(task.scheduledDate)),
    };
  }
  async tasks(p: Principal, q: ListTasksDto) {
    if (q.branchId) assertBranchAccess(p, q.branchId);
    const { items, total } = await this.repo.listTasks(branchDataScope(p), q);
    return toPage(items.map(taskResponse), total, q);
  }
  async task(p: Principal, id: string) {
    return taskResponse(await this.repo.task(branchDataScope(p), id));
  }
  async replacement(p: Principal, id: string, requestId: string) {
    const row = await this.repo.replacement(
      branchDataScope(p),
      id,
      requestId,
      p.userId,
      p.roles,
    );
    return {
      requestId: row.requestId,
      taskId: row.taskId,
      previousWorkOrderId: row.previousWorkOrderId,
      replacementWorkOrderId: row.replacementWorkOrderId,
      status: row.status,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
