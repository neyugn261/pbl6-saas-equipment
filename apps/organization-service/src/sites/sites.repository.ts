import { Events, enqueueEvent } from '@pbl6/event-contracts';
import { retireManager } from '../memberships/site-manager.controller';
import { ConflictException, Injectable } from '@nestjs/common';
import {
  CustomerSite,
  Location,
  Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueSiteRouting } from './site-routing';

export type LocationWithCustomer = Location & {
  customerSite: { customerId: string };
};

/**
 * Data access for customer sites and their location trees. A site is only
 * returned while it and its customer are live (not soft-deleted); the same
 * holds for a location and its site.
 */
@Injectable()
export class SitesRepository {
  constructor(private readonly prisma: PrismaService) {}

  lookupByCodes(
    tenantId: string,
    references: Array<{ customerId: string; code: string }>,
  ) {
    return this.prisma.customerSite.findMany({
      where: {
        tenantId,
        deletedAt: null,
        customer: { deletedAt: null },
        OR: references.map(({ customerId, code }) => ({ customerId, code })),
      },
      select: {
        id: true,
        tenantId: true,
        customerId: true,
        code: true,
        name: true,
        address: true,
        status: true,
        defaultServicingBranchId: true,
        customer: {
          select: { code: true, name: true, address: true },
        },
        defaultServicingBranch: {
          select: { id: true, code: true, name: true, status: true },
        },
      },
      orderBy: [{ customerId: 'asc' }, { code: 'asc' }, { id: 'asc' }],
    });
  }

  lookupLocations(
    tenantId: string,
    references: Array<{ customerSiteId: string; code: string }>,
  ) {
    return this.prisma.location.findMany({
      where: {
        tenantId,
        deletedAt: null,
        customerSite: { deletedAt: null, customer: { deletedAt: null } },
        OR: references.map(({ customerSiteId, code }) => ({
          customerSiteId,
          code,
        })),
      },
      select: {
        id: true,
        tenantId: true,
        customerSiteId: true,
        parentId: true,
        code: true,
        name: true,
        type: true,
        status: true,
        customerSite: {
          select: {
            id: true,
            code: true,
            name: true,
            address: true,
            defaultServicingBranchId: true,
            customerId: true,
            customer: {
              select: { code: true, address: true },
            },
          },
        },
      },
      orderBy: [{ customerSiteId: 'asc' }, { code: 'asc' }, { id: 'asc' }],
    });
  }

  locationPathRows(
    tenantId: string,
    siteIds: string[],
    ids: string[],
  ) {
    return this.prisma.location.findMany({
      where: {
        tenantId,
        customerSiteId: { in: siteIds },
        id: { in: ids },
        deletedAt: null,
      },
      select: {
        id: true,
        parentId: true,
        code: true,
        name: true,
        customerSiteId: true,
      },
    });
  }

  displayNames(scope: { tenantId: string; customerId: string | null; customerSiteId?: string }, ids: string[],
  ) {
    return this.prisma.customerSite.findMany({
      where: { tenantId: scope.tenantId, id: { in: [...new Set(ids)], equals: scope.customerSiteId },
        ...(scope.customerId ? { customerId: scope.customerId } : {}),
        deletedAt: null, customer: { deletedAt: null },
      },
      select: { id: true, tenantId: true, name: true, code: true, address: true },
    });
  }

