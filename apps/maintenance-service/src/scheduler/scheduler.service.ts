import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { Prisma, type MaintenancePlan } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { changes, recordHistory } from '../common/audit';
import {
  calendarDate,
  dateText,
  dueWindow,
  vietnamToday,
  type FrequencyUnit,
} from '../common/calendar';
@Injectable()
export class SchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(SchedulerService.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<number>;
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}
  onModuleInit() {
    if (this.config.get<string>('MAINTENANCE_SCHEDULER_ENABLED') !== 'true')
      return;
    this.timer = setInterval(
      () => this.runBackground(),
      this.config.getOrThrow<number>('MAINTENANCE_SCHEDULER_INTERVAL_MS'),
    );
    this.timer.unref();
    this.runBackground();
  }
  private runBackground() {
    if (this.running) return;
    this.running = this.tick()
      .catch((error: unknown) => {
        this.logger.error({
          msg: 'Maintenance tick failed',
          error: error instanceof Error ? error.message : 'unknown',
        });
        return 0;
      })
      .finally(() => {
        this.running = undefined;
      });
  }
  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    await this.running;
  }
  async tick(
    todayText = vietnamToday(),
    tenantId: string | null = null,
  ): Promise<number> {
    const today = calendarDate(todayText);
    return this.db.$transaction(
      async (tx) => {
        const plans = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM maintenance_plans WHERE status = 'ACTIVE'
        AND (next_due_date <= ${today}::date OR end_date < ${today}::date)
        AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
        ORDER BY next_due_date, id LIMIT 100 FOR UPDATE SKIP LOCKED`;
        let created = 0;
        for (const { id } of plans) {
          const plan = await tx.maintenancePlan.findUniqueOrThrow({
            where: { id },
          });
          if (plan.endDate && plan.endDate < today) {
            await this.deactivatePlan(tx, plan, 'PLAN_TERM_ENDED');
            continue; // Existing Tasks and Work Orders keep their original lifecycle.
          }
          const snapshot = await tx.equipmentSnapshot.findUnique({
            where: {
              tenantId_equipmentId: {
                tenantId: plan.tenantId,
                equipmentId: plan.equipmentId,
              },
            },
          });
          if (snapshot && snapshot.snapshotVersion > plan.snapshotVersion) {
            this.logger.warn({
              msg: 'Skipped plan with stale snapshot',
              planId: id,
            });
            continue;
          }
          if (plan.scheduleMode === 'FIXED_DATES') {
            created += await this.processFixedDatesPlan(tx, plan, todayText);
            continue;
          }
          if (plan.maxOccurrences !== null) {
            const generatedCount = await tx.maintenanceTask.count({
              where: { maintenancePlanId: id },
            });
            if (generatedCount >= plan.maxOccurrences) {
              await this.deactivatePlan(tx, plan, 'PLAN_TERM_ENDED');
              continue;
            }
          }
          const window = dueWindow(
            plan.anchorDate,
            plan.frequencyUnit as FrequencyUnit,
            plan.frequencyValue,
            today,
          );
          if (!window) continue;
          if (plan.endDate && window.scheduledDate > plan.endDate) continue;
          const previous = await tx.maintenanceTask.findUnique({
            where: {
              maintenancePlanId_scheduledDate: {
                maintenancePlanId: id,
                scheduledDate: window.scheduledDate,
              },
            },
          });
          if (!previous) {
            await this.createDueTask(tx, plan, window.scheduledDate);
            created++;
          }
          if (plan.maxOccurrences !== null) {
            const totalGenerated = await tx.maintenanceTask.count({
              where: { maintenancePlanId: id },
            });
            if (totalGenerated >= plan.maxOccurrences) {
              await this.deactivatePlan(tx, plan, 'PLAN_TERM_ENDED');
              continue;
            }
          }
          await tx.maintenancePlan.update({
            where: { id },
            data: { nextDueDate: window.nextDueDate },
          });
          await recordHistory(
            tx,
            plan,
            'SCHEDULE_ADVANCED',
            changes(
              { nextDueDate: dateText(plan.nextDueDate) },
              { nextDueDate: dateText(window.nextDueDate) },
            ),
          );
        }
        return created;
      },
      { timeout: 30000 },
    );
  }

  private async createDueTask(
    tx: Prisma.TransactionClient,
    plan: MaintenancePlan,
    scheduledDate: Date,
  ) {
    const checklist = Array.isArray(plan.checklist) && plan.checklist.length > 0
      ? plan.checklist
      : null;
    const effectivePolicyVersionId = checklist
      ? (plan.policyVersionId ?? plan.id)
      : null;
    const task = await tx.maintenanceTask.create({
      data: {
        tenantId: plan.tenantId,
        ...(effectivePolicyVersionId && checklist
          ? {
              policyVersionId: effectivePolicyVersionId,
              instructionTitle: plan.name,
              checklist: checklist as unknown as Prisma.InputJsonValue,
            }
          : {}),
        maintenancePlanId: plan.id,
        scheduledDate,
        customerId: plan.customerId,
        customerSiteId: plan.customerSiteId,
        attemptCount: 1,
      },
    });
    await enqueueEvent(
      tx,
      effectivePolicyVersionId && checklist
        ? Events.MaintenanceTaskDueV2
        : Events.MaintenanceTaskDue,
      {
        tenantId: plan.tenantId,
        aggregateId: task.id,
        payload: {
          ...(plan.branchId ? { branchId: plan.branchId } : {}),
          maintenanceTaskId: task.id,
          maintenancePlanId: plan.id,
          equipmentId: plan.equipmentId,
          customerId: task.customerId,
          customerSiteId: task.customerSiteId,
          scheduledDate: dateText(task.scheduledDate),
          title: plan.name,
          ...(effectivePolicyVersionId && checklist
            ? {
                checklist,
                policyVersionId: effectivePolicyVersionId,
              }
            : {}),
        },
      },
    );
    await recordHistory(
      tx,
      plan,
      'TASK_GENERATED',
      changes(
        {},
        {
          scheduledDate: dateText(task.scheduledDate),
          status: task.status,
          workOrderId: null,
        },
      ),
      { taskId: task.id },
    );
  }

  private async processFixedDatesPlan(
    tx: Prisma.TransactionClient,
    plan: MaintenancePlan,
    todayText: string,
  ): Promise<number> {
    const rawDates = Array.isArray(plan.fixedDates)
      ? [...new Set(plan.fixedDates.map(String))].sort()
      : [];
    if (!rawDates.length) {
      await this.deactivatePlan(tx, plan, 'PLAN_TERM_ENDED');
      return 0;
    }
    const existingTasks = await tx.maintenanceTask.findMany({
      where: { maintenancePlanId: plan.id },
      select: { scheduledDate: true },
    });
    const generated = new Set(existingTasks.map((t) => dateText(t.scheduledDate)));
    let created = 0;
    for (const d of rawDates) {
      if (d <= todayText && !generated.has(d)) {
        const dt = calendarDate(d);
        if (!plan.endDate || dt <= plan.endDate) {
          await this.createDueTask(tx, plan, dt);
          generated.add(d);
          created++;
        }
      }
    }
    const remaining = rawDates.filter(
      (d) => !generated.has(d) && (!plan.endDate || calendarDate(d) <= plan.endDate),
    );
    if (!remaining.length) {
      await this.deactivatePlan(tx, plan, 'PLAN_TERM_ENDED');
    } else {
      const nextDue = calendarDate(remaining[0]);
      if (dateText(plan.nextDueDate) !== remaining[0]) {
        await tx.maintenancePlan.update({
          where: { id: plan.id },
          data: { nextDueDate: nextDue },
        });
        await recordHistory(
          tx,
          plan,
          'SCHEDULE_ADVANCED',
          changes(
            { nextDueDate: dateText(plan.nextDueDate) },
            { nextDueDate: remaining[0] },
          ),
        );
      }
    }
    return created;
  }

  private async deactivatePlan(
    tx: Prisma.TransactionClient,
    plan: MaintenancePlan,
    eventType: string,
  ) {
    await tx.maintenancePlan.update({
      where: { id: plan.id },
      data: { status: 'INACTIVE' },
    });
    await recordHistory(
      tx,
      plan,
      eventType,
      changes({ status: plan.status }, { status: 'INACTIVE' }),
    );
    if (plan.commitmentId) {
      const remainingActive = await tx.maintenancePlan.count({
        where: {
          commitmentId: plan.commitmentId,
          status: { in: ['ACTIVE', 'PAUSED', 'AWAITING_HANDOVER'] },
        },
      });
      if (remainingActive === 0) {
        await tx.maintenanceCommitment.update({
          where: { id: plan.commitmentId },
          data: { planningStatus: 'INACTIVE' },
        });
      }
    }
  }
}
