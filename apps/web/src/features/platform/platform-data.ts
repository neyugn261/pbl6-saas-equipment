export type Plan = {
  id: string;
  code: string;
  name: string;
  description?: string;
  monthlyPrice: number;
  equipmentLimit: number;
  userLimit: number;
  branchLimit: number;
  active: boolean;
  version: number;
  tenantsUsing?: number;
};
export type Period = {
  id: string;
  planCode: string;
  planName: string;
  monthlyPrice: number;
  months: number;
  discountBps: number;
  total: number;
  mrr: number;
  startsOn: string;
  endsExclusive: string;
  equipmentLimit: number;
  userLimit: number;
  branchLimit: number;
};
export type UsageRow = {
  tenant: {
    id: string;
    name: string;
    code: string;
    status: string;
    createdAt: string;
  };
  state?: string;
  current: Period | null;
  next: Period | null;
  equipment: number | null;
  branches: number;
  users: {
    total: number;
    active: number;
    validInvited: number;
    suspended: number;
  } | null;
  quota: { equipment: string; users: string; branches: string };
};
export type Usage = {
  items: UsageRow[];
  total: number;
  page: number;
  failures: string[];
  asOf: string;
  summary: {
    tenants: number;
    active: number;
    mrr: number;
    mrrCoverage: number;
    quota?: Record<string, number>;
    equipment: number;
    equipmentCoverage: number;
    plans: { code: string; name: string; tenants: number; mrr: number }[];
  };
};
export const money = (value: number) =>
  new Intl.NumberFormat("vi-VN", {
    style: "currency",
    currency: "VND",
    maximumFractionDigits: 0,
  }).format(value);
export const vnDate = (date: string) =>
  new Date(date).toLocaleDateString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
export const endDate = (exclusive: string) =>
  vnDate(new Date(Date.parse(exclusive) - 86400000).toISOString());

export function previewPrice(price: number, months: number, bps: number) {
  if (
    ![price, months, bps].every(Number.isSafeInteger) ||
    price < 0 ||
    price > 1e9 ||
    months < 1 ||
    months > 120 ||
    bps < 0 ||
    bps > 10000
  )
    return null;
  const base = BigInt(price) * BigInt(months),
    discount = (base * BigInt(bps) + 5000n) / 10000n;
  return Number(base - discount);
}
export function exclusiveEnd(start: string, months: number) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(start) ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > 120
  )
    return "";
  const d = new Date(start + "T00:00:00Z");
  if (!Number.isFinite(+d) || d.toISOString().slice(0, 10) !== start) return "";
  const m = d.getUTCMonth() + months,
    y = d.getUTCFullYear();
  return new Date(
    Date.UTC(
      y,
      m,
      Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()),
    ) - 86400000,
  )
    .toISOString()
    .slice(0, 10);
}
