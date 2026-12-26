import { Injectable } from '@nestjs/common';
import type { DataScope } from '@pbl6/auth';
import { notFound, unprocessable } from '../common/errors';
import { assertCustomerVisible } from '../common/scope';
import type { Location } from '../generated/prisma/client.js';
import { LOCATION_TYPES, type CreateLocationDto, type UpdateLocationDto } from './dto/location.dto';
import { createsCycle } from './location-cycle';
import { type LocationResponse, toLocationResponse } from './site.response';
import { type LocationTree, SitesRepository } from './sites.repository';
import { SitesService } from './sites.service';

function assertOrder(parent: string, child: string) {
  const levels: readonly string[] = LOCATION_TYPES;
  if (levels.indexOf(parent) < 0 || levels.indexOf(parent) >= levels.indexOf(child)) {
    throw unprocessable('LOCATION_HIERARCHY', 'Thứ tự hợp lệ là Tòa nhà → Tầng → Khu vực → Phòng. Có thể bỏ qua cấp.');
  }
}

@Injectable()
export class LocationsService {
  constructor(
    private readonly sites: SitesService,
    private readonly repository: SitesRepository,
  ) {}

  /** The whole tree of a site as a flat list (parents before children of the same level). */
  async list(scope: DataScope, siteId: string): Promise<LocationResponse[]> {
    await this.sites.load(scope, siteId);
    const locations = await this.repository.listLocations(scope.tenantId, siteId);
    return locations.map(toLocationResponse);
  }

  async create(
    scope: DataScope,
    siteId: string,
    input: CreateLocationDto,
  ): Promise<LocationResponse> {
    const site = await this.sites.load(scope, siteId);
    if (site.status !== 'ACTIVE' || (scope.customerSiteId && scope.customerSiteId !== siteId))
      throw notFound('SITE_NOT_FOUND', 'Site not found');
    const location = await this.repository.inLockedSite(site.id, async (tree) => {
      if (input.parentId) await this.assertParent(tree, input.parentId, input.type);
      return tree.create({ ...input, tenantId: scope.tenantId, customerSiteId: site.id });
    });
    return toLocationResponse(location);
  }

  async update(
    scope: DataScope,
    id: string,
    input: UpdateLocationDto,
  ): Promise<LocationResponse> {
    const current = await this.load(scope, id);
    const location = await this.repository.inLockedSite(
      current.customerSiteId,
      async (tree) => {
        const node = await tree.find(id);
        if (!node) throw notFound('LOCATION_NOT_FOUND', 'Location not found');
        const type = input.type ?? node.type;
        const parentId = input.parentId === undefined ? node.parentId : input.parentId;
        if (input.parentId) {
          const cycle = await createsCycle(id, input.parentId, async (locationId) =>
            (await tree.find(locationId))?.parentId ?? null,
          );
          if (cycle) {
            throw unprocessable(
              'LOCATION_CYCLE',
              'A location cannot be moved under itself or one of its descendants',
            );
          }
        }
        if (parentId) await this.assertParent(tree, parentId, type, node.parentId);
        if (type !== node.type) {
          for (const child of await tree.childTypes(id)) assertOrder(type, child.type);
        }
        return tree.update(id, input);
      },
    );
    return toLocationResponse(location);
  }

  private async load(scope: DataScope, id: string): Promise<Location> {
    const location = await this.repository.findLocation(scope.tenantId, id);
    if (!location) throw notFound('LOCATION_NOT_FOUND', 'Location not found');
    if (scope.customerSiteId && location.customerSiteId !== scope.customerSiteId)
      throw notFound('LOCATION_NOT_FOUND', 'Location not found');
    assertCustomerVisible(scope, location.customerSite.customerId, 'LOCATION_NOT_FOUND');
    return location;
  }

  private async assertParent(tree: LocationTree, parentId: string, type: string, previous?: string | null): Promise<void> {
    const parent = await tree.find(parentId);
    if (!parent) {
      throw unprocessable(
        'PARENT_NOT_IN_SITE',
        'The parent location must be a location of the same site',
      );
    }
    if (parentId !== previous && parent.status !== 'ACTIVE') {
      throw unprocessable('PARENT_INACTIVE', 'Vị trí cấp trên đã ngừng hoạt động.');
    }
    assertOrder(parent.type, type);
  }
}
