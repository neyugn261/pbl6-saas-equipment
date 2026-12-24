
export const tierRank = (code: string) => ({ BASIC: 1, STANDARD: 2, PREMIUM: 3 })[code.toUpperCase()] ?? 0;
export const openUpgradeStatuses = ['PENDING', 'PROCESSING', 'APPROVED'];
type Limits = { equipmentLimit: number; userLimit: number; branchLimit: number };
type Plan = Limits & { code: string; active: boolean };
type Period = Limits & { planCode: string };
type Usage = { equipment: number | null; users: { total: number } | null; branches: number };
export function reachedLimits(usage: Usage, current: Period | null) {
  if (!current) return [];
  return ([
    ['equipment', usage.equipment, current.equipmentLimit],
    ['users', usage.users?.total ?? null, current.userLimit],
    ['branches', usage.branches, current.branchLimit],
  ] as const).filter(([, used, limit]) => used !== null && Number.isSafeInteger(used) && used >= limit && limit > 0)
    .map(([key]) => key);
}
export function supportsUpgrade(code: string) {
  return ['BASIC', 'STANDARD'].includes(code.toUpperCase());
}
export function isHigherPlan(plan: Plan, current: Period, usage: Usage) {
  // A higher tier must preserve signed limits and accommodate known usage.
  return plan.active && tierRank(plan.code) > tierRank(current.planCode) &&
    plan.equipmentLimit >= Math.max(current.equipmentLimit, usage.equipment ?? 0) &&
    plan.userLimit >= Math.max(current.userLimit, usage.users?.total ?? 0) &&
    plan.branchLimit >= Math.max(current.branchLimit, usage.branches) &&
    (plan.equipmentLimit > current.equipmentLimit || plan.userLimit > current.userLimit || plan.branchLimit > current.branchLimit);
}
