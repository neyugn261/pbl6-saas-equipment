import { currentAssignment } from '../memberships/site-assignment';
import { PrismaService } from '../prisma/prisma.service';
import { SiteManagerAccess } from '@pbl6/auth';
import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  dataScope,
  type Principal,
  RequirePermissions,
  requireTenantId,
} from '@pbl6/auth';
import { IsOptional, IsUUID } from 'class-validator';
import { BranchesRepository } from '../branches/branches.repository';
import { notFound } from '../common/errors';
import { CustomersService } from '../customers/customers.service';
import { SitesRepository } from '../sites/sites.repository';
import { SitesService } from '../sites/sites.service';

export class SiteRefQueryDto {
  @IsOptional()
  @IsUUID()
  locationId?: string;
}

export interface CustomerRef {
  id: string;
  code: string;
  name: string;
  status: string;
}

export interface BranchRef {
  id: string;
  code: string;
  name: string;
  status: string;
}

export interface SiteRef {
  customerId: string;
  siteId: string;
  siteStatus: string;
  branchUsers?: string[];
  locationId: string | null;
  defaultServicingBranchId: string | null;
}

/**
 * Lookups for Asset and Service Request (ADR 0004): called with the user's
 * forwarded token, so the caller's tenant and customer scope apply. The
 * gateway never routes /internal/*.
 */
@Controller('internal')
export class InternalController {
  constructor(
    private readonly db: PrismaService,
    private readonly customers: CustomersService,
    private readonly sites: SitesService,
    private readonly repository: SitesRepository,
    private readonly branches: BranchesRepository,
  ) {}

  @Get('branches/:id/equipment-sites')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('equipment:read')
  async equipmentSites(@CurrentUser() user: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const tenantId = requireTenantId(user);
    const branch = await this.branches.primaryBranch(tenantId, user.userId);
    if (!branch || branch.id !== id) throw notFound('BRANCH_NOT_FOUND', 'Branch not found');
    const sites = await this.db.customerSite.findMany({
      where: {
        tenantId, deletedAt: null, customer: { deletedAt: null },
        OR: [{ defaultServicingBranchId: id }, { defaultServicingBranchId: null }],
      },
      select: { id: true, defaultServicingBranchId: true },
    });
    return {
      assigned: sites.filter(site => site.defaultServicingBranchId === id).map(site => site.id),
      unassigned: sites.filter(site => !site.defaultServicingBranchId).map(site => site.id),
    };
  }

  @Get('staff-branch')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('branch:read')
  async staffBranch(@CurrentUser() user: Principal) {
    const tenantId = requireTenantId(user);
    const branch = await this.branches.primaryBranch(tenantId, user.userId);
    return {
      tenantId,
      userId: user.userId,
      branch: branch
        ? { id: branch.id, code: branch.code, name: branch.name }
        : null,
    };
  }

  @Get('staff/:userId/branch')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('technician:manage')
  async staffPrimaryBranch(
    @CurrentUser() caller: Principal,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    const tenantId = requireTenantId(caller);
    const branch = await this.branches.primaryBranch(tenantId, userId);
    return {
      tenantId,
      userId,
      branch: branch
        ? { id: branch.id, code: branch.code, name: branch.name }
        : null,
    };
  }

  /** For Work Order (technician profiles): a live branch of the caller's tenant. */
  @SiteManagerAccess('equipment:read_site', true)
  @Get('equipment-branches/:branchId')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  @RequirePermissions('equipment:read')
  async equipmentBranch(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() p: Principal,
  ) {
    const branch = await this.branches.find(requireTenantId(p), id);
    if (!branch) throw notFound('BRANCH_NOT_FOUND', 'Branch not found');
    return { id: branch.id, status: branch.status };
  }

  @Get('branches/:branchId')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('branch:read')
  async branch(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<BranchRef> {
    const branch = await this.branches.find(requireTenantId(user), id);
    if (!branch) throw notFound('BRANCH_NOT_FOUND', 'Branch not found');
    return {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      status: branch.status,
    };
  }

  @Get('customers/:customerId')
  @RequirePermissions('customer:read')
  async customer(
    @Param('customerId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<CustomerRef> {
    const customer = await this.customers.load(dataScope(user), id);
    return {
      id: customer.id,
      code: customer.code,
      name: customer.name,
      status: customer.status,
    };
  }

  /** 404 CUSTOMER_NOT_FOUND, SITE_NOT_FOUND (also a site of another customer) or LOCATION_NOT_FOUND. */
  @SiteManagerAccess('customer_site:read_self', true)
  @Get('customers/:customerId/sites/:siteId')
  @RequirePermissions('customer:read')
  async site(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Param('siteId', ParseUUIDPipe) siteId: string,
    @Query() query: SiteRefQueryDto,
    @CurrentUser() user: Principal,
  ): Promise<SiteRef> {
    const scope = dataScope(user);
    if (
      scope.customerSiteId &&
      (await currentAssignment(this.db, user)).customerSiteId !== siteId
    )
      throw notFound('SITE_NOT_FOUND', 'Site not found');
    await this.customers.load(scope, customerId);
    const site = await this.sites.load(scope, siteId);
    if (site.customerId !== customerId) {
      throw notFound('SITE_NOT_FOUND', 'Site not found');
    }
    if (query.locationId) {
      const location = await this.repository.findLocation(
        scope.tenantId,
        query.locationId,
      );
      if (
        !location ||
        location.customerSiteId !== site.id ||
        ((scope.customerSiteId || user.roles.includes('CUSTOMER_ADMIN')) &&
          (location.status !== 'ACTIVE' || location.type !== 'ROOM'))
      ) {
        throw notFound('LOCATION_NOT_FOUND', 'Location not found');
      }
    }
    const branch = site.defaultServicingBranchId
      ? await this.branches.find(scope.tenantId, site.defaultServicingBranchId)
      : null;
    return {
      customerId,
      siteId: site.id,
      siteStatus: site.status,
      ...((scope.customerSiteId ||
        (user.roles.includes('CUSTOMER_ADMIN') && query.locationId)) &&
      branch?.status === 'ACTIVE'
        ? {
            branchUsers: (
              await this.branches.listAssignments(scope.tenantId, branch.id)
            )
              .filter((a) => a.isPrimary)
              .map((a) => a.userId),
          }
        : {}),
      locationId: query.locationId ?? null,
      defaultServicingBranchId:
        site.status === 'ACTIVE' && branch?.status === 'ACTIVE'
          ? branch.id
          : null,
    };
  }
}
