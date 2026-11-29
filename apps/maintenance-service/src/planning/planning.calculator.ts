import {
  maintenanceEndDate,
  type MaintenanceTerm,
} from '@pbl6/event-contracts';
import {
  calendarDate,
  dateText,
  occurrence,
  type FrequencyUnit,
} from '../common/calendar';
import type { PlanningScheduleDto } from './planning.dto';

export interface ScheduleCalculationInput {
  dto: PlanningScheduleDto;
  handoverCompleted: boolean;
  effectiveDate: string | null;
  commitmentEndDate: string | null;
  warrantyEndDate: string | null;
}

export interface ScheduleCalculationResult {
  anchorDate: string;
  firstDueDate: string;
  endDate: string | null;
  termMode: 'UNLIMITED' | 'YEARS' | 'WARRANTY_END';
  termYears: number | null;
  fixedDates: string[] | null;
  maxOccurrences: number | null;
  occurrences: string[];
  expectedPlanStatus: 'ACTIVE' | 'AWAITING_HANDOVER';
  error: string | null;
  errorCode: string | null;
}

export function resolveTerm(
  dto: PlanningScheduleDto,
  anchor: string,
  warrantyEndDate: string | null,
): {
  termMode: 'UNLIMITED' | 'YEARS' | 'WARRANTY_END';
  termYears: number | null;
  endDate: string | null;
} {
  const mode = dto.termMode ?? 'UNLIMITED';
  if (mode === 'UNLIMITED') {
    return { termMode: 'UNLIMITED', termYears: null, endDate: null };
  }
  if (mode === 'YEARS') {
    const years = dto.termYears!;
    const end = maintenanceEndDate(anchor, { mode: 'YEARS', years });
    return { termMode: 'YEARS', termYears: years, endDate: end };
  }
  if (!warrantyEndDate) {
    throw Object.assign(
      new Error('Thiết bị chưa có ngày hết bảo hành hợp lệ cho chế độ WARRANTY_END'),
      { code: 'WARRANTY_END_REQUIRED' },
    );
  }
  const term: MaintenanceTerm = { mode: 'WARRANTY_END' };
  const end = maintenanceEndDate(anchor, term, warrantyEndDate);
  return { termMode: 'WARRANTY_END', termYears: null, endDate: end };
}

