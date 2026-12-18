import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServiceHttpClient, toPage } from '@pbl6/service-kit';
import { PrismaService } from '../prisma/prisma.service';
import { presentPeriod } from './subscriptions.service';
import { quotaState, vietnamDay } from './subscription-terms';
import type { PlatformListDto } from './dto/subscription.dto';

type Count = { tenantId: string; total: number; active?: number; validInvited?: number; suspended?: number };
type Counts = { readAt: string; items: Count[] };
@Injectable()
export class PlatformUsageService {
  constructor(private readonly db: PrismaService, private readonly config: ConfigService) {}
  async read(query: PlatformListDto, accessToken: string, tenantSelf = false) {
    const asOf = new Date(), day = new Date(vietnamDay(asOf));
    const tenants = await this.db.tenant.findMany({ where: { deletedAt: null, id: query.tenantId, status: query.status,
      ...(query.q ? { OR: ['code', 'name', 'taxCode'].map(key => ({ [key]: { contains: query.q, mode: 'insensitive' } })) } : {}),
    }, select: { id: true, name: true, code: true, status: true, createdAt: true }, orderBy: { code: 'asc' }, take: 1001 });
    if (tenants.length > 1000) throw new ServiceUnavailableException({ code: 'USAGE_SCOPE_TOO_LARGE', message: 'Narrow to at most 1000 tenants' });
    const ids = tenants.map(t => t.id);
    const [periods, branches] = await this.db.$transaction([
      this.db.subscriptionPeriod.findMany({ where: { tenantId: { in: ids }, primary: true, cancelled: false,
        OR: [{ terminatedAt: null }, { terminatedAt: { gt: asOf } }], endsExclusive: { gt: day } }, orderBy: { startsOn: 'asc' } }),
      this.db.branch.groupBy({ by: ['tenantId'], where: { tenantId: { in: ids }, deletedAt: null }, _count: { id: true } }),
    ]);
    const identity = new Map<string, Count>(), asset = new Map<string, Count>();
    const readAt: Record<string, string | null> = { organization: new Date().toISOString(), identity: null, asset: null };
    const failures: string[] = [];
    // Batches of 100; at most two calls concurrently, no tenant N+1.
    for (let start = 0; start < ids.length; start += 100) {
      const batch = ids.slice(start, start + 100);
      await Promise.all(['identity', 'asset'].map(async source => {
        const baseUrl = this.config.get<string>(source === 'identity' ? 'IDENTITY_SERVICE_URL' : 'ASSET_SERVICE_URL');
        try {
          if (!baseUrl) throw new Error('Missing service URL');
          const result = await new ServiceHttpClient({ name: source, baseUrl, timeoutMs: 5000 }).get<Counts>(tenantSelf ? '/subscription/usage-counts' : '/platform/usage-counts', {
            accessToken, query: tenantSelf ? undefined : { tenantIds: batch.join(','), asOf: asOf.toISOString() },
          });
          const target = source === 'identity' ? identity : asset;
          for (const row of result.items) {
            if (batch.includes(row.tenantId) && Number.isSafeInteger(row.total) && row.total >= 0) target.set(row.tenantId, row);
          }
          readAt[source] = result.readAt;
        } catch { failures.push(`${source}:${start / 100}`); }
      }));
    }
    const all = tenants.map(t => {
      const own = periods.filter(p => p.tenantId === t.id), current = own.find(p => p.startsOn <= day), next = own.find(p => p.startsOn > day);
      const equipment = asset.get(t.id)?.total ?? null, users = identity.get(t.id) ?? null;
      const branchCount = branches.find(b => b.tenantId === t.id)?._count.id ?? 0;
      const quota = { equipment: quotaState(equipment, current?.equipmentLimit ?? null),
        users: quotaState(users?.total ?? null, current?.userLimit ?? null), branches: quotaState(branchCount, current?.branchLimit ?? null) };
      const state = ['OVER', 'UNKNOWN', 'AT_LIMIT', 'NEAR', 'NORMAL'].find(s => Object.values(quota).includes(s as typeof quota.equipment))!;
      return { tenant: t, current: current ? presentPeriod(current) : null, next: next ? presentPeriod(next) : null,
        equipment, users, branches: branchCount, quota, state };
    });
    const byPlan = new Map<string, { code: string; name: string; tenants: number; mrr: number }>();
    for (const row of all) {
      const p = row.current, code = p?.planCode ?? 'UNDETERMINED';
      const group = byPlan.get(code) ?? { code, name: p?.planName ?? 'Chưa xác định gói', tenants: 0, mrr: 0 };
      group.tenants++; group.mrr += p?.mrr ?? 0; byPlan.set(code, group);
    }
    const known = all.filter(r => r.current);
    const summary = { tenants: all.length, active: all.filter(r => r.tenant.status === 'ACTIVE').length,
      mrr: known.reduce((sum, r) => sum + r.current!.mrr, 0), mrrCoverage: known.length,
      equipment: all.reduce((sum, r) => sum + (r.equipment ?? 0), 0), equipmentCoverage: all.filter(r => r.equipment !== null).length,
      plans: [...byPlan.values()], quota: Object.fromEntries(['NORMAL', 'NEAR', 'AT_LIMIT', 'OVER', 'UNKNOWN'].map(state => [state, all.filter(r => r.state === state).length])) };
    const matching = all.filter(r => (!query.planId || r.current?.planId === query.planId) &&
      (!query.quota || r.state === query.quota));
    return { ...toPage(matching.slice(((query.page ?? 1) - 1) * (query.pageSize ?? 20), (query.page ?? 1) * (query.pageSize ?? 20)), matching.length, query),
      asOf, readAt, failures, summary, unknownTenants: all.filter(r => Object.values(r.quota).includes('UNKNOWN')).length };
  }
}
