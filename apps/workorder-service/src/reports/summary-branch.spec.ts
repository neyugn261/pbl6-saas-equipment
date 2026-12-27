import 'reflect-metadata';
import type { Principal } from '@pbl6/auth';
import type { ReportsRepository } from './reports.repository';
import { ReportsService } from './reports.service';

describe('Summary branch authorization', () => {
  const query = {
    from: '2026-12-01T00:00:00+07:00',
    to: '2026-12-25T23:59:59+07:00',
    branchId: '00000000-0000-4000-8000-000000000002',
  };
  const principal = (admin: boolean) =>
    ({
      userType: 'TENANT_STAFF',
      tenantId: '00000000-0000-4000-8000-000000000001',
      roles: [admin ? 'TENANT_ADMIN' : 'SERVICE_MANAGER'],
      branchId: '00000000-0000-4000-8000-000000000003',
    }) as unknown as Principal;
  it('lets Tenant Admin select a branch', async () => {
    const summary = jest
      .fn()
      .mockResolvedValue({
        createdCount: 2,
        completedCount: 1,
        createdByStatus: {},
      });
    const service = new ReportsService({
      summary,
    } as unknown as ReportsRepository);
    expect(await service.summary(principal(true), query)).toMatchObject({
      createdCount: 2,
      completedCount: 1,
    });
    expect(summary.mock.calls[0][3]).toBe(query.branchId);
  });
  it('prevents a service manager reading another branch', async () => {
    const summary = jest.fn();
    const service = new ReportsService({
      summary,
    } as unknown as ReportsRepository);
    await expect(service.summary(principal(false), query)).rejects.toThrow();
    expect(summary).not.toHaveBeenCalled();
  });
});
