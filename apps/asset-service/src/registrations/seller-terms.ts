import { isEmail, isISO8601 } from 'class-validator';
import { warrantyEnd } from '@pbl6/event-contracts';
import type { WarrantyChoice } from './registration.dto';
import { invalidInput } from './registration.dto';

export function sellerWarrantySnapshot(terms: SellerTerms, registrationId: string, startDate: string, endDate: string) {
  return {
    schema: 'seller-warranty.v1', registrationId, status: 'YES', terms: terms.warranty.snapshot ?? {},
    batchCode: terms.batchCode ?? null,
    policyCode: terms.policyCode ?? null, policyVersion: terms.policyVersion ?? null,
    catalogueDeviceId: terms.catalogueDeviceId ?? null,
    catalogueWarrantyId: terms.catalogueWarrantyId ?? null,
    documentNo: terms.documentNo ?? null, documentDate: terms.documentDate ?? null, startDate, endDate,
  };
}
export type ServiceStatus = 'YES' | 'NO' | 'UNKNOWN';
export interface SellerTerms {
  source: 'SELLER_WORKBOOK';
  catalogueDeviceId?: string;
  catalogueWarrantyId?: string;
  batchCode?: string;
  documentNo?: string;
  documentDate?: string;
  deliveryEvidence?: string;
  sellerHandoverStatus?: 'DELIVERED' | 'PENDING';
  customerAdmin?: { name: string; email: string };
  policyCode?: string;
  policyVersion?: string;
  warranty: { status: ServiceStatus; snapshot?: Record<string, string> };
  maintenance: { status: ServiceStatus; snapshot?: Record<string, string> };
}
export const dateOnly = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  isISO8601(value, { strict: true });
export function sellerTerms(raw: unknown): SellerTerms {
  const value = raw as SellerTerms;
  if (!value || value.source !== 'SELLER_WORKBOOK')
    invalidInput('Seller workbook terms are required');
  for (const field of [
    'batchCode',
    'documentNo',
    'documentDate',
    'deliveryEvidence',
    'policyCode',
    'policyVersion',
  ] as const) {
    if (
      value[field] !== undefined &&
      (typeof value[field] !== 'string' || value[field]!.length > 2000)
    )
      invalidInput(`Invalid ${field}`);
  }
  if (value.batchCode !== undefined && (!value.batchCode.trim() || value.batchCode.length > 100))
    invalidInput('batchCode phải có 1–100 ký tự.');
  for (const key of ['warranty', 'maintenance'] as const) {
    if (!value[key] || !['YES', 'NO', 'UNKNOWN'].includes(value[key].status))
      invalidInput(`Invalid ${key} status`);
    const snapshot = value[key].snapshot;
    if (
      snapshot &&
      (typeof snapshot !== 'object' ||
        Array.isArray(snapshot) ||
        Object.values(snapshot).some((v) => typeof v !== 'string'))
    )
      invalidInput(`Invalid ${key} snapshot`);
    for (const field of ['effectiveDate', 'endDate'])
      if (snapshot?.[field] && !dateOnly(snapshot[field]))
        invalidInput(`${key}.${field} must be YYYY-MM-DD`);
  }
  if (value.documentDate && !dateOnly(value.documentDate))
    invalidInput('documentDate must be YYYY-MM-DD');
  if (value.sellerHandoverStatus !== undefined && !['DELIVERED', 'PENDING'].includes(value.sellerHandoverStatus))
    invalidInput('sellerHandoverStatus must be DELIVERED or PENDING');
  if (value.customerAdmin !== undefined) {
    const admin = value.customerAdmin;
    if (!admin || typeof admin !== 'object' || Object.keys(admin).some(key => key !== 'name' && key !== 'email') ||
        typeof admin.name !== 'string' || !admin.name.trim() || admin.name.length > 150 ||
        typeof admin.email !== 'string' || admin.email.length > 255 || !isEmail(admin.email))
      invalidInput('Invalid customerAdmin name or email');
  }
  return value;
}

