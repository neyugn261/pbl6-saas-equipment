import type { CustomerUserMembership } from '../generated/prisma/client.js';

export interface MembershipResponse {
  id: string;
  customerId: string;
  customerSiteId: string | null;
  userId: string;
  status: string;
  updatedAt: Date;
}

export function toMembershipResponse(
  membership: CustomerUserMembership,
): MembershipResponse {
  return {
    id: membership.id,
    customerId: membership.customerId,
    customerSiteId: membership.customerSiteId,
    userId: membership.userId,
    status: membership.status,
    updatedAt: membership.updatedAt,
  };
}
