import { ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ActiveStatus } from '../common/validation';
import { Prisma, type CustomerUserMembership } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueMembershipChanged } from './membership-events';

export type LinkOutcome =
  | { result: 'linked' | 'unchanged'; membership: CustomerUserMembership }
  | { result: 'linked-to-other-customer' }
  | { result: 'linked-to-other-site' };

/**
 * Customer memberships (`customer_user_memberships`). Every change writes
 * `CustomerMembershipChanged` in the same transaction; Identity turns it into
 * the `customer_id` claim (ADR 0003).
 */
@Injectable()
export class MembershipsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string, customerId: string): Promise<CustomerUserMembership[]> {
    return this.prisma.customerUserMembership.findMany({
      where: { tenantId, customerId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async listSite(tenantId: string, customerId: string, customerSiteId: string): Promise<CustomerUserMembership[]> {
    try {
      return await this.prisma.customerUserMembership.findMany({
        where: { tenantId, customerId, customerSiteId, status: 'ACTIVE' },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2022') {
        throw new ServiceUnavailableException({
          code: 'CUSTOMER_SITE_MEMBERSHIPS_UNAVAILABLE',
          message: 'Cần cập nhật cơ sở dữ liệu để xem nhân viên theo chi nhánh.',
        }, { cause: error });
      }
      throw error;
    }
  }

  find(tenantId: string, id: string): Promise<CustomerUserMembership | null> {
    return this.prisma.customerUserMembership.findFirst({ where: { id, tenantId } });
  }

  /**
   * Links the account to the customer. An account has one membership
   * (`user_id` unique): an existing one is re-activated, or moved when
   * `allowMove`; otherwise a link to another customer is reported.
   */
  link(
    tenantId: string,
    customerId: string,
    userId: string,
    allowMove: boolean,
    customerSiteId?: string,
  ): Promise<LinkOutcome> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId}::uuid::text, 0))`;
      await tx.$queryRaw`SELECT id FROM customer_user_memberships WHERE user_id = ${userId}::uuid FOR UPDATE`;
      const existing = await tx.customerUserMembership.findUnique({ where: { userId } });
      if (!existing) {
        const created = await tx.customerUserMembership.create({
          data: { tenantId, customerId, userId, customerSiteId },
        });
        await enqueueMembershipChanged(tx, created);
        return { result: 'linked', membership: created };
      }
      if(existing.membershipKind==='SITE_MANAGER')throw new ForbiddenException();
      const sameCustomer = existing.customerId === customerId;
      if (!sameCustomer && (!allowMove || existing.tenantId !== tenantId)) {
        return { result: 'linked-to-other-customer' };
      }
      if (sameCustomer && customerSiteId && existing.customerSiteId && customerSiteId !== existing.customerSiteId) {
        return { result: 'linked-to-other-site' };
      }
      const nextSiteId = customerSiteId ?? (sameCustomer ? existing.customerSiteId : null);
      if (sameCustomer && existing.status === 'ACTIVE' && nextSiteId === existing.customerSiteId) {
        return { result: 'unchanged', membership: existing };
      }
      const updated = await tx.customerUserMembership.update({
        where: { id: existing.id },
        data: { customerId, customerSiteId: nextSiteId, status: 'ACTIVE' },
      });
      await enqueueMembershipChanged(tx, updated);
      return { result: 'linked', membership: updated };
    });
  }

  /** Null when the membership already has `status`. */
  changeStatus(id: string, status: ActiveStatus): Promise<CustomerUserMembership | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_user_memberships WHERE id = ${id}::uuid FOR UPDATE`;
      const current = await tx.customerUserMembership.findUniqueOrThrow({ where: { id } });
      if(current.membershipKind==='SITE_MANAGER')throw new ForbiddenException();
      if (current.status === status) return null;
      const updated = await tx.customerUserMembership.update({
        where: { id },
        data: { status },
      });
      await enqueueMembershipChanged(tx, updated);
      return updated;
    });
  }
}
