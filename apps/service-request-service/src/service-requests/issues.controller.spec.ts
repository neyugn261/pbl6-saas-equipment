import { IssuesController } from './issues.controller';

const admin = {
  userType: 'CUSTOMER', roles: ['CUSTOMER_ADMIN'], customerId: 'customer', tenantId: 'tenant',
} as unknown as Parameters<IssuesController['list']>[0];

async function filter(displayStatus: NonNullable<Parameters<IssuesController['list']>[1]['displayStatus']>) {
  const findMany = jest.fn().mockResolvedValue([]);
  const db = {
    customerIssueReport: { findMany, count: () => 0 },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
  };
  const controller = new IssuesController(db as never, {} as never, {} as never, {} as never);
  await controller.list(admin, { displayStatus, siteId: 'site', page: 1, pageSize: 10 });
  const where = findMany.mock.calls[0][0].where;
  expect(where).toMatchObject({ tenantId: 'tenant', customerId: 'customer' });
  expect(where.AND).toContainEqual({ customerSiteId: 'site' });
  return where;
}

it('separates customer confirmation from closed requests', async () => {
  expect((await filter('AWAITING_CONFIRMATION')).request).toEqual({ status: 'RESOLVED' });
  expect((await filter('COMPLETED')).request).toEqual({ status: 'CLOSED' });
});

it('combines both pending states in one scoped queue before pagination', async () => {
  const where = await filter('ACTION_REQUIRED');
  expect(where.status).toBe('PENDING');
  expect(where.siteReview).toBeUndefined();
  expect(where.AND).toEqual([{ customerSiteId: 'site' }]);
});

it('separates pending, closed and rejected reports', async () => {
  expect((await filter('CLOSED_INTERNAL')).AND).toContainEqual({
    OR: [{ siteReview: null }, { siteReview: 'CLOSED' }],
  });
  expect((await filter('PENDING')).AND).toContainEqual({
    siteReview: null,
  });
  expect((await filter('SITE_REJECTED')).siteReview).toBe('REJECTED');
  expect((await filter('SITE_PENDING')).siteReview).toBe('WAITING');
});
