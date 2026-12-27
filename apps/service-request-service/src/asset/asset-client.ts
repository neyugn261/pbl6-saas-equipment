import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MAX_PAGE_SIZE, ServiceHttpClient, type Page } from '@pbl6/service-kit';
import type { AppEnv } from '../config/env.validation';

export const ASSET_CLIENT = Symbol('ASSET_CLIENT');

export interface EquipmentReference {
  defaultServicingBranchId?: string | null;
  id: string;
  customerId: string;
  customerSiteId: string;
  locationId: string | null;
  equipmentName?: string;
  assetCode: string;
  status: 'ACTIVE' | 'IN_SERVICE' | 'OUT_OF_SERVICE' | 'RETIRED';
}

export interface WarrantyStatus {
  equipmentId: string;
  date: string;
  policyVersionId?: string | null;
  policySnapshot?: unknown;
  result: 'IN_WARRANTY' | 'OUT_OF_WARRANTY' | 'NO_WARRANTY';
  warrantyId: string | null;
  endDate: string | null;
}

export interface AssetClient {
  searchEquipmentIds(
    query: string,
    accessToken: string,
    siteId?: string,
    categoryId?: string,
  ): Promise<string[]>;
  getEquipment(
    id: string,
    accessToken: string,
  ): Promise<EquipmentReference | null>;
  getWarrantyStatus(
    id: string,
    accessToken: string,
  ): Promise<WarrantyStatus | null>;
}

@Injectable()
export class HttpAssetClient implements AssetClient {
  private readonly http: ServiceHttpClient;

  constructor(config: ConfigService<AppEnv, true>) {
    this.http = new ServiceHttpClient({
      name: 'asset-service',
      baseUrl: config.get('ASSET_SERVICE_URL', { infer: true }),
    });
  }

  async searchEquipmentIds(
    query: string,
    accessToken: string,
    siteId?: string,
    categoryId?: string,
  ): Promise<string[]> {
    const ids = new Set<string>();
    for (let page = 1; ; page++) {
      const params = new URLSearchParams({
        ...(query ? { q: query } : {}),
        ...(categoryId ? { categoryId } : {}),
        ...(siteId ? { siteId } : {}),
        page: String(page),
        pageSize: String(MAX_PAGE_SIZE),
      });
      const result = await this.http.get<Page<{ id: string }>>(
        `/equipment?${params}`,
        { accessToken },
      );
      for (const item of result.items) ids.add(item.id);
      if (page * result.pageSize >= result.total) return [...ids];
    }
  }

  getEquipment(
    id: string,
    accessToken: string,
  ): Promise<EquipmentReference | null> {
    return this.http.getOrNull<EquipmentReference>(
      `/internal/equipment/${id}`,
      {
        accessToken,
      },
    );
  }

  getWarrantyStatus(
    id: string,
    accessToken: string,
  ): Promise<WarrantyStatus | null> {
    return this.http.getOrNull<WarrantyStatus>(
      `/equipment/${id}/warranty-status`,
      { accessToken },
    );
  }
}
