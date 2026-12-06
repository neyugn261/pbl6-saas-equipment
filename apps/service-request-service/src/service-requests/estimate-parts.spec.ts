import { Prisma } from '../generated/prisma/client.js';
import { FakeInventoryClient } from '../inventory/fake-inventory.client';
import {
  assertEstimatePricesCurrent,
  estimatePartIds,
  priceEstimateItems,
} from './estimate-parts';

const PART_ID = '0b8f9c39-6f2e-4a51-9a52-6b8c3c1c2d10';
const part = {
  id: PART_ID,
  sku: 'FLT-01',
  name: 'Lọc gió',
  unit: 'cái',
  status: 'ACTIVE',
  allowFractional: true,
  standardPrice: '1000.50',
  pricingVersion: 2,
  currency: 'VND',
};

describe('estimate part pricing', () => {
  it('does not call Inventory when an estimate has no PART lines', async () => {
    const inventory = new FakeInventoryClient();
    const items = await priceEstimateItems(
      [{ itemType: 'LABOR', description: 'Công', quantity: '1', unitPrice: '5' }],
      'USD',
      inventory,
      'token',
    );
    expect(inventory.calls).toEqual([]);
    expect(items[0]).toMatchObject({ itemType: 'LABOR', partId: null, catalogPricingVersion: null });
  });

  it('always takes the standard price and snapshots the catalogue reference', async () => {
    const inventory = new FakeInventoryClient();
    inventory.parts.set(PART_ID, part);
    const [line] = await priceEstimateItems(
      [{ itemType: 'PART', partId: PART_ID.toUpperCase(), quantity: '1.25' }],
      'VND',
      inventory,
      'token',
    );
    expect(inventory.calls).toEqual([[PART_ID]]);
    expect(line).toMatchObject({
      description: 'FLT-01 · Lọc gió',
      partId: PART_ID,
      partSku: 'FLT-01',
      partUnit: 'cái',
      catalogPricingVersion: 2,
    });
    expect(line.unitPrice.toFixed(2)).toBe('1000.50');
  });

  it('caps PART lines at the Inventory contract limit', () => {
    const items = Array.from({ length: 51 }, (_, index) => ({
      itemType: 'PART' as const,
      partId: `0b8f9c39-6f2e-4a51-9a52-${String(index).padStart(12, '0')}`,
      quantity: '1',
    }));
    expect(() => estimatePartIds(items)).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'ESTIMATE_TOO_MANY_PARTS' }) }),
    );
  });

  it('blocks a changed standard price but not a cost-only pricing edit', () => {
    const stored = [
      {
        id: 'line-1',
        itemType: 'PART',
        description: 'FLT-01 · Lọc gió',
        quantity: new Prisma.Decimal(1),
        unitPrice: new Prisma.Decimal('1000.50'),
        partId: PART_ID,
        partSku: 'FLT-01',
        catalogPricingVersion: 1,
      },
    ];
    expect(() =>
      assertEstimatePricesCurrent(stored, new Map([[PART_ID, part]])),
    ).not.toThrow();
    expect(() =>
      assertEstimatePricesCurrent(
        stored,
        new Map([[PART_ID, { ...part, standardPrice: '1100.00', pricingVersion: 3 }]]),
      ),
    ).toThrow(
      expect.objectContaining({ response: expect.objectContaining({ code: 'ESTIMATE_PART_PRICE_CHANGED' }) }),
    );
  });
});
