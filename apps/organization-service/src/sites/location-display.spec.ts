import { SitesRepository } from './sites.repository';
import type { PrismaService } from '../prisma/prisma.service';

describe('Scoped location display paths', () => {
  it('walks real parents, skips unnamed levels and never follows a parent into another site', async () => {
    const db = {
      location: {
        findMany: jest
          .fn()
          .mockResolvedValueOnce([
            {
              id: 'room',
              tenantId: 'tenant',
              customerSiteId: 'site',
              name: 'Phòng 101',
              code: 'P101',
              parentId: 'floor',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: 'floor',
              customerSiteId: 'site',
              name: ' ',
              code: 'T1',
              parentId: 'building',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: 'building',
              customerSiteId: 'site',
              name: 'Tòa nhà A',
              code: 'A',
              parentId: 'foreign',
            },
          ])
          .mockResolvedValueOnce([
            {
              id: 'foreign',
              customerSiteId: 'other-site',
              name: 'Foreign building',
              code: 'F',
              parentId: null,
            },
          ]),
      },
    };
    const repository = new SitesRepository(db as unknown as PrismaService);
    const result = await repository.displayLocationNames(
      { tenantId: 'tenant', customerId: 'customer' },
      ['room'],
    );
    expect(result).toEqual([
      {
        id: 'room',
        tenantId: 'tenant',
        code: 'P101',
        name: 'Tòa nhà A › Phòng 101',
      },
    ]);
    expect(db.location.findMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant',
          customerSiteId: { in: ['site'] },
        }),
      }),
    );
    expect(
      db.location.findMany.mock.calls[0][0].where.customerSite.customer.id,
    ).toBe('customer');
  });
});
