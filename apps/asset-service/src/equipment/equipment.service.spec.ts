import { ForbiddenException } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { EquipmentService } from './equipment.service';

const customer: Principal = {
  userId: 'admin', sessionId: 'session', permissions: new Set(), accessToken: '', expiresAt: new Date(),
  userType: 'CUSTOMER', tenantId: 'tenant', customerId: 'buyer', roles: ['CUSTOMER_ADMIN'],
};
const query = { page: 1, pageSize: 20, sort: '-createdAt' } as const;

function fixture() {
  const row = {
    id: 'device', customerId: 'buyer', customerSiteId: 'site',
    createdAt: new Date(), updatedAt: new Date(), installationDate: null, purchaseDate: null,
    handoverDate: null, status: 'OUT_OF_SERVICE', warranties: [], model: {},
    registration: {
      id: 'private-id', status: 'DRAFT', deliveryMethod: 'CUSTOMER_SITE',
      importedCommitment: {
        source: 'SELLER_WORKBOOK', batchCode: 'LOT-01', documentNo: 'internal', sellerHandoverStatus: 'PENDING',
      },
    },
  };
  const list = jest.fn().mockResolvedValue({
    rows: [row, { ...row, id: 'legacy', registration: null }], total: 2, asOfDate: '2026-12-26', summary: {},
  });
  const service = new EquipmentService({ list } as never, {} as never, {} as never);
  return { list, service };
}

describe('Customer equipment lots', () => {
  it('returns imported codes but keeps seller documents private and legacy lots null', async () => {
    const { service } = fixture();
    const { items } = await service.list(customer, query);
    expect(items[0]).toMatchObject({ batchCode: 'LOT-01', pendingReceipt: true });
    expect(items[1].batchCode).toBeNull();
    for (const key of ['registrationId', 'sellerImport', 'registrationStatus', 'importedCommitment'])
      expect(items[0]).not.toHaveProperty(key);
  });

  it('passes the lot filter with the authenticated customer scope and rejects staff filters', async () => {
    const { service, list } = fixture();
    const filter = { ...query, batchCode: 'LOT-01' };
    await service.list(customer, filter);
    expect(list).toHaveBeenCalledWith({ tenantId: 'tenant', customerId: 'buyer' }, filter);
    await expect(service.list(customer, { ...filter, deliveryMethod: 'STORE' })).rejects.toThrow(ForbiddenException);
    expect(list).toHaveBeenCalledTimes(1);
  });
});
