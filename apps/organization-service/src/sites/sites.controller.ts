import { ForbiddenException, BadRequestException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { currentAssignment } from '../memberships/site-assignment';
import { PrismaService } from '../prisma/prisma.service';
import { SiteManagerAccess } from '@pbl6/auth';
import { NotFoundException as OutsideSite } from '@nestjs/common';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  dataScope,
  type Principal,
  RequirePermissions,
} from '@pbl6/auth';
import { CreateLocationDto, UpdateLocationDto } from './dto/location.dto';
import { CustomerSiteInput, ImportSiteDto, UpdateSiteDto } from './dto/site.dto';
import { LocationsService } from './locations.service';
import type { LocationResponse, SiteResponse } from './site.response';
import { SitesService } from './sites.service';

/** Customer sites and locations. Reads follow the customer scope (ADR 0003); customers maintain their sites, tenant admins maintain routing. */
@Controller()
export class SitesController {
  constructor(
    private readonly db: PrismaService,
    private readonly sites: SitesService,
    private readonly locations: LocationsService,
  ) {}

  @Get('customers/:customerId/sites')
  @RequirePermissions('customer:read')
  list(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse[]> {
    return this.sites.list(dataScope(user), customerId);
  }

  @Post('customers/:customerId/import-sites')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  importSite(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() body: ImportSiteDto,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    return this.sites.importSite(dataScope(user), customerId, body);
  }

  @Post('sites/:siteId/import-locations')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  importLocation(
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Body() body: CreateLocationDto,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse> {
    return this.locations.create(dataScope(user), siteId, body);
  }

  @Post('customers/:customerId/sites')
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('customer_site:manage')
  create(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() body: CustomerSiteInput,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    const scope = dataScope(user);
    if (scope.customerId !== customerId) throw new OutsideSite();
    const code = 'CS-' + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase();
    return this.sites.create(scope, customerId, { code, name: body.name, address: body.address });
  }

  @SiteManagerAccess('customer_site:read_self', true)
  @Get('sites/:siteId')
  @RequirePermissions('customer:read')
  async get(
    @Param('siteId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    if (user.roles.includes('CUSTOMER_SITE_MANAGER')) {
      const assignment = await currentAssignment(this.db, user);
      if (assignment.customerSiteId !== id) throw new OutsideSite();
    }
    return this.sites.get(dataScope(user), id);
  }

  @Patch('sites/:siteId')
  @RequirePermissions('customer:read')
  update(
    @Param('siteId', ParseUUIDPipe) id: string,
    @Body() body: UpdateSiteDto,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    if (user.userType === 'TENANT_STAFF' && user.roles.includes('TENANT_ADMIN')) {
      if (body.defaultServicingBranchId === undefined ||
          Object.entries(body).some(([key, value]) => value !== undefined && key !== 'defaultServicingBranchId'))
        throw new BadRequestException('Chỉ được phân bổ chi nhánh phục vụ.');
      return this.sites.update(dataScope(user), id, { defaultServicingBranchId: body.defaultServicingBranchId }, user);
    }
    if (user.userType !== 'CUSTOMER' || !user.permissions.has('customer_site:manage'))
      throw new ForbiddenException();
    if (body.defaultServicingBranchId !== undefined) throw new ForbiddenException();
    return this.sites.update(dataScope(user), id, body, user);
  }

  private async locationScope(user: Principal) {
    const scope = dataScope(user);
    if (user.roles.includes('CUSTOMER_SITE_MANAGER')) {
      const assignment = await currentAssignment(this.db, user);
      if (!assignment.customerSiteId) throw new ForbiddenException();
      return { ...scope, customerSiteId: assignment.customerSiteId };
    }
    if (!scope.customerId) throw new ForbiddenException();
    return scope;
  }

  @SiteManagerAccess('customer_site:read_self', true)
  @Get('sites/:siteId/locations')
  @RequirePermissions('customer:read')
  async listLocations(
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse[]> {
    if (user.customerSiteId && (await currentAssignment(this.db, user)).customerSiteId !== siteId)
      throw new OutsideSite();
    const rows = await this.locations.list(dataScope(user), siteId);
    return user.customerSiteId ? rows.map(row => ({ ...row, description: null })) : rows;
  }

  @Post('sites/:siteId/locations')
  @AllowUserTypes('CUSTOMER')
  @SiteManagerAccess('customer_location:manage', true)
  @RequirePermissions('customer_location:manage')
  async createLocation(
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Body() body: CreateLocationDto,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse> {
    return this.locations.create(await this.locationScope(user), siteId, body);
  }

  @Patch('locations/:locationId')
  @AllowUserTypes('CUSTOMER')
  @SiteManagerAccess('customer_location:manage', true)
  @RequirePermissions('customer_location:manage')
  async updateLocation(
    @Param('locationId', ParseUUIDPipe) id: string,
    @Body() body: UpdateLocationDto,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse> {
    return this.locations.update(await this.locationScope(user), id, body);
  }

  @Delete('locations/:locationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowUserTypes('CUSTOMER')
  @SiteManagerAccess('customer_location:manage', true)
  @RequirePermissions('customer_location:manage')
  async removeLocation(
    @Param('locationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    return this.locations.remove(await this.locationScope(user), id);
  }
}