export function calculateSchedulePreview(
  input: ScheduleCalculationInput,
): ScheduleCalculationResult {
  const { dto, handoverCompleted, effectiveDate, commitmentEndDate, warrantyEndDate } =
    input;
  const expectedPlanStatus: 'ACTIVE' | 'AWAITING_HANDOVER' = handoverCompleted
    ? 'ACTIVE'
    : 'AWAITING_HANDOVER';

  if (dto.scheduleMode === 'FIXED_DATES') {
    const uniqueSorted = [...new Set(dto.fixedDates ?? [])].sort();
    if (!uniqueSorted.length) {
      return {
        anchorDate: effectiveDate ?? '',
        firstDueDate: '',
        endDate: null,
        termMode: 'UNLIMITED',
        termYears: null,
        fixedDates: null,
        maxOccurrences: null,
        occurrences: [],
        expectedPlanStatus,
        errorCode: 'FIXED_DATES_REQUIRED',
        error: 'Cần ít nhất một ngày cố định hợp lệ (YYYY-MM-DD)',
      };
    }
    for (const d of uniqueSorted) {
      try {
        calendarDate(d);
      } catch {
        return {
          anchorDate: uniqueSorted[0],
          firstDueDate: uniqueSorted[0],
          endDate: null,
          termMode: 'UNLIMITED',
          termYears: null,
          fixedDates: null,
          maxOccurrences: null,
          occurrences: [],
          expectedPlanStatus,
          errorCode: 'INVALID_DATE',
          error: `Ngày không hợp lệ: ${d}`,
        };
      }
      if (effectiveDate && d < effectiveDate) {
        return {
          anchorDate: uniqueSorted[0],
          firstDueDate: uniqueSorted[0],
          endDate: null,
          termMode: 'UNLIMITED',
          termYears: null,
          fixedDates: uniqueSorted,
          maxOccurrences: uniqueSorted.length,
          occurrences: uniqueSorted,
          expectedPlanStatus,
          errorCode: 'DATE_BEFORE_EFFECTIVE',
          error: `Ngày bảo trì ${d} trước ngày hiệu lực (${effectiveDate})`,
        };
      }
      if (commitmentEndDate && d > commitmentEndDate) {
        return {
          anchorDate: uniqueSorted[0],
          firstDueDate: uniqueSorted[0],
          endDate: commitmentEndDate,
          termMode: 'UNLIMITED',
          termYears: null,
          fixedDates: uniqueSorted,
          maxOccurrences: uniqueSorted.length,
          occurrences: uniqueSorted,
          expectedPlanStatus,
          errorCode: 'DATE_AFTER_COMMITMENT_END',
          error: `Ngày bảo trì ${d} vượt quá hạn cam kết (${commitmentEndDate})`,
        };
      }
    }

    let termInfo: {
      termMode: 'UNLIMITED' | 'YEARS' | 'WARRANTY_END';
      termYears: number | null;
      endDate: string | null;
    };
    try {
      termInfo = resolveTerm(
        dto,
        effectiveDate ?? uniqueSorted[0],
        warrantyEndDate,
      );
    } catch (err: unknown) {
      const code =
        (err as { code?: string })?.code ?? 'INVALID_TERM';
      return {
        anchorDate: uniqueSorted[0],
        firstDueDate: uniqueSorted[0],
        endDate: null,
        termMode: dto.termMode ?? 'UNLIMITED',
        termYears: dto.termYears ?? null,
        fixedDates: uniqueSorted,
        maxOccurrences: uniqueSorted.length,
        occurrences: [],
        expectedPlanStatus,
        errorCode: code,
        error: err instanceof Error ? err.message : 'Thời hạn không hợp lệ',
      };
    }

    if (termInfo.endDate && uniqueSorted.some((d) => d > termInfo.endDate!)) {
      return {
        anchorDate: uniqueSorted[0],
        firstDueDate: uniqueSorted[0],
        ...termInfo,
        fixedDates: uniqueSorted,
        maxOccurrences: uniqueSorted.length,
        occurrences: uniqueSorted,
        expectedPlanStatus,
        errorCode: 'DATE_AFTER_END',
        error: `Có ngày cố định vượt quá ngày kết thúc thời hạn (${termInfo.endDate})`,
      };
    }

    return {
      anchorDate: uniqueSorted[0],
      firstDueDate: uniqueSorted[0],
      ...termInfo,
      fixedDates: uniqueSorted,
      maxOccurrences: uniqueSorted.length,
      occurrences: uniqueSorted,
      expectedPlanStatus,
      error: null,
      errorCode: null,
    };
  }

  // RECURRING mode
  const firstDue = dto.firstDueDate!;
  const unit = dto.frequencyUnit as FrequencyUnit;
  const value = dto.frequencyValue!;
  const termAnchor = effectiveDate ?? firstDue;

  let termInfo: {
    termMode: 'UNLIMITED' | 'YEARS' | 'WARRANTY_END';
    termYears: number | null;
    endDate: string | null;
  };
  try {
    termInfo = resolveTerm(dto, termAnchor, warrantyEndDate);
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code ?? 'INVALID_TERM';
    return {
      anchorDate: firstDue,
      firstDueDate: firstDue,
      endDate: null,
      termMode: dto.termMode ?? 'UNLIMITED',
      termYears: dto.termYears ?? null,
      fixedDates: null,
      maxOccurrences: dto.maxOccurrences ?? null,
      occurrences: [],
      expectedPlanStatus,
      errorCode: code,
      error: err instanceof Error ? err.message : 'Thời hạn không hợp lệ',
    };
  }

  // Respect workbook commitmentEndDate if tighter, when using YEARS or UNLIMITED? Keep termInfo.endDate explicit, and warn/reject if firstDue > endDate
  const effectiveEndDate = termInfo.endDate;
  if (effectiveEndDate && firstDue > effectiveEndDate) {
    return {
      anchorDate: firstDue,
      firstDueDate: firstDue,
      ...termInfo,
      fixedDates: null,
      maxOccurrences: dto.maxOccurrences ?? null,
      occurrences: [],
      expectedPlanStatus,
      errorCode: 'MAINTENANCE_FIRST_DUE_AFTER_END',
      error: `Kỳ đầu tiên (${firstDue}) nằm sau ngày kết thúc bảo trì (${effectiveEndDate})`,
    };
  }

  const maxPreview = dto.maxOccurrences ? Math.min(dto.maxOccurrences, 50) : 12;
  const occurrences: string[] = [];
  const anchorCal = calendarDate(firstDue);
  for (let i = 0; i < maxPreview; i++) {
    const nextDate = dateText(occurrence(anchorCal, unit, value, i));
    if (effectiveEndDate && nextDate > effectiveEndDate) break;
    occurrences.push(nextDate);
  }

  if (dto.maxOccurrences && occurrences.length === 0) {
    return {
      anchorDate: firstDue,
      firstDueDate: firstDue,
      ...termInfo,
      fixedDates: null,
      maxOccurrences: dto.maxOccurrences,
      occurrences: [],
      expectedPlanStatus,
      errorCode: 'NO_VALID_OCCURRENCES',
      error: 'Không sinh được kỳ bảo trì hợp lệ trong thời hạn đã chọn',
    };
  }

  return {
    anchorDate: firstDue,
    firstDueDate: firstDue,
    ...termInfo,
    fixedDates: null,
    maxOccurrences: dto.maxOccurrences ?? null,
    occurrences,
    expectedPlanStatus,
    error: null,
    errorCode: null,
  };
}
