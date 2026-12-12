/** Exact non-negative VND arithmetic. All results are within Number's safe range. */
export function subscriptionPrice(monthlyPrice: number, months: number, discountBps: number) {
  if (!Number.isSafeInteger(monthlyPrice) || monthlyPrice < 0 || monthlyPrice > 1_000_000_000 ||
      !Number.isInteger(months) || months < 1 || months > 120 ||
      !Number.isInteger(discountBps) || discountBps < 0 || discountBps > 10_000)
    throw new RangeError('Invalid subscription terms');
  const base = BigInt(monthlyPrice) * BigInt(months);
  const discount = (base * BigInt(discountBps) + 5000n) / 10000n;
  const total = base - discount;
  return { base: Number(base), discount: Number(discount), total: Number(total),
    mrr: Number((2n * total + BigInt(months)) / (2n * BigInt(months))) };
}

export function vietnamDay(asOf = new Date()) {
  return new Date(asOf.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

export function periodEnd(startsOn: string, months: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startsOn) || !Number.isInteger(months) || months < 1 || months > 120)
    throw new RangeError('Invalid period');
  const start = new Date(startsOn + 'T00:00:00Z');
  if (!Number.isFinite(+start) || start.toISOString().slice(0, 10) !== startsOn)
    throw new RangeError('Invalid date');
  const year = start.getUTCFullYear(), month = start.getUTCMonth() + months;
  const day = Math.min(start.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  const end = new Date(Date.UTC(year, month, day));
  return { endsExclusive: end.toISOString().slice(0, 10), endsOn: new Date(+end - 86400000).toISOString().slice(0, 10) };
}

export function quotaState(used: number | null, limit: number | null) {
  if (used === null || limit === null || limit <= 0) return 'UNKNOWN';
  if (used > limit) return 'OVER';
  if (used === limit) return 'AT_LIMIT';
  return used * 100 >= limit * 80 ? 'NEAR' : 'NORMAL';
}
