import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ServiceHttpClient } from '@pbl6/service-kit';
import type { AppEnv } from '../config/env.validation';

export const INVENTORY_CLIENT = Symbol('INVENTORY_CLIENT');

/** Catalogue fields Service Request needs to price an estimate PART line. */
export interface CatalogPart {
  id: string;
  sku: string;
  name: string;
  unit: string;
  status: string;
  allowFractional: boolean;
  /** Decimal string; null means the catalogue has no standard price yet. */
  standardPrice: string | null;
  pricingVersion: number;
  currency: string;
}

export interface InventoryClient {
  /**
   * Parts of the caller's tenant with the given ids. Unknown or foreign ids
   * are simply absent. At most 50 ids per call (Inventory contract).
   */
  getParts(ids: string[], accessToken: string): Promise<CatalogPart[]>;
}

export const MAX_PRICED_PARTS = 50;

/**
 * Reads the Inventory catalogue with the caller's token (ADR 0004). Inventory
 * re-authorizes `inventory:read` and strips cost prices from the response.
 */
@Injectable()
export class HttpInventoryClient implements InventoryClient {
  private readonly http: ServiceHttpClient;

  constructor(config: ConfigService<AppEnv, true>) {
    this.http = new ServiceHttpClient({
      name: 'inventory-service',
      baseUrl: config.get('INVENTORY_SERVICE_URL', { infer: true }),
    });
  }

  async getParts(ids: string[], accessToken: string): Promise<CatalogPart[]> {
    if (!ids.length) return [];
    const page = await this.http.get<{ items: CatalogPart[] }>('/parts', {
      accessToken,
      query: { ids: ids.join(','), pageSize: MAX_PRICED_PARTS },
    });
    return page.items;
  }
}
