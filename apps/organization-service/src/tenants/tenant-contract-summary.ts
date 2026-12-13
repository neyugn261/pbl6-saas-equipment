import type { TenantContract } from '../generated/prisma/client.js';
type SummaryContract = Pick<TenantContract, 'id' | 'number' | 'revision' | 'startsOn' | 'endsOn' | 'terminated'>;
/** Legal contract dates are independent of commercial subscription periods. */
export function tenantContractSummary(contracts: SummaryContract[], total: number, day: Date) {
  return { total, recent: contracts.map(contract => ({
    id: contract.id, number: contract.number, revision: contract.revision,
    startsOn: contract.startsOn.toISOString().slice(0, 10), endsOn: contract.endsOn.toISOString().slice(0, 10),
    status: contract.terminated ? 'TERMINATED' : contract.startsOn > day ? 'UPCOMING' : contract.endsOn < day ? 'EXPIRED' : 'ACTIVE',
  })) };
}