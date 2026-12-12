import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ServiceHttpClient, toPage, toSkipTake } from '@pbl6/service-kit';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
import { conflict, notFound, unprocessable } from '../common/errors';
import type { AuditQueryDto, PlanDto, PlatformListDto } from './dto/subscription.dto';
import type { ContractTermsDto } from './dto/contract.dto';
import { periodEnd, subscriptionPrice, vietnamDay } from './subscription-terms';
import { isUUID } from 'class-validator';

export const presentPeriod = <T extends { total: bigint; mrr: bigint }>(p: T) => ({ ...p, total: Number(p.total), mrr: Number(p.mrr) });

@Injectable()
export class SubscriptionsService {
  constructor(private readonly db: PrismaService, private readonly config?: ConfigService) {}
  tenantLabels(ids: string[]) {
    if (!ids.length || ids.length > 100 || ids.some(id => !isUUID(id))) throw new BadRequestException('Provide 1–100 UUIDs');
    return this.db.tenant.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true, name: true, code: true } });
  }
  async option(kind: string, id: string) {
    const select = { id: true, name: true, code: true };
    const row = kind === 'plans' ? await this.db.subscriptionPlan.findUnique({ where: { id }, select }) :
      kind === 'tenants' ? await this.db.tenant.findFirst({ where: { id, deletedAt: null }, select }) : null;
    if (!row) throw notFound('OPTION_NOT_FOUND', 'Option not found');
    return row;
  }

  async plans(query: PlatformListDto) {
    const where: Prisma.SubscriptionPlanWhereInput = {
      ...(query.active ? { active: query.active === 'true' } : {}),
      ...(query.q ? { OR: [{ code: { contains: query.q, mode: 'insensitive' } }, { name: { contains: query.q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await this.db.$transaction([
      this.db.subscriptionPlan.findMany({ where, orderBy: { code: 'asc' }, ...toSkipTake(query) }),
      this.db.subscriptionPlan.count({ where }),
    ]);
    const day = new Date(vietnamDay());
    const counts = await this.db.subscriptionPeriod.groupBy({ by: ['planId'], where: { planId: { in: rows.map(r => r.id) },
      tenant: { deletedAt: null }, primary: true, cancelled: false, terminatedAt: null, startsOn: { lte: day }, endsExclusive: { gt: day } }, _count: { id: true } });
    return toPage(rows.map(row => ({ ...row, tenantsUsing: counts.find(c => c.planId === row.id)?._count.id ?? 0 })), total, query);
  }

  async savePlan(input: PlanDto, actorId: string, id?: string) {
    return this.db.$transaction(async tx => {
      if (id) await tx.$queryRaw`SELECT id FROM subscription_plans WHERE id = ${id}::uuid FOR UPDATE`;
      const old = id ? await tx.subscriptionPlan.findUnique({ where: { id } }) : null;
      if (id && !old) throw notFound('PLAN_NOT_FOUND', 'Plan not found');
      if (old && (old.version !== input.version || old.code !== input.code))
        throw conflict('PLAN_VERSION_CHANGED', 'Reload plan; code is immutable');
      const { version: _version, ...data } = input;
      const row = old ? await tx.subscriptionPlan.update({ where: { id }, data: { ...data, version: { increment: 1 } } })
        : await tx.subscriptionPlan.create({ data });
      await tx.platformAudit.create({ data: { actorId, targetId: row.id, targetType: 'PLAN',
        action: old ? 'PLAN_UPDATED' : 'PLAN_CREATED',
        before: old ? JSON.parse(JSON.stringify(old)) : undefined, after: JSON.parse(JSON.stringify(row)) } });
      return row;
    });
  }

  /** Caller holds the tenant row lock for all period and revision writes. */
  async sign(tx: Prisma.TransactionClient, tenantId: string, number: string, revisionId: string, input: ContractTermsDto, renewal: boolean) {
    if (!input.planId) {
      if (input.months !== undefined || input.monthlyPrice !== undefined || input.discountBps !== undefined || input.primary !== undefined)
        throw unprocessable('PLAN_REQUIRED', 'Select a subscription plan');
      return; // Legacy legal-only contract; never infer commercial data.
    }
    // Lock catalogue row too: a concurrent withdrawal must serialize with signing.
    await tx.$queryRaw`SELECT id FROM subscription_plans WHERE id = ${input.planId}::uuid FOR UPDATE`;
    const plan = await tx.subscriptionPlan.findUnique({ where: { id: input.planId } });
    if (!plan?.active) throw unprocessable('PLAN_UNAVAILABLE', 'Plan is not offered');
    if (input.plan !== plan.code) throw unprocessable('PLAN_CODE_MISMATCH', 'Legal plan code must match the selected catalogue plan');
    const months = input.months ?? 12, discountBps = input.discountBps ?? 0;
    const monthlyPrice = input.monthlyPrice ?? plan.monthlyPrice;
    const end = periodEnd(input.startsOn, months);
    if (end.endsOn !== input.endsOn) throw unprocessable('PERIOD_END_MISMATCH', 'End date does not match the calendar term');
    const start = new Date(input.startsOn), endsExclusive = new Date(end.endsExclusive);
    const previous = await tx.subscriptionPeriod.findFirst({ where: { tenantId, contractNumber: number, cancelled: false }, orderBy: { endsExclusive: 'desc' } });
    if (renewal && (input.startsOn < vietnamDay() || (previous && start < previous.endsExclusive)))
      throw unprocessable('INVALID_RENEWAL_START', 'Renewal must follow the last signed period and cannot be backdated');
    const primary = input.primary ?? true;
    if (primary) {
      const candidates = await tx.subscriptionPeriod.findMany({ where: { tenantId, primary: true, cancelled: false,
        startsOn: { lt: endsExclusive }, endsExclusive: { gt: start } } });
      const overlap = candidates.some(p => {
        const occupiedEnd = p.terminatedAt ? new Date(vietnamDay(p.terminatedAt)).getTime() + 86400000 : +p.endsExclusive;
        return +start < Math.min(+p.endsExclusive, occupiedEnd);
      });
      if (overlap) throw conflict('PRIMARY_PERIOD_OVERLAP', 'A primary period already occupies these dates');
    }
    const price = subscriptionPrice(monthlyPrice, months, discountBps);
    await tx.subscriptionPeriod.create({ data: { tenantId, contractNumber: number, sourceRevisionId: revisionId,
      planId: plan.id, planCode: plan.code, planName: plan.name, listPrice: plan.monthlyPrice,
      monthlyPrice, months, discountBps, total: BigInt(price.total), mrr: BigInt(price.mrr),
      equipmentLimit: plan.equipmentLimit, userLimit: plan.userLimit, branchLimit: plan.branchLimit,
      startsOn: start, endsExclusive, primary } });
  }

  async tenantTerms(tenantId: string, asOf = new Date()) {
    const today = new Date(vietnamDay(asOf));
    const tenant = await this.db.tenant.findFirst({ where: { id: tenantId, deletedAt: null }, select: { id: true } });
    if (!tenant) throw notFound('TENANT_NOT_FOUND', 'Tenant not found');
    const periods = await this.db.subscriptionPeriod.findMany({ where: { tenantId, primary: true, cancelled: false,
      OR: [{ terminatedAt: null }, { terminatedAt: { gt: asOf } }], endsExclusive: { gt: today } }, orderBy: { startsOn: 'asc' } });
    const current = periods.find(p => p.startsOn <= today), next = periods.find(p => p.startsOn > today);
    const [legal, commercial, primary] = await this.db.$transaction([
      this.db.tenantContract.count({ where: { tenantId } }), this.db.subscriptionPeriod.count({ where: { tenantId } }),
      this.db.subscriptionPeriod.count({ where: { tenantId, primary: true } }),
    ]);
    const candidates = !current ? await this.db.subscriptionPeriod.findMany({ where: { tenantId, primary: false,
      cancelled: false, terminatedAt: null, endsExclusive: { gt: today } }, take: 101, orderBy: { startsOn: 'asc' } }) : [];
    if (candidates.length > 100) throw new ServiceUnavailableException({ code: 'PRIMARY_CANDIDATES_TOO_LARGE', message: 'Review contract scope before selecting a primary period' });
    const onboarding=await this.db.subscriptionRequest.findFirst({where:{tenantId,status:'APPROVED'},select:{id:true,reference:true}});
    return { tenantId, asOf, state: current ? 'ACTIVE' : !legal ? 'NO_CONTRACT' : !commercial ? 'MISSING_TERMS' : !primary ? 'NEEDS_PRIMARY' : 'NO_EFFECTIVE_PERIOD',
      current: current ? presentPeriod(current) : null, next: next ? presentPeriod(next) : null, candidates: candidates.map(presentPeriod),onboarding };
  }

  async makePrimary(tenantId: string, periodId: string, reason: string, actorId: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
      const period = await tx.subscriptionPeriod.findFirst({ where: { id: periodId, tenantId, primary: false, cancelled: false, terminatedAt: null,
        tenant: { deletedAt: null }, endsExclusive: { gt: new Date(vietnamDay()) } } });
      if (!period) throw conflict('PERIOD_STATE_CHANGED', 'Reload eligible non-primary periods');
      const candidates = await tx.subscriptionPeriod.findMany({ where: { tenantId, primary: true, cancelled: false,
        startsOn: { lt: period.endsExclusive }, endsExclusive: { gt: period.startsOn } } });
      if (candidates.some(p => +period.startsOn < Math.min(+p.endsExclusive, p.terminatedAt ? +new Date(vietnamDay(p.terminatedAt)) + 86400000 : +p.endsExclusive)))
        throw conflict('PRIMARY_PERIOD_OVERLAP', 'Another primary period occupies these dates');
      await tx.subscriptionPeriod.update({ where: { id: periodId }, data: { primary: true } });
      await tx.platformAudit.create({ data: { actorId, tenantId, action: 'PRIMARY_PERIOD_CONFIRMED', targetType: 'SUBSCRIPTION_PERIOD', targetId: periodId,
        reason, before: { primary: false }, after: { primary: true } } });
      return { confirmed: true };
    });
  }

  async confirmLegacy(tenantId: string, revisionId: string, input: ContractTermsDto & { reason: string }, actorId: string) {
    return this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
      const revision = await tx.tenantContract.findFirst({ where: { id: revisionId, tenantId, current: true, terminated: false, tenant: { deletedAt: null } } });
      if (!revision) throw notFound('CONTRACT_NOT_FOUND', 'Current non-terminated contract required');
      if (await tx.subscriptionPeriod.count({ where: { tenantId, contractNumber: revision.number } }))
        throw conflict('COMMERCIAL_TERMS_EXIST', 'Signed terms are immutable');
      if (!input.planId || revision.startsOn.toISOString().slice(0, 10) !== input.startsOn || revision.endsOn.toISOString().slice(0, 10) !== input.endsOn)
        throw unprocessable('LEGACY_DATES_MISMATCH', 'Confirm the original legal dates without changing them');
      await this.sign(tx, tenantId, revision.number, revision.id, input, false);
      await tx.platformAudit.create({ data: { actorId, tenantId, action: 'LEGACY_TERMS_CONFIRMED',
        targetId: revisionId, targetType: 'CONTRACT', reason: input.reason, after: { planId: input.planId, primary: input.primary ?? true } } });
      return { confirmed: true };
    });
  }

  async audit(query: AuditQueryDto) {
    const filter = JSON.stringify({ tenantId: query.tenantId, actorId: query.actorId, action: query.action, from: query.from, to: query.to });
    let cursor: { at: string; id: string; asOf: string; filter: string; source: string } | undefined;
    if (query.cursor) {
      try {
        cursor = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
        if (!cursor || cursor.filter !== filter || !/^[0-9a-f-]{36}$/i.test(cursor.id) || !['identity', 'organization'].includes(cursor.source) ||
            !Number.isFinite(Date.parse(cursor.at)) || !Number.isFinite(Date.parse(cursor.asOf))) throw new Error();
      } catch { throw new BadRequestException({ code: 'INVALID_CURSOR', message: 'Reset audit filters' }); }
    }
    const asOf = cursor?.asOf ?? query.asOf ?? new Date().toISOString(), take = query.pageSize ?? 20;
    const where: Prisma.PlatformAuditWhereInput = { tenantId: query.tenantId, actorId: query.actorId, action: query.action,
      occurredAt: { lte: new Date(Math.min(Date.parse(asOf), query.to ? Date.parse(query.to) : Infinity)), ...(query.from ? { gte: new Date(query.from) } : {}) },
      ...(cursor ? { AND: [{ OR: [ { occurredAt: { lt: new Date(cursor.at) } },
        ...(cursor.source === 'organization' ? [{ occurredAt: new Date(cursor.at), id: { lt: cursor.id } }] : []),
      ] }] } : {}) };
    const rows = await this.db.platformAudit.findMany({ where, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: take + 1 });
    const items = rows.map(row => ({ ...row, source: 'organization' })), last = items.at(-1), hasMore = rows.length > take;
    return { items, asOf, source: 'organization', hasMore, nextCursor: hasMore && last ? Buffer.from(JSON.stringify({
      at: last.occurredAt.toISOString(), id: last.id, source: 'organization', asOf, filter,
    })).toString('base64url') : null };
  }

  async combinedAudit(query: AuditQueryDto, accessToken: string) {
    const asOf = query.asOf ?? new Date().toISOString();
    const local = await this.audit({ ...query, asOf });
    const baseUrl = this.config?.get<string>('IDENTITY_SERVICE_URL');
    let remote: typeof local.items = [];
    try {
      if (!baseUrl) throw new Error('Identity unavailable');
      const result = await new ServiceHttpClient({ name: 'identity', baseUrl, timeoutMs: 5000 }).get<{ items: typeof remote }>('/platform/audit-logs', {
        accessToken, query: { ...query, asOf: local.asOf },
      });
      remote = result.items;
    } catch { return { ...local, items: local.items.slice(0, query.pageSize ?? 20), nextCursor: null, hasMore: false, incomplete: true }; }
    const merged = [...local.items, ...remote].sort((a, b) => new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime() ||
      b.source.localeCompare(a.source) || b.id.localeCompare(a.id));
    const take = query.pageSize ?? 20, items = merged.slice(0, take), last = items.at(-1), hasMore = merged.length > take;
    const filter = JSON.stringify({ tenantId: query.tenantId, actorId: query.actorId, action: query.action, from: query.from, to: query.to });
    return { items, asOf: local.asOf, incomplete: false, hasMore, nextCursor: hasMore && last ? Buffer.from(JSON.stringify({
      at: new Date(last.occurredAt).toISOString(), id: last.id, source: last.source, asOf: local.asOf, filter,
    })).toString('base64url') : null };
  }
}
