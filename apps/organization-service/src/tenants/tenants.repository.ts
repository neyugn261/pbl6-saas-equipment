import { Injectable } from '@nestjs/common';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { getCorrelationId, toSkipTake } from '@pbl6/service-kit';
import { Prisma, Tenant, type SubscriptionPeriod, type TenantContract } from '../generated/prisma/client.js';
import { vietnamDay } from './subscription-terms';
import { PrismaService } from '../prisma/prisma.service';
import type { ListTenantsQueryDto, TenantStatus } from './dto/tenant.dto';

/**
 * Data access for tenants. Every change that other services must learn about
 * writes its event to `outbox_events` in the same transaction (ADR 0005).
 */
@Injectable()
export class TenantsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(query: ListTenantsQueryDto): Promise<[(Tenant & { subscriptionPeriods: SubscriptionPeriod[]; contracts: Pick<TenantContract, "id" | "number" | "revision" | "startsOn" | "endsOn" | "terminated">[]; _count: { contracts: number } })[], number]> {
    const day = new Date(vietnamDay());
    const effective: Prisma.SubscriptionPeriodWhereInput = { primary: true, cancelled: false, terminatedAt: null,
      startsOn: { lte: day }, endsExclusive: { gt: day } };
    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      status: query.status,
      ...(query.q ? { OR: ['name', 'code', 'taxCode'].map(key => ({ [key]: { contains: query.q, mode: 'insensitive' } })) } : {}),
      ...(query.planId || query.contractState ? { subscriptionPeriods: query.contractState === 'NONE' ? { none: effective } : { some: { ...effective,
        planId: query.planId, ...(query.contractState === 'EXPIRING' ? { endsExclusive: { gt: day, lte: new Date(+day + 31 * 86400000) } } : {}) } } } : {}),
    };
    return this.prisma.$transaction([
      this.prisma.tenant.findMany({ where, orderBy: { code: 'asc' }, ...toSkipTake(query), include: {
        subscriptionPeriods: { where: effective },
        contracts: { where: { current: true }, orderBy: [{ signedOn: 'desc' }, { number: 'asc' }, { revision: 'desc' }], take: 2,
          select: { id: true, number: true, revision: true, startsOn: true, endsOn: true, terminated: true } },
        _count: { select: { contracts: { where: { current: true } } } },
      } }),
      this.prisma.tenant.count({ where }),
    ]);
  }

  find(id: string): Promise<Tenant | null> {
    return this.prisma.tenant.findFirst({ where: { id, deletedAt: null } });
  }

  /** Creates the tenant and its `TenantCreated` event together. */
  create(data: Prisma.TenantCreateInput, actorId?: string): Promise<Tenant> {
    return this.prisma.$transaction(tx => this.createWithin(tx, data, actorId));
  }

  async createWithin(tx: Prisma.TransactionClient, data: Prisma.TenantCreateInput, actorId?: string): Promise<Tenant> {
      const tenant = await tx.tenant.create({ data });
      if (actorId) await tx.platformAudit.create({ data: { actorId, tenantId: tenant.id,
        action: 'TENANT_CREATED', targetType: 'TENANT', targetId: tenant.id,
        after: { code: tenant.code, name: tenant.name, status: tenant.status } } });
      await enqueueEvent(tx, Events.TenantCreated, {
        tenantId: tenant.id,
        aggregateId: tenant.id,
        payload: {
          tenantId: tenant.id,
          code: tenant.code,
          name: tenant.name,
          status: tenant.status as TenantStatus,
        },
        correlationId: getCorrelationId(),
      });
      return tenant;
  }

  update(id: string, data: Prisma.TenantUpdateInput, actorId?: string): Promise<Tenant> {
    return this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.tenant.findUniqueOrThrow({ where: { id } });
      const row = await tx.tenant.update({ where: { id }, data });
      if (actorId) await tx.platformAudit.create({ data: { actorId, tenantId: id,
        action: 'TENANT_UPDATED', targetType: 'TENANT', targetId: id,
        before: { name: before.name, status: before.status }, after: { name: row.name, status: row.status } } });
      return row;
    });
  }

  /**
   * Changes the status and writes `TenantStatusChanged` together. The row is
   * locked first, so `previousStatus` is the status this change replaced even
   * when two changes race. Returns null when the status is already `status`.
   */
  changeStatus(id: string, status: TenantStatus, actorId?: string, reason?: string): Promise<Tenant | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.tenant.findUniqueOrThrow({ where: { id } });
      if (current.status === status) return null;
      const tenant = await tx.tenant.update({ where: { id }, data: { status } });
      if (actorId) await tx.platformAudit.create({ data: { actorId, tenantId: id,
        action: 'TENANT_STATUS_CHANGED', targetType: 'TENANT', targetId: id, reason,
        before: { status: current.status }, after: { status } } });
      await enqueueEvent(tx, Events.TenantStatusChanged, {
        tenantId: tenant.id,
        aggregateId: tenant.id,
        payload: {
          tenantId: tenant.id,
          code: tenant.code,
          status,
          previousStatus: current.status as TenantStatus,
          changedAt: tenant.updatedAt.toISOString(),
        },
        correlationId: getCorrelationId(),
      });
      return tenant;
    });
  }
}
