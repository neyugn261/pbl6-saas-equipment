import { IssuesController } from './issues.controller';

const admin = {
  userType: 'CUSTOMER', roles: ['CUSTOMER_ADMIN'], customerId: 'customer', tenantId: 'tenant',
} as Parameters<IssuesController['list']>[0];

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

it('keeps escalated reports after internal closure and separates site decisions', async () => {
  expect((await filter('CLOSED_INTERNAL')).AND).toContainEqual({
    OR: [{ siteReview: null }, { siteReview: { in: ['ESCALATED', 'CLOSED'] } }],
  });
  expect((await filter('PENDING')).AND).toContainEqual({
    OR: [{ siteReview: null }, { siteReview: { in: ['ESCALATED'] } }],
  });
  expect((await filter('SITE_REJECTED')).siteReview).toBe('REJECTED');
  expect((await filter('SITE_PENDING')).siteReview).toBe('WAITING');
});