  async displayLocationNames(scope: { tenantId: string; customerId: string | null; customerSiteId?: string }, ids: string[]) {
    const requested = await this.prisma.location.findMany({
      where: {
        tenantId: scope.tenantId,
        customerSiteId: scope.customerSiteId,
        id: { in: [...new Set(ids)] },
        deletedAt: null,
        customerSite: {
          deletedAt: null,
          customer: {
            deletedAt: null,
            ...(scope.customerId ? { id: scope.customerId } : {}),
          },
        },
      },
      select: { id: true, tenantId: true, name: true, code: true, parentId: true, customerSiteId: true },
    });
    const byId = new Map<string, { id: string; name: string; code: string | null; parentId: string | null; customerSiteId: string }>(requested.map(row => [row.id, row]));
    const sites = [...new Set(requested.map(row => row.customerSiteId))];
    let parents = requested.map(row => row.parentId).filter((id): id is string => !!id);
    while (parents.length) {
      const missing = [...new Set(parents.filter(id => !byId.has(id)))];
      if (!missing.length) break;
      const rows = await this.locationPathRows(scope.tenantId, sites, missing);
      rows.forEach(row => byId.set(row.id, row));
      parents = rows.map(row => row.parentId).filter((id): id is string => !!id);
    }
    return requested.map(row => {
      const names: string[] = [], seen = new Set<string>();
      let current = byId.get(row.id);
      while (current && current.customerSiteId === row.customerSiteId && !seen.has(current.id)) {
        seen.add(current.id);
        if (current.name?.trim()) names.unshift(current.name.trim());
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return { id: row.id, tenantId: row.tenantId, code: row.code, name: names.join(' › ') };
    });
  }

  listSites(tenantId: string, customerId: string, membershipUserId?: string): Promise<CustomerSite[]> {
    return this.prisma.customerSite.findMany({
      where: {
        tenantId, customerId, deletedAt: null,
        ...(membershipUserId && { memberships: { some: { userId: membershipUserId, status: 'ACTIVE' } } }),
      },
      orderBy: { code: 'asc' },
    });
  }

  findSite(tenantId: string, id: string): Promise<CustomerSite | null> {
    return this.prisma.customerSite.findFirst({
      where: { id, tenantId, deletedAt: null, customer: { deletedAt: null } },
    });
  }

  createSite(data: Prisma.CustomerSiteUncheckedCreateInput): Promise<CustomerSite> {
    return this.prisma.$transaction(async (tx) => {
      const site = await tx.customerSite.create({ data: { ...data, routingVersion: 1 } });
      await enqueueSiteRouting(tx, site);
      if (!site.defaultServicingBranchId && site.status === 'ACTIVE') {
        await enqueueEvent(tx, Events.CustomerSiteCreated, {
          tenantId: site.tenantId,
          aggregateId: site.id,
          payload: { siteId: site.id, customerId: site.customerId, siteCode: site.code },
        });
      }
      return site;
    });
  }

  updateSite(
    id: string,
    data: Prisma.CustomerSiteUncheckedUpdateInput,
  ): Promise<CustomerSite> {
    return this.prisma.$transaction(async (tx) => {
      const site = await tx.customerSite.update({ where: { id }, data: { ...data, routingVersion: { increment: 1 } },
      });
      if (data.status === 'INACTIVE' && await tx.customerSiteMember.count({
        where: { customerSiteId: id, status: { in: ['ACTIVE', 'PENDING'] } },
      })) {
        throw new ConflictException('Hãy thu hồi quyền nhân viên và xử lý các yêu cầu đang chờ trước khi ngừng cơ sở.');
      }
      if (site.deletedAt || site.status !== 'ACTIVE') await retireManager(tx, site.id);
      await enqueueSiteRouting(tx, site);
      return site;
    });
  }

  /** Soft-deletes the site; contacts tied to it stay with the customer, without a site. */
  softDeleteSite(id: string): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      const site = await tx.customerSite.update({ where: { id }, data: { deletedAt: new Date(), routingVersion: { increment: 1 } },
      });
      if (site.deletedAt || site.status!=='ACTIVE') await retireManager(tx,site.id);
      await enqueueSiteRouting(tx, site);
      await tx.customerContact.updateMany({
        where: { customerSiteId: id },
        data: { customerSiteId: null },
      });
    });
  }

  listLocations(tenantId: string, siteId: string): Promise<Location[]> {
    return this.prisma.location.findMany({
      where: { tenantId, customerSiteId: siteId, deletedAt: null },
      orderBy: [{ parentId: { sort: 'asc', nulls: 'first' } }, { name: 'asc' }],
    });
  }

  /** A live location whose site and customer are live too, with the site's customer. */
  findLocation(tenantId: string, id: string,
  ): Promise<LocationWithCustomer | null> {
    return this.prisma.location.findFirst({
      where: {
        id,
        tenantId,
        deletedAt: null,
        customerSite: { deletedAt: null, customer: { deletedAt: null } },
      },
      include: { customerSite: { select: { customerId: true } } },
    });
  }

  /**
   * Runs a change of one site's location tree with the site row locked, so
   * two concurrent moves cannot build a cycle together.
   */
  inLockedSite<T>(
    siteId: string,
    work: (tree: LocationTree) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_sites WHERE id = ${siteId}::uuid FOR UPDATE`;
      return work(new LocationTree(tx, siteId));
    });
  }
}

/** Location queries inside the transaction of `inLockedSite`. */
export class LocationTree {
  constructor(
    private readonly tx: Prisma.TransactionClient,
    readonly siteId: string,
  ) {}

  /** A live location of this site. */
  find(id: string): Promise<Location | null> {
    return this.tx.location.findFirst({
      where: { id, customerSiteId: this.siteId, deletedAt: null },
    });
  }

  hasLiveChildren(id: string): Promise<boolean> {
    return this.tx.location
      .count({
        where: { parentId: id, customerSiteId: this.siteId, deletedAt: null },
      })
      .then((count) => count > 0);
  }

  create(data: Prisma.LocationUncheckedCreateInput): Promise<Location> {
    return this.tx.location.create({ data });
  }

  update(
    id: string,
    data: Prisma.LocationUncheckedUpdateInput,
  ): Promise<Location> {
    return this.tx.location.update({ where: { id }, data });
  }
}