/** Resolve entitlements from source evidence; a model default is never inferred. */
export function importedWarranty(terms: SellerTerms, dates: { purchaseDate?: string; handoverDate?: string }): WarrantyChoice {
  if (terms.warranty.status === 'NO') return { mode: 'NONE', reason: 'Hồ sơ đầu vào xác nhận không có bảo hành.' };
  if (terms.warranty.status === 'UNKNOWN') return { mode: 'UNCONFIRMED' };
  const s = terms.warranty.snapshot ?? {};
  const basis = s.startBasis || (s.effectiveDate ? 'FIXED' : 'HANDOVER');
  if (!['HANDOVER', 'PURCHASE', 'FIXED'].includes(basis)) invalidInput('warranty.startBasis phải là HANDOVER, PURCHASE hoặc FIXED.');
  const months = s.durationMonths ? Number(s.durationMonths) : null;
  if (months !== null && (!Number.isInteger(months) || months < 1 || months > 1200))
    invalidInput('warranty.durationMonths phải có giá trị 1–1200.');
  if (!s.endDate && !months) invalidInput('Cam kết bảo hành cần durationMonths hoặc endDate.');
  const startDate = basis === 'FIXED' ? s.effectiveDate : basis === 'PURCHASE' ? dates.purchaseDate : dates.handoverDate;
  if (!startDate) {
    if (basis === 'HANDOVER') return { mode: 'UNCONFIRMED' };
    invalidInput('Thiếu mốc bắt đầu bảo hành theo cam kết.');
  }
  if (!dateOnly(startDate)) invalidInput('Ngày bắt đầu bảo hành không hợp lệ.');
  const endDate = s.endDate || warrantyEnd(startDate, months!);
  if (!dateOnly(endDate) || endDate < startDate) invalidInput('Ngày kết thúc bảo hành không hợp lệ.');
  return { mode: 'CREATE', startDate, endDate, warrantyType: 'SELLER_COMMITMENT',
    terms: [s.scope, s.coveredCauses && `Nguyên nhân được bảo hành: ${s.coveredCauses}`,
      s.exclusions && `Loại trừ: ${s.exclusions}`, s.customerTerms].filter(Boolean).join('\n') };
}
export function maintenanceCommitment(
  terms: SellerTerms,
  handoverDate: string | null,
) {
  const s = terms.maintenance.snapshot ?? {};
  if (s.countBasis && s.countBasis !== 'PER_EQUIPMENT') invalidInput('maintenance.countBasis phải là PER_EQUIPMENT (số lần cho mỗi thiết bị).');
  if (s.frequencyUnit && !['DAY', 'WEEK', 'MONTH', 'YEAR'].includes(s.frequencyUnit)) invalidInput('maintenance.frequencyUnit không hợp lệ.');
  if (s.frequencyValue && (!Number.isInteger(Number(s.frequencyValue)) || Number(s.frequencyValue) < 1 || Number(s.frequencyValue) > 10000))
    invalidInput('maintenance.frequencyValue không hợp lệ.');
  if (!!s.frequencyUnit !== !!s.frequencyValue) invalidInput('Bổ sung đồng thời đơn vị và giá trị chu kỳ bảo trì.');
  if (s.firstDueDate && !dateOnly(s.firstDueDate)) invalidInput('maintenance.firstDueDate không hợp lệ.');
  if (s.effectiveDate && s.endDate && s.endDate < s.effectiveDate) invalidInput('Ngày kết thúc bảo trì trước ngày hiệu lực.');
  if (terms.maintenance.status !== 'YES')
    return {
      status: terms.maintenance.status,
      planning:
        terms.maintenance.status === 'NO' ? 'NONE' : 'NEEDS_RECONCILIATION',
      fixedDates: [] as string[],
      count: null as number | null,
      terms: s,
    };
  const fixedDates = s.fixedDates
    ? s.fixedDates
        .split(/[,;\n]/)
        .map((v) => v.trim())
        .filter(Boolean)
    : [];
  if (
    fixedDates.some((v) => !dateOnly(v)) ||
    new Set(fixedDates).size !== fixedDates.length
  )
    invalidInput(
      'maintenance.fixedDates must contain distinct YYYY-MM-DD dates',
    );
  const count = s.maintenanceCount
    ? Number(s.maintenanceCount)
    : fixedDates.length || null;
  if (count !== null && (!Number.isInteger(count) || count < 1 || count > 2000))
    invalidInput('maintenanceCount must be 1–2,000');
  if (fixedDates.length && count !== fixedDates.length)
    invalidInput('maintenanceCount must match fixedDates');
  const start = s.effectiveDate || handoverDate;
  if (
    fixedDates.some(
      (date) => (start && date < start) || (s.endDate && date > s.endDate),
    )
  )
    invalidInput('fixedDates must be within the committed effective period');
  return {
    status: terms.maintenance.status,
    planning: 'WAITING_PLANNING',
    fixedDates: fixedDates.sort(),
    count,
    terms: s,
  };
}
