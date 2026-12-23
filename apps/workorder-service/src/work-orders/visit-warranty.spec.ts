import { hydrateVisit } from './visit-warranty';

const order = {
  serviceRequestId: 'request',
  equipmentId: 'equipment',
  customerId: 'customer',
};
const snapshot = {
  id: 'request',
  ...order,
  status: 'PROCESSING',
  type: 'REPAIR',
  priority: 'NORMAL',
  title: 'Repair',
  onsite: true,
  warrantyResult: 'IN_WARRANTY',
  policy: { schema: 'seller-warranty.v1' },
};

describe('migrated work orders', () => {
  it('hydrates the matching request once and keeps the frozen policy', async () => {
    const migrated = { ...order, onsite: { warranty: 'PENDING' } };
    const request = jest.fn(async () => snapshot);
    await hydrateVisit({ request }, 'token', migrated);
    expect(request).toHaveBeenCalledWith('request', 'token');
    expect(migrated.onsite).toEqual({
      warranty: 'IN_WARRANTY',
      policy: snapshot.policy,
    });
    await hydrateVisit({ request }, 'token', migrated);
    await hydrateVisit({ request }, 'token', order);
    expect(request).toHaveBeenCalledTimes(1);
  });
  it.each([
    null,
    { ...snapshot, customerId: 'other' },
    { ...snapshot, equipmentId: 'other' },
    { ...snapshot, warrantyResult: null },
    { ...snapshot, onsite: false },
  ])('blocks diagnosis when the source cannot be verified', async (source) => {
    const migrated = { ...order, onsite: { warranty: 'PENDING' } };
    await expect(
      hydrateVisit({ request: async () => source }, 'token', migrated),
    ).rejects.toThrow();
    expect(migrated.onsite.warranty).toBe('PENDING');
  });
});
