import type { Principal } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import type {
  CustomerRef,
  EquipmentSites,
  OrganizationClient,
  SiteRef,
} from './organization-client';

/** No fallback: 404 is a missing reference; other upstream failures propagate. */
export class OrganizationHttpClient implements OrganizationClient {
  constructor(private readonly http: ServiceHttpClient) {}
  equipmentSites(id: string, p: Principal) {
    return this.http.get<EquipmentSites>(`/internal/branches/${id}/equipment-sites`, {
      accessToken: p.accessToken,
    });
  }
  getBranch(id: string, p: Principal) {
    return this.http.getOrNull<{
      id: string;
      status: string;
      name: string;
      code: string;
    }>(
      p.userType === 'CUSTOMER'
        ? `/internal/equipment-branches/${id}`
        : `/branches/${id}`,
      { accessToken: p.accessToken },
    );
  }

  getCustomer(
    customerId: string,
    principal: Principal,
  ): Promise<CustomerRef | null> {
    return this.http.getOrNull<CustomerRef>(
      `/internal/customers/${customerId}`,
      { accessToken: principal.accessToken },
    );
  }

  getSite(
    customerId: string,
    siteId: string,
    locationId: string | undefined,
    principal: Principal,
  ): Promise<SiteRef | null> {
    return this.http.getOrNull<SiteRef>(
      `/internal/customers/${customerId}/sites/${siteId}`,
      {
        accessToken: principal.accessToken,
        query: { locationId },
      },
    );
  }
}
