import { createHash } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import {
  calendarDate,
  dateText,
  occurrence,
  type FrequencyUnit,
} from '../common/calendar';
import type { PlanningScheduleDto } from './planning.dto';

const invalid = (message: string): never => {
  throw new BadRequestException({
    code: 'BATCH_COMMITMENT_INCOMPLETE',
    message,
  });
};
export function batchGroupKey(
  customerId: string,
  modelId: string | null | undefined,
  batchCode: string | null | undefined,
  terms: Record<string, string>,
  fallback: string,
  siteId?: string | null,
  branchId?: string | null,
) {
  const entries = Object.entries(terms)
    .filter(([, v]) => !!v)
    .sort(([a], [b]) => a.localeCompare(b));
  return createHash('sha256')
    .update(
      JSON.stringify([
        customerId.toLowerCase(),
        modelId?.toLowerCase(),
        batchCode?.trim().normalize('NFC').toUpperCase() || fallback,
        siteId,
        branchId,
        entries,
      ]),
    )
    .digest('hex');
}

/** Only fill missing operational scheduling fields; imported rights always win. */
export function mapBatchSchedule(
  dto: PlanningScheduleDto,
  terms: Record<string, string>,
  effectiveDate: string | null,
): PlanningScheduleDto & { importedAnchorDate?: string } {
  if (terms.countBasis && terms.countBasis !== 'PER_EQUIPMENT')
    invalid(
      'Số lần bảo trì phải được xác định cho từng thiết bị (PER_EQUIPMENT).',
    );
  const suppliedDates = terms.fixedDates
    ? terms.fixedDates.split(/[,;\n]/)
    : !terms.frequencyUnit &&
        !terms.frequencyValue &&
        !terms.firstDueDate &&
        dto.scheduleMode === 'FIXED_DATES' &&
        Array.isArray(dto.fixedDates)
      ? dto.fixedDates
      : [];
  if (suppliedDates.some((date) => typeof date !== 'string'))
    invalid('Danh sách ngày bảo trì không hợp lệ.');
  const fixed = [
    ...new Set(suppliedDates.map((s) => s.trim()).filter(Boolean)),
  ].sort();
  for (const date of fixed) {
    try {
      calendarDate(date);
    } catch {
      invalid('Ngày bảo trì phải là ngày hợp lệ theo YYYY-MM-DD.');
    }
  }
  const count = terms.maintenanceCount
    ? Number(terms.maintenanceCount)
    : fixed.length || undefined;
  if (
    count !== undefined &&
    (!Number.isInteger(count) || count < 1 || count > 2000)
  )
    invalid('Số lần bảo trì trong cam kết không hợp lệ.');
  if (fixed.length) {
    if (count !== fixed.length)
      invalid('Số ngày cố định không khớp số lần bảo trì.');
    return {
      ...dto,
      sourceMode: 'CUSTOM_COMMITMENT',
      modelPolicyRevisionId: undefined,
      scheduleMode: 'FIXED_DATES',
      fixedDates: fixed,
      maxOccurrences: count,
      termMode: 'UNLIMITED',
    };
  }
  if (!count)
    invalid(
      'Chưa xác định số lần bảo trì cho mỗi thiết bị. Đối chiếu cam kết trước khi lập lịch.',
    );
  const unit = terms.frequencyUnit || dto.frequencyUnit;
  const value = terms.frequencyValue
    ? Number(terms.frequencyValue)
    : dto.frequencyValue;
  if (
    !unit ||
    !['DAY', 'WEEK', 'MONTH', 'YEAR'].includes(unit) ||
    !value ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 10000
  )
    invalid(
      'Cam kết thiếu chu kỳ. Bổ sung chu kỳ cho cả nhóm lô/model để lập lịch.',
    );
  const firstDueDate =
    terms.firstDueDate ||
    (effectiveDate
      ? dateText(
          occurrence(
            calendarDate(effectiveDate),
            unit as FrequencyUnit,
            value!,
            1,
          ),
        )
      : dto.firstDueDate);
  if (!firstDueDate)
    invalid(
      'Chưa có mốc tính lịch. Bổ sung ngày hiệu lực hoặc kỳ đầu cho cả nhóm.',
    );
  try {
    calendarDate(firstDueDate!);
  } catch {
    invalid('Kỳ đầu phải là ngày hợp lệ theo YYYY-MM-DD.');
  }
  return {
    ...dto,
    sourceMode: 'CUSTOM_COMMITMENT',
    modelPolicyRevisionId: undefined,
    scheduleMode: 'RECURRING',
    frequencyUnit: unit as FrequencyUnit,
    frequencyValue: value,
    firstDueDate,
    importedAnchorDate: effectiveDate && !terms.firstDueDate ? effectiveDate : undefined,
    maxOccurrences: count ?? dto.maxOccurrences,
    termMode: 'UNLIMITED',
    fixedDates: undefined,
  };
}

export function batchCommitmentEnd(
  terms: Record<string, string>,
  effectiveDate: string | null,
) {
  if (terms.endDate) return terms.endDate;
  if (!terms.durationMonths) return null;
  const months = Number(terms.durationMonths);
  if (!Number.isInteger(months) || months < 1 || months > 1200)
    invalid('Thời hạn bảo trì trong dữ liệu đầu vào không hợp lệ.');
  return effectiveDate
    ? dateText(occurrence(calendarDate(effectiveDate), 'MONTH', months, 1))
    : null;
}

export function planningSignature(dto: PlanningScheduleDto & { importedAnchorDate?: string }) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        branchId: dto.branchId,
        sourceMode: dto.sourceMode,
        modelPolicyRevisionId: dto.modelPolicyRevisionId ?? null,
        scheduleMode: dto.scheduleMode,
        name: dto.name.trim(),
        description: dto.description?.trim() ?? null,
        frequencyUnit: dto.frequencyUnit ?? null,
        frequencyValue: dto.frequencyValue ?? null,
        firstDueDate: dto.firstDueDate ?? null,
      importedAnchorDate: dto.importedAnchorDate ?? null,
        termMode: dto.termMode ?? 'UNLIMITED',
        termYears: dto.termYears ?? null,
        maxOccurrences: dto.maxOccurrences ?? null,
        fixedDates: dto.fixedDates ?? null,
        checklist: dto.checklist,
      }),
    )
    .digest('hex');
}
