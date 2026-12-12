import { periodEnd, quotaState, subscriptionPrice, vietnamDay } from './subscription-terms';

describe('subscription V3 invariants', () => {
  it('uses exact half-up VND at every boundary', () => {
    expect(subscriptionPrice(1499000, 12, 1000)).toEqual({ base: 17988000, discount: 1798800, total: 16189200, mrr: 1349100 });
    expect(subscriptionPrice(101, 1, 5000).total).toBe(50);
    expect(subscriptionPrice(1000, 3, 1025)).toMatchObject({ discount: 308, total: 2692, mrr: 897 });
    expect(subscriptionPrice(1000000000, 120, 0).total).toBe(120000000000);
    expect(subscriptionPrice(1000000000, 120, 10000).total).toBe(0);
    expect(subscriptionPrice(0, 12, 0).mrr).toBe(0);
    for (const bps of [-1, 1.2, 10001, NaN]) expect(() => subscriptionPrice(100, 1, bps)).toThrow();
  });
  it('clamps the exclusive calendar boundary without rollover', () => {
    expect(periodEnd('2027-01-01', 12).endsOn).toBe('2027-12-31');
    expect(periodEnd('2027-01-31', 1)).toEqual({ endsExclusive: '2027-02-28', endsOn: '2027-02-27' });
    expect(periodEnd('2028-01-31', 1).endsOn).toBe('2028-02-28');
    expect(() => periodEnd('2027-02-29', 1)).toThrow();
    expect(vietnamDay(new Date('2026-12-31T16:59:59.999Z'))).toBe('2026-12-31');
    expect(vietnamDay(new Date('2026-12-31T17:00:00Z'))).toBe('2027-01-01');
  });
  it('distinguishes unknown, zero, near, at and over quota', () => {
    expect([null, 0, 79, 80, 100, 115].map(v => quotaState(v, 100)))
      .toEqual(['UNKNOWN', 'NORMAL', 'NORMAL', 'NEAR', 'AT_LIMIT', 'OVER']);
    expect(quotaState(0, null)).toBe('UNKNOWN');
  });
});
