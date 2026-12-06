import { isEmail, isISO8601 } from 'class-validator';
import { invalidInput } from './registration.dto';

export function sellerWarrantySnapshot(terms: SellerTerms, registrationId: string, startDate: string, endDate: string) {
  return {
    schema: 'seller-warranty.v1', registrationId, status: 'YES', terms: terms.warranty.snapshot ?? {},
    documentNo: terms.documentNo ?? null, documentDate: terms.documentDate ?? null, startDate, endDate,
  };
}
export type ServiceStatus = 'YES' | 'NO' | 'UNKNOWN';
export interface SellerTerms {
  source: 'SELLER_WORKBOOK';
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
export function maintenanceCommitment(
  terms: SellerTerms,
  handoverDate: string | null,
) {
  const s = terms.maintenance.snapshot ?? {};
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
