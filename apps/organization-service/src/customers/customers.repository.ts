import { Injectable } from '@nestjs/common';
import type { DataScope } from '@pbl6/auth';
import { toSkipTake } from '@pbl6/service-kit';
import { codeOrNameMatches, type ListQueryDto } from '../common/validation';
import {
  Customer,
  CustomerContact,
  Prisma,
} from '../generated/prisma/client.js';
import { enqueueMembershipChanged } from '../memberships/membership-events';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueSiteRouting } from '../sites/site-routing';

/** Data access for customers and their contacts. Soft-deleted rows are never returned. */
@Injectable()
export class CustomersRepository {
  constructor(private readonly prisma: PrismaService) {}

  displayNames(scope: DataScope, ids: string[]) {
    return this.prisma.customer.findMany({
      where: {
        tenantId: scope.tenantId,
        id: {
          in: [...new Set(ids)],
          ...(scope.customerId ? { equals: scope.customerId } : {}),
        },
        deletedAt: null,
      },
      select: { id: true, tenantId: true, name: true, code: true },
    });
  }

  /** `onlyId` limits the list to one customer (CUSTOMER accounts). */
  async list(
    tenantId: string,
    onlyId: string | null,
    query: ListQueryDto,
  ): Promise<[Customer[], number]> {
    const where: Prisma.CustomerWhereInput = {
      tenantId,
      deletedAt: null,
      status: query.status,
      ...(onlyId === null ? {} : { id: onlyId }),
      ...codeOrNameMatches(query.q),
    };
    return this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        include: {
          _count: {
            select: {
              sites: { where: { deletedAt: null } },
              contacts: { where: { deletedAt: null } },
            },
          },
        },
        orderBy: { code: 'asc' },
        ...toSkipTake(query),
      }),
      this.prisma.customer.count({ where }),
    ]);
  }

  lookupByCodes(tenantId: string, onlyId: string | null, codes: string[]) {
    return this.prisma.customer.findMany({
      where: {
        tenantId,
        deletedAt: null,
        code: { in: codes },
        ...(onlyId ? { id: onlyId } : {}),
      },
      select: {
        id: true,
        code: true,
        name: true,
        address: true,
        status: true,
      },
      orderBy: [{ code: 'asc' }, { id: 'asc' }],
    });
  }

  lookupContacts(
    tenantId: string,
    onlyId: string | null,
    references: Array<{ customerId: string; code: string }>,
  ) {
    return this.prisma.customerContact.findMany({
      where: {
        tenantId,
        deletedAt: null,
        code: {
          in: [...new Set(references.map((reference) => reference.code))],
        },
        ...(onlyId ? { customerId: onlyId } : {}),
        OR: references.map(({ customerId, code }) => ({ customerId, code })),
        customer: { deletedAt: null },
      },
      select: {
        id: true,
        code: true,
        customerId: true,
        customerSiteId: true,
        name: true,
        email: true,
        phone: true,
        position: true,
        isPrimary: true,
      },
      orderBy: [{ customerId: 'asc' }, { code: 'asc' }, { id: 'asc' }],
    });
  }

  find(tenantId: string, id: string): Promise<Customer | null> {
    return this.prisma.customer.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
  }

  create(data: Prisma.CustomerUncheckedCreateInput): Promise<Customer> {
    return this.prisma.customer.create({ data });
  }

  update(
    id: string,
    data: Prisma.CustomerUncheckedUpdateInput,
  ): Promise<Customer> {
    return this.prisma.customer.update({ where: { id }, data });
  }

  /**
   * Soft-deletes the customer and deactivates its active memberships in the
   * same transaction, each with `CustomerMembershipChanged`: its accounts
   * lose the `customer_id` claim at their next token refresh (ADR 0003).
   */
  softDelete(id: string): Promise<void> {
    return this.prisma.$transaction(async (tx) => {
      await tx.customer.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      const sites = await tx.customerSite.findMany({
        where: { customerId: id },
      });
      for (const site of sites) {
        const changed = await tx.customerSite.update({
          where: { id: site.id },
          data: { routingVersion: { increment: 1 } },
        });
        await enqueueSiteRouting(tx, changed);
      }
      const active = await tx.customerUserMembership.findMany({
        where: { customerId: id, status: 'ACTIVE' },
      });
      for (const membership of active) {
        const updated = await tx.customerUserMembership.update({
          where: { id: membership.id },
          data: { status: 'INACTIVE' },
        });
        await enqueueMembershipChanged(tx, updated);
      }
    });
  }

  listContacts(
    tenantId: string,
    customerId: string,
  ): Promise<CustomerContact[]> {
    return this.prisma.customerContact.findMany({
      where: { tenantId, customerId, deletedAt: null },
      orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }],
    });
  }

  /** A live contact whose customer is live too. */
  findContact(tenantId: string, id: string): Promise<CustomerContact | null> {
    return this.prisma.customerContact.findFirst({
      where: { id, tenantId, deletedAt: null, customer: { deletedAt: null } },
    });
  }

  /** True when the site is a live site of the customer. */
  async isSiteOfCustomer(
    tenantId: string,
    customerId: string,
    siteId: string,
  ): Promise<boolean> {
    const count = await this.prisma.customerSite.count({
      where: { id: siteId, tenantId, customerId, deletedAt: null },
    });
    return count > 0;
  }

  /**
   * Creates a contact. A primary contact takes the flag from the previous one
   * in the same transaction (partial unique index uq_customer_contacts_primary).
   */
  createContact(
    data: Prisma.CustomerContactUncheckedCreateInput,
  ): Promise<CustomerContact> {
    return this.prisma.$transaction(async (tx) => {
      if (data.isPrimary) {
        await this.clearPrimary(tx, data.customerId, null);
      }
      return tx.customerContact.create({ data });
    });
  }

  /** Updates a contact; `isPrimary: true` moves the flag as in `createContact`. */
  updateContact(
    contact: CustomerContact,
    data: Prisma.CustomerContactUncheckedUpdateInput,
  ): Promise<CustomerContact> {
    return this.prisma.$transaction(async (tx) => {
      if (data.isPrimary === true) {
        await this.clearPrimary(tx, contact.customerId, contact.id);
      }
      return tx.customerContact.update({ where: { id: contact.id }, data });
    });
  }

  private clearPrimary(
    tx: Prisma.TransactionClient,
    customerId: string,
    exceptId: string | null,
  ): Promise<Prisma.BatchPayload> {
    return tx.customerContact.updateMany({
      where: {
        customerId,
        isPrimary: true,
        deletedAt: null,
        ...(exceptId === null ? {} : { id: { not: exceptId } }),
      },
      data: { isPrimary: false },
    });
  }
}
