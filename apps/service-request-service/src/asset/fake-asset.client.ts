import type {
  AssetClient,
  EquipmentReference,
  WarrantyStatus,
} from './asset-client';

export class FakeAssetClient implements AssetClient {
  constructor(private readonly defaultBranchId?: string) {}
  readonly equipment = new Map<string, EquipmentReference>();
  readonly warranties = new Map<string, WarrantyStatus>();

  async searchEquipmentIds(query: string, _accessToken: string, siteId?: string): Promise<string[]> {
    const term = query.toLowerCase();
    return [...this.equipment.values()]
      .filter(row => !siteId || row.customerSiteId === siteId)
      .filter(({ assetCode, equipmentName }) =>
        assetCode.toLowerCase().includes(term) || equipmentName?.toLowerCase().includes(term),
      )
      .map(({ id }) => id);
  }

  async getEquipment(
    id: string,
    _accessToken: string,
  ): Promise<EquipmentReference | null> {
    const row = this.equipment.get(id);
    return row
      ? {
          ...row,
          defaultServicingBranchId:
            row.defaultServicingBranchId ?? this.defaultBranchId,
        }
      : null;
  }

  async getWarrantyStatus(
    id: string,
    _accessToken: string,
  ): Promise<WarrantyStatus | null> {
    return this.warranties.get(id) ?? null;
  }
}
