import type { Principal } from '@pbl6/auth';

/** Responses from Organization's internal endpoints (docs/api/organization.yaml). */
export interface CustomerRef {
  id: string;
  code: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface SiteRef {
  customerId: string;
  siteId: string;
  branchUsers?: string[];
  siteStatus: 'ACTIVE' | 'INACTIVE';
  locationId: string | null;
  defaultServicingBranchId: string | null;
}

export type EquipmentSites = { assigned: string[]; unassigned: string[] };

export interface OrganizationClient {
  equipmentSites?(id: string, principal: Principal): Promise<EquipmentSites>;
  getBranch?(
    id: string,
    principal: Principal,
  ): Promise<{ id: string; status: string; name: string; code: string } | null>;
  getCustomer(
    customerId: string,
    principal: Principal,
  ): Promise<CustomerRef | null>;
  getSite(
    customerId: string,
    siteId: string,
    locationId: string | undefined,
    principal: Principal,
  ): Promise<SiteRef | null>;
}

export const ORGANIZATION_CLIENT = Symbol('ORGANIZATION_CLIENT');
