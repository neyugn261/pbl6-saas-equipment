import { BulkRow, parseEquipmentCsv } from './bulk.dto';
import { dto } from './registration.dto';
describe('Equipment CSV parser', () => {
  it('accepts UTF-8 BOM, escaped quotes and multiline cells without executing formulas', () => {
    expect(
      parseEquipmentCsv(
        '\uFEFFassetCode,serialNumber,displayName\r\nA,S,"Pump, ""A""\nsecond line"',
        'model',
      ),
    ).toEqual([
      {
        modelId: 'model',
        assetCode: 'A',
        serialNumber: 'S',
        displayName: 'Pump, "A"\nsecond line',
      },
    ]);
  });
  it.each([
    'assetCode,serialNumber\nA',
    'assetCode,serialNumber\n"A,S',
    'assetCode,assetCode,serialNumber\nA,A,S',
    'assetCode,serialNumber,tenantId\nA,S,x',
  ])('rejects malformed input %s', (csv) => {
    expect(() => parseEquipmentCsv(csv, 'model')).toThrow();
  });
  it('rejects empty and oversized batches', () => {
    expect(() =>
      parseEquipmentCsv('assetCode,serialNumber\n', 'model'),
    ).toThrow();
    expect(() =>
      parseEquipmentCsv(
        'assetCode,serialNumber\n' + 'A,S\n'.repeat(2001),
        'model',
      ),
    ).toThrow();
  });

  it('accepts row-scoped customer/site, delivery method and source commitment snapshots', () => {
    const row = dto(BulkRow, {
      modelId: '00000000-0000-4000-8000-000000000001',
      customerId: '00000000-0000-4000-8000-000000000002',
      customerSiteId: '00000000-0000-4000-8000-000000000003',
      assetCode: '0007',
      serialNumber: '000000009',
      deliveryMethod: 'CUSTOMER_SITE',
      warranty: { mode: 'CREATE', startDate: '2026-11-01', endDate: '2027-11-01', warrantyType: 'SELLER_COMMITMENT', terms: 'Parts only' },
      maintenance: { mode: 'UNCONFIRMED' },
      serviceCommitment: {
        source: 'SELLER_WORKBOOK', policyCode: 'PK-01', policyVersion: '02',
        warranty: { status: 'YES', snapshot: { terms: 'Parts only' } },
        maintenance: { status: 'UNKNOWN', snapshot: {} },
      },
    });
    expect(row.assetCode).toBe('0007');
    expect(row.customerId).toBe('00000000-0000-4000-8000-000000000002');
  });
});
