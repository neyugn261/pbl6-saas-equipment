import { BadRequestException } from '@nestjs/common';
import { validMaintenancePackage } from '@pbl6/event-contracts';
import { calendarDate, dateText, occurrence } from '../common/calendar';
import type { PlanningScheduleDto } from '../planning/planning.dto';

/** Frozen Asset snapshot, never today's mutable package selection. */
export function packageSchedules(
  dto: PlanningScheduleDto,
  encoded: string,
  effectiveDate: string | null,
): PlanningScheduleDto[] {
  let body: unknown;
  try {
    body = JSON.parse(encoded);
  } catch {
    /* reported below */
  }
  if (!validMaintenancePackage(body))
    throw new BadRequestException({
      code: 'INVALID_PACKAGE_SNAPSHOT',
      message: 'Bản chốt gói bảo trì không hợp lệ.',
    });
  if (!effectiveDate)
    throw new BadRequestException({
      code: 'PACKAGE_EFFECTIVE_DATE_REQUIRED',
      message: 'Chưa có ngày bàn giao để tính lịch gói bảo trì.',
    });
  const anchor = calendarDate(effectiveDate);
  const end = dateText(occurrence(anchor, 'MONTH', body.durationMonths, 1));
  const dates = Array.from({ length: body.occurrenceCount }, (_, i) =>
    dateText(
      occurrence(anchor, body.frequencyUnit, body.frequencyValue, i + 1),
    ),
  );
  if (dates.at(-1)! > end)
    throw new BadRequestException({
      code: 'PACKAGE_COUNT_OUTSIDE_TERM',
      message: 'Thời hạn gói không đủ cho số lần và chu kỳ đã khai báo.',
    });
  return body.plans.map((plan) => ({
    ...dto,
    sourceMode: 'CUSTOM_COMMITMENT',
    modelPolicyRevisionId: undefined,
    name: `${body.name} · ${plan.name}`.slice(0, 200),
    description: `${body.durationMonths} tháng; giá gói ${body.price} ${body.currency}/thiết bị.`,
    scheduleMode: 'FIXED_DATES',
    fixedDates: plan.occurrences.map((n) => dates[n - 1]).sort(),
    maxOccurrences: plan.occurrences.length,
    frequencyUnit: undefined,
    frequencyValue: undefined,
    firstDueDate: undefined,
    termMode: 'UNLIMITED',
    termYears: undefined,
    checklist: plan.checklist,
  }));
}
