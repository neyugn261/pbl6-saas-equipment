import {
  importedWarranty,
  sellerTerms,
  type SellerTerms,
} from './seller-terms';

const commitment = (batchCode: string, months: string): SellerTerms => ({
  source: 'SELLER_WORKBOOK',
  batchCode,
  warranty: {
    status: 'YES',
    snapshot: {
      durationMonths: months,
      startBasis: 'HANDOVER',
      scope: 'Lỗi sản xuất',
    },
  },
  maintenance: { status: 'YES', snapshot: { maintenanceCount: '2' } },
});

describe('Batch warranty from imported evidence', () => {
  it('keeps two batches of the same model independent and calculates inclusive expiry on the server', () => {
    const first = commitment('LO-01', '12'),
      second = commitment('LO-02', '24');
    expect(
      importedWarranty(first, { handoverDate: '2026-01-01' }),
    ).toMatchObject({ startDate: '2026-01-01', endDate: '2026-12-31' });
    expect(
      importedWarranty(second, { handoverDate: '2026-01-01' }),
    ).toMatchObject({ endDate: '2027-12-31' });
    expect(first.warranty.snapshot?.durationMonths).toBe('12');
  });
  it('retains pending delivery rights without inventing an effective date', () => {
    expect(importedWarranty(commitment('LO-01', '12'), {})).toEqual({
      mode: 'UNCONFIRMED',
    });
    expect(
      importedWarranty(commitment('LO-01', '12'), {
        handoverDate: '2026-12-01',
      }),
    ).toMatchObject({ mode: 'CREATE', endDate: '2027-11-30' });
  });
  it('respects purchase/fixed anchors and different serial handover dates', () => {
    const terms = commitment('LO-01', '12');
    terms.warranty.snapshot!.startBasis = 'PURCHASE';
    expect(
      importedWarranty(terms, {
        purchaseDate: '2026-01-10',
        handoverDate: '2026-02-10',
      }),
    ).toMatchObject({ startDate: '2026-01-10' });
    terms.warranty.snapshot!.startBasis = 'FIXED';
    terms.warranty.snapshot!.effectiveDate = '2026-03-01';
    expect(importedWarranty(terms, {})).toMatchObject({
      startDate: '2026-03-01',
    });
  });
  it('rejects incomplete or contradictory evidence and invalid batch codes', () => {
    const terms = commitment('LO-01', '0');
    expect(() =>
      importedWarranty(terms, { handoverDate: '2026-01-01' }),
    ).toThrow();
    terms.warranty.snapshot = {
      effectiveDate: '2026-02-01',
      endDate: '2026-01-01',
    };
    expect(() => importedWarranty(terms, {})).toThrow();
    expect(() => sellerTerms({ ...terms, batchCode: ' ' })).toThrow();
  });
});
