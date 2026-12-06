import type { CatalogPart, InventoryClient } from './inventory-client';

/** In-memory catalogue for tests; keyed by part id. */
export class FakeInventoryClient implements InventoryClient {
  readonly parts = new Map<string, CatalogPart>();
  readonly calls: string[][] = [];

  async getParts(ids: string[], _accessToken: string): Promise<CatalogPart[]> {
    this.calls.push([...ids]);
    return ids
      .map((id) => this.parts.get(id.toLowerCase()))
      .filter((part): part is CatalogPart => part !== undefined);
  }
}
