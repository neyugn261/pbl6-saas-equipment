import {
  remainingDemand,
  price,
  checkDiagnosis,
  assertStep,
  type Visit,
} from './onsite';
const part = {
  id: 'a',
  sku: 'SKF',
  name: 'Vòng bi',
  currency: 'VND',
  status: 'ACTIVE',
  standardPrice: '150000.00',
};
const item = { partId: 'a', quantity: 2 };
describe('onsite service', () => {
  it('deducts quantities already in custody when signing a revision', () => {
    expect(
      remainingDemand([item], [{ partId: 'a', quantityOutstanding: '1.00' }]),
    ).toEqual([{ partId: 'a', quantity: 1 }]);
    expect(
      remainingDemand([item], [{ partId: 'a', quantityOutstanding: '2' }]),
    ).toEqual([]);
  });
  it('counts all outstanding issues on a migrated order without a prior ticket', () => {
    expect(remainingDemand([item], [
      { partId: 'a', quantityOutstanding: '1.00' },
      { partId: 'b', quantityOutstanding: '5.00' },
      { partId: 'a', quantityOutstanding: '1.00' },
    ])).toEqual([]);
  });
  it('charges once, even without parts', () => {
    expect(price([], [], false).total).toBe(100000);
    const signed = price(
      [item, { partId: 'b', quantity: 1 }],
      [part, { ...part, id: 'b', standardPrice: '200000' }],
      false,
    );
    expect(signed.total).toBe(600000);
    const updated = price(
      [item],
      [{ ...part, standardPrice: '400000' }],
      false,
    );
    expect(updated.total).toBe(900000);
    expect(signed.lines[0].unitPrice).toBe(150000);
  });
  it('keeps quantities on free warranty repairs', () => {
    expect(price([], [], true).total).toBe(0);
    expect(price([item], [part], true)).toMatchObject({
      labor: 0,
      total: 0,
      lines: [{ quantity: 2 }],
    });
  });
  it('rejects missing, inactive and unpriced parts', () => {
    for (const catalog of [
      [],
      [{ ...part, status: 'INACTIVE' }],
      [{ ...part, standardPrice: null }],
    ])
      expect(() => price([item], catalog, false)).toThrow();
  });
  it('requires a real diagnosis or review, and rejects expired coverage', () => {
    const d = {
      action: 'diagnose',
      version: 0,
      diagnosis: 'X',
      plan: 'Y',
      cause: 'UNKNOWN' as const,
      decision: 'COVERED',
    };
    expect(() => checkDiagnosis(d, 'IN_WARRANTY', null)).toThrow();
    expect(() =>
      checkDiagnosis({ ...d, decision: 'REVIEW' }, 'IN_WARRANTY', null),
    ).not.toThrow();
    expect(() =>
      checkDiagnosis({ ...d, cause: 'MISUSE' }, 'OUT_OF_WARRANTY', null),
    ).toThrow();
  });
  it('prevents stale or out of sequence actions', () => {
    const visit: Visit = {
      step: 'WAITING',
      version: 8,
      history: [],
      warranty: 'NO_WARRANTY',
      policy: null,
    };
    for (const input of [
      { action: 'start-repair', version: 8 },
      { action: 'sync', version: 7 },
      { action: 'sign', version: 8 },
    ])
      expect(() => assertStep(visit, input)).toThrow();
  });
});
