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
import { CreateSiteDto, UpdateSiteDto } from './dto/site.dto';
import { LocationsService } from './locations.service';
import type { LocationResponse, SiteResponse } from './site.response';
import { SitesService } from './sites.service';

/** Customer sites and locations. Reads follow the customer scope (ADR 0003); writes are staff only. */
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

  @Post('customers/:customerId/sites')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  create(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() body: CreateSiteDto,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    return this.sites.create(dataScope(user), customerId, body, user);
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
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  update(
    @Param('siteId', ParseUUIDPipe) id: string,
    @Body() body: UpdateSiteDto,
    @CurrentUser() user: Principal,
  ): Promise<SiteResponse> {
    return this.sites.update(dataScope(user), id, body, user);
  }

  @Delete('sites/:siteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  remove(
    @Param('siteId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    return this.sites.remove(dataScope(user), id);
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
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  createLocation(
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Body() body: CreateLocationDto,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse> {
    return this.locations.create(dataScope(user), siteId, body);
  }

  @Patch('locations/:locationId')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  updateLocation(
    @Param('locationId', ParseUUIDPipe) id: string,
    @Body() body: UpdateLocationDto,
    @CurrentUser() user: Principal,
  ): Promise<LocationResponse> {
    return this.locations.update(dataScope(user), id, body);
  }

  @Delete('locations/:locationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:manage')
  removeLocation(
    @Param('locationId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    return this.locations.remove(dataScope(user), id);
  }
}
