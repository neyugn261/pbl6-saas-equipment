import { validChecklist, type ChecklistItem } from './model-policies';

export interface MaintenancePackageBody {
  name: string;
  durationMonths: number;
  frequencyUnit: 'DAY' | 'WEEK' | 'MONTH' | 'YEAR';
  frequencyValue: number;
  occurrenceCount: number;
  price: string;
  currency: 'VND';
  plans: {
    id: string;
    name: string;
    occurrences: number[];
    checklist: ChecklistItem[];
  }[];
}
const object = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const integer = (v: unknown, max: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v > 0 && v <= max;
const label = (v: unknown): v is string =>
  typeof v === 'string' && !!v.trim() && v.length <= 200;
/** Each visit belongs to exactly one work plan. Price is total VND per device. */
export function validMaintenancePackage(
  value: unknown,
): value is MaintenancePackageBody {
  if (
    !object(value) ||
    !label(value.name) ||
    !integer(value.durationMonths, 120) ||
    !integer(value.frequencyValue, 10000) ||
    !['DAY', 'WEEK', 'MONTH', 'YEAR'].includes(String(value.frequencyUnit)) ||
    !integer(value.occurrenceCount, 120) ||
    typeof value.price !== 'string' ||
    !/^\d{1,12}$/.test(value.price) ||
    value.currency !== 'VND' ||
    !Array.isArray(value.plans) ||
    !value.plans.length ||
    value.plans.length > 120
  )
    return false;
  if (
    (value.frequencyUnit === 'MONTH' &&
      value.frequencyValue * value.occurrenceCount > value.durationMonths) ||
    (value.frequencyUnit === 'YEAR' &&
      value.frequencyValue * value.occurrenceCount * 12 >
        value.durationMonths) ||
    JSON.stringify(value).length > 80000
  )
    return false;
  const seen = new Set<number>(),
    ids = new Set<string>();
  for (const plan of value.plans) {
    if (
      !object(plan) ||
      typeof plan.id !== 'string' ||
      !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(plan.id) ||
      ids.has(plan.id.toLowerCase()) ||
      !label(plan.name) ||
      !Array.isArray(plan.occurrences) ||
      !plan.occurrences.length ||
      !validChecklist(plan.checklist) ||
      !(plan.checklist as unknown[]).length
    )
      return false;
    ids.add(plan.id.toLowerCase());
    for (const n of plan.occurrences) {
      if (!integer(n, value.occurrenceCount) || seen.has(n)) return false;
      seen.add(n);
    }
  }
  return seen.size === value.occurrenceCount;
}
