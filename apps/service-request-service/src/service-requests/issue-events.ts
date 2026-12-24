import {
  enqueueEvent,
  Events,
  type CustomerIssueEvent,
} from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import type {
  CustomerIssueReport,
  Prisma,
} from '../generated/prisma/client.js';
export const groups = {
  FORWARDED: ['NEW'],
  PROCESSING: [
    'REVIEWING',
    'AWAITING_INFO',
    'AWAITING_CUSTOMER_APPROVAL',
    'ACCEPTED',
    'PROCESSING',
    'COST_REJECTED',
  ],
  COMPLETED: ['RESOLVED', 'CLOSED'],
  REJECTED: ['REJECTED', 'CANCELLED'],
};
export function display(status: string, sr?: string, siteReview?:string|null) {
  if(siteReview==='WAITING') return 'SITE_PENDING';
  if(siteReview==='REJECTED') return 'SITE_REJECTED';
  if (status === 'PENDING' || status === 'CLOSED_INTERNAL') return status;
  const key = (Object.keys(groups) as (keyof typeof groups)[]).find(
    (k) => sr && groups[k].includes(sr),
  );
  if (!key) throw new Error('Invalid linked request status');
  return key;
}
export async function issueEvent(
  tx: Prisma.TransactionClient,
  row: CustomerIssueReport,
  displayStatus: CustomerIssueEvent['displayStatus'],
) {
  const {
    tenantId,
    id,
    reportCode,
    customerId,
    customerSiteId,
    reportedBy,
    revision,
  } = row;
  await enqueueEvent(
    tx,
    displayStatus === 'PENDING' || displayStatus === 'SITE_PENDING'
      ? Events.CustomerIssueReported
      : Events.CustomerIssueUpdated,
    {
      tenantId,
      aggregateId: id,
      correlationId: getCorrelationId(),
      payload: {
        reportId: id,
        reportCode,
        customerId,
        customerSiteId,
        reportedBy,
        revision,
        displayStatus,
        changedAt: row.updatedAt.toISOString(),
      },
    },
  );
}
export async function reflectStatus(
  tx: Prisma.TransactionClient,
  request: { tenantId: string; id: string },
  from: string | null,
  to: string,
) {
  if (!from || display('FORWARDED', from) === display('FORWARDED', to)) return;
  const where = { tenantId: request.tenantId, serviceRequestId: request.id };
  const row = await tx.customerIssueReport.findFirst({ where });
  if (row)
    await issueEvent(
      tx,
      await tx.customerIssueReport.update({
        where: { id: row.id },
        data: { revision: { increment: 1 } },
      }),
      display('FORWARDED', to),
    );
}
