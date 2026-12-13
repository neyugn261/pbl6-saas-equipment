import type { tenantContractSummary } from "./tenant-contract-summary";
import type { Tenant } from '../generated/prisma/client.js';

export type TenantResponse = Omit<Tenant, 'deletedAt'> & { contractSummary?: ReturnType<typeof tenantContractSummary> };

export function toTenantResponse(tenant: Tenant): TenantResponse {
  return {
    id: tenant.id,
    code: tenant.code,
    name: tenant.name,
    legalName: tenant.legalName,
    taxCode: tenant.taxCode,
    address: tenant.address,
    email: tenant.email,
    phone: tenant.phone,
    contactName: tenant.contactName,
    status: tenant.status,
    plan: tenant.plan,
    createdAt: tenant.createdAt,
    updatedAt: tenant.updatedAt,
  };
}
