import { Injectable } from '@nestjs/common';
import {
  Events,
  InvalidEventError,
  isEvent,
  parseEnvelope,
  processOnce,
  type EventEnvelope,
  type PayloadOf,
} from '@pbl6/event-contracts';
import { PrismaService } from '../prisma/prisma.service';
import { lockEquipment } from '../plans/plans.repository';
import { calendarDate, dateText } from '../common/calendar';
import { sameId } from '../common/errors';
import { changes, recordHistory } from '../common/audit';
import { Prisma } from '../generated/prisma/client.js';

export const SELLER_HANDOVER_CONSUMER = 'maintenance-service.seller-handovers';

type SellerHandoverPayload = PayloadOf<
  typeof Events.SellerEquipmentHandoverCompleted
>;

interface SellerMaintenanceSnapshot {
  status?: 'YES' | 'NO' | 'UNKNOWN';
  planning?: string;
  count?: number | null;
  fixedDates?: string[];
}

interface SellerWarrantySnapshot {
  endDate?: string | null;
}

@Injectable()
export class SellerHandoverEventsConsumer {
  constructor(private readonly db: PrismaService) {}

  async handle(envelope: EventEnvelope): Promise<void> {
    if (!isEvent(envelope, Events.SellerEquipmentHandoverCompleted)) return;
    parseEnvelope(JSON.stringify(envelope));
    const p = envelope.payload as SellerHandoverPayload;
    if (
      !envelope.tenantId ||
      envelope.producer !== 'asset-service' ||
      envelope.aggregateType !== 'EquipmentRegistration' ||
      !sameId(envelope.aggregateId, p.registrationId) ||
      p.snapshot?.schema !== 'seller-intake.v1'
    ) {
      throw new InvalidEventError(['Invalid seller handover completion event']);
    }

    const tenantId = envelope.tenantId;
    const handoverDate = calendarDate(p.effectiveDate);
    const snap = p.snapshot as Record<string, unknown>;
    const maintSnap = (snap.maintenance ?? {}) as SellerMaintenanceSnapshot;
    const warrantySnap = (snap.warranty ?? {}) as SellerWarrantySnapshot;
    const maintStatus =
      maintSnap.status && ['YES', 'NO', 'UNKNOWN'].includes(maintSnap.status)
        ? maintSnap.status
        : 'UNKNOWN';
    const fixedDates = Array.isArray(maintSnap.fixedDates)
      ? [...new Set(maintSnap.fixedDates.map(String))].sort()
      : null;
    const maintenanceCount =
      typeof maintSnap.count === 'number' && Number.isInteger(maintSnap.count)
        ? maintSnap.count
        : null;

    await processOnce(
      this.db,
      {
        eventId: envelope.eventId,
        eventType: envelope.eventType,
        consumer: SELLER_HANDOVER_CONSUMER,
      },
      async (tx) => {
        await lockEquipment(tx, tenantId, p.equipmentId);

        const existing = await tx.maintenanceCommitment.findUnique({
          where: {
            tenantId_registrationId: {
              tenantId,
              registrationId: p.registrationId,
            },
          },
          include: { plans: true },
        });

        const defaultPlanningStatus =
          maintStatus === 'YES'
            ? 'WAITING_PLANNING'
            : maintStatus === 'NO'
              ? 'NO_PACKAGE'
              : 'MISSING_COMMITMENT';

        if (!existing) {
          await tx.maintenanceCommitment.create({
            data: {
              tenantId,
              registrationId: p.registrationId,
              equipmentId: p.equipmentId,
              customerId: p.customerId,
              customerSiteId: p.customerSiteId,
              commitmentVersion: p.commitmentVersion,
              maintenanceStatus: maintStatus,
              planningStatus: defaultPlanningStatus,
              handoverCompleted: true,
              handoverDate,
              scheduleLocked: false,
              maintenanceCount,
              fixedDates: fixedDates
                ? (fixedDates as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
              sourceSnapshot: p.snapshot as unknown as Prisma.InputJsonValue,
            },
          });
          return;
        }

        if (existing.commitmentVersion > p.commitmentVersion) {
          return;
        }

        const waitingPlans = existing.plans.filter(
          (plan) => plan.status === 'AWAITING_HANDOVER',
        );
        const hasActiveOrFinishedPlan = existing.plans.some((plan) =>
          ['ACTIVE', 'PAUSED', 'INACTIVE'].includes(plan.status),
        );

        for (const plan of waitingPlans) {
          let updatedEndDate = plan.endDate;
          if (plan.termMode === 'WARRANTY_END' && warrantySnap.endDate) {
            updatedEndDate = calendarDate(warrantySnap.endDate);
          }

          const updated = await tx.maintenancePlan.update({
            where: { id: plan.id },
            data: {
              status: 'ACTIVE',
              customerId: p.customerId,
              customerSiteId: p.customerSiteId,
              ...(updatedEndDate ? { endDate: updatedEndDate } : {}),
            },
          });

          await recordHistory(
            tx,
            plan,
            'PLAN_ACTIVATED_ON_HANDOVER',
            changes(
              {
                status: plan.status,
                endDate: plan.endDate ? dateText(plan.endDate) : null,
              },
              {
                status: updated.status,
                endDate: updated.endDate ? dateText(updated.endDate) : null,
                registrationId: p.registrationId,
                handoverDate: p.effectiveDate,
              },
            ),
            {
              sourceEventId: envelope.eventId,
              occurredAt: handoverDate,
            },
          );
        }

        let nextPlanningStatus = existing.planningStatus;
        if (waitingPlans.length > 0) {
          nextPlanningStatus = 'ACTIVE';
        } else if (!existing.scheduleLocked && !hasActiveOrFinishedPlan) {
          nextPlanningStatus = defaultPlanningStatus;
        } else if (existing.plans.some((plan) => plan.status === 'ACTIVE')) {
          nextPlanningStatus = 'ACTIVE';
        }

        await tx.maintenanceCommitment.update({
          where: { id: existing.id },
          data: {
            customerId: p.customerId,
            customerSiteId: p.customerSiteId,
            commitmentVersion: p.commitmentVersion,
            maintenanceStatus: maintStatus,
            planningStatus: nextPlanningStatus,
            handoverCompleted: true,
            handoverDate,
            maintenanceCount,
            fixedDates: fixedDates
              ? (fixedDates as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            sourceSnapshot: p.snapshot as unknown as Prisma.InputJsonValue,
          },
        });
      },
    );
  }
}
