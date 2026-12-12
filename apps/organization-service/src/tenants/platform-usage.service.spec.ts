import { PlatformUsageService } from './platform-usage.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { ConfigService } from '@nestjs/config';
describe('usage aggregation before pagination', () => {
  const tenants = Array.from({ length: 21 }, (_, i) => ({ id: `tenant-${i}`, code: `T${i}`, name: 'Vendor', status: 'ACTIVE', createdAt: new Date() }));
  const periods = tenants.map(t => ({ tenantId: t.id, primary: true, planCode: 'BASIC', planName: 'Basic', mrr: 100n, total: 1200n,
    equipmentLimit: 100, userLimit: 10, branchLimit: 1, startsOn: new Date('2020-01-01'), endsExclusive: new Date('2090-01-01') }));
  const db = { tenant: { findMany: jest.fn().mockResolvedValue(tenants) }, subscriptionPeriod: { findMany: jest.fn().mockResolvedValue(periods) },
    branch: { groupBy: jest.fn().mockResolvedValue([]) }, $transaction: (values: Promise<unknown>[]) => Promise.all(values) };
  const config = { get: (name: string) => name === 'IDENTITY_SERVICE_URL' ? 'http://identity.test' : 'http://asset.test' };
  const service = new PlatformUsageService(db as unknown as PrismaService, config as ConfigService);
  afterEach(() => { jest.restoreAllMocks(); db.tenant.findMany.mockResolvedValue(tenants); });
  it('finds over-quota tenants outside the first page and preserves summary totals', async () => {
    const fetch = jest.spyOn(global, 'fetch').mockImplementation(async input => {
      const url = new URL(String(input));
      return Response.json({ readAt: new Date().toISOString(), items: tenants.map((t, i) => ({ tenantId: t.id,
        total: url.hostname === 'asset.test' ? (i === 20 ? 115 : 50) : 2, active: 2, validInvited: 0, suspended: 0 })) });
    });
    const result = await service.read({ page: 1, pageSize: 20, quota: 'OVER' }, 'caller-token');
    expect(result.total).toBe(1); expect(result.items[0].tenant.id).toBe('tenant-20');
    expect(result.summary.mrr).toBe(result.summary.plans.reduce((sum, p) => sum + p.mrr, 0));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0][1]?.headers).toMatchObject({ authorization: 'Bearer caller-token' });
  });
  it('marks failed sources unknown, retaining zero only for successful aggregates', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async input => {
      if (String(input).startsWith('http://asset.test')) throw new Error('offline');
      return Response.json({ readAt: new Date().toISOString(), items: tenants.map(t => ({ tenantId: t.id, total: 0, active: 0, validInvited: 0, suspended: 0 })) });
    });
    const result = await service.read({ page: 1, pageSize: 20 }, 'token');
    expect(result.items[0].equipment).toBeNull(); expect(result.items[0].users?.total).toBe(0);
    expect(result.summary.equipmentCoverage).toBe(0); expect(result.failures).toHaveLength(1);
    expect(result.items[0].quota.equipment).toBe('UNKNOWN');
  });
  it('fails explicitly beyond the candidate cap instead of truncating', async () => {
    db.tenant.findMany.mockResolvedValue(Array.from({ length: 1001 }, () => tenants[0]));
    await expect(service.read({ page: 1, pageSize: 20 }, 'token')).rejects.toMatchObject({ response: { code: 'USAGE_SCOPE_TOO_LARGE' } });
  });
  it('counts each tenant once, prioritizing over quota over missing counts', async () => {
    jest.spyOn(global,'fetch').mockImplementation(async input=>{
      if(String(input).startsWith('http://identity.test'))throw new Error('offline');
      return Response.json({items:tenants.map(t=>({tenantId:t.id,total:115}))});
    });
    const result=await service.read({page:1,pageSize:20,quota:'UNKNOWN'},'token');
    expect(result.total).toBe(0);expect(result.summary.quota.OVER).toBe(21);expect(result.summary.quota.UNKNOWN).toBe(0);
    expect(Object.values(result.summary.quota).reduce((a,b)=>a+b,0)).toBe(21);
  });
});
