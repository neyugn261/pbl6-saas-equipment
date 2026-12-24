import { Events, enqueueEvent } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import type { Prisma } from '../generated/prisma/client.js';

type Tx = Prisma.TransactionClient;

/** Serialize all recipient changes for a user before changing roles/link/status. */
export async function lockRecipient(
  tx: Tx,
  userId: string,
  options?: { allowMissing: boolean },
): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  const found = rows.length === 1;
  if (!found && !options?.allowMissing) throw new Error('Recipient user no longer exists');
  return found;
}

/** Call after the business mutation, inside the same Identity transaction. */
export async function enqueueRecipientSnapshot(
  tx: Tx,
  userId: string,
  bootstrapRunId: string | null = null,
): Promise<void> {
  const user = await tx.user.update({
    where: { id: userId },
    data: { recipientRevision: { increment: 1 } },
    include: {
      roles: { include: { role: { select: { code: true } } } },
      customerLink: true,
    },
  });
  // M3 business notifications have no platform audience or tenant-null row.
  if (user.userType === 'PLATFORM_STAFF') return;
  if (!user.tenantId) throw new Error('Tenant recipient has no tenantId');
  const link = user.userType === 'CUSTOMER' ? user.customerLink : null;
  if (link?.membershipKind === 'SITE_MANAGER' && link.customerSiteId) {
    await enqueueEvent(tx, Events.NotificationRecipientSnapshotV2, {
      tenantId:user.tenantId,aggregateId:user.id,correlationId:getCorrelationId(),payload:{
        userId:user.id,userType:'CUSTOMER',accountStatus:user.status as 'ACTIVE'|'SUSPENDED'|'DISABLED',
        roles:['CUSTOMER_SITE_MANAGER'],revision:user.recipientRevision.toString(),bootstrapRunId,
        customerMembership:{membershipId:link.membershipId,customerId:link.customerId,customerSiteId:link.customerSiteId,
          membershipKind:'SITE_MANAGER',status:link.status as 'ACTIVE'|'INACTIVE',sourceChangedAt:link.sourceChangedAt.toISOString()}
      }
    });
    return;
  }
  await enqueueEvent(tx, Events.NotificationRecipientSnapshot, {
    tenantId: user.tenantId,
    aggregateId: user.id,
    payload: {
      userId: user.id,
      userType: user.userType as 'TENANT_STAFF' | 'CUSTOMER',
      accountStatus: user.status as
        'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED',
      roles: [...new Set(user.roles.map((item) => item.role.code))].sort(),
      customerMembership: link
        ? {
            membershipId: link.membershipId,
            customerId: link.customerId,
            status: link.status as 'ACTIVE' | 'INACTIVE',
            sourceChangedAt: link.sourceChangedAt.toISOString(),
          }
        : null,
      revision: user.recipientRevision.toString(),
      bootstrapRunId,
    },
    correlationId: getCorrelationId(),
  });
}
