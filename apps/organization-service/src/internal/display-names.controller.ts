import { currentAssignment } from '../memberships/site-assignment';
import { PrismaService } from '../prisma/prisma.service';
import { SiteManagerAccess } from '@pbl6/auth';
import { Controller, Get, Query } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, dataScope, requireTenantId, RequirePermissions, type Principal } from '@pbl6/auth';
import { DisplayIdsQuery } from '@pbl6/service-kit';
import { BranchesRepository } from '../branches/branches.repository';
import { CustomersRepository } from '../customers/customers.repository';
import { SitesRepository } from '../sites/sites.repository';

@Controller('internal/display-names')
export class OrganizationDisplayNamesController {
  constructor(
    private readonly db: PrismaService,
    private readonly branchesRepo: BranchesRepository,
    private readonly customersRepo: CustomersRepository,
    private readonly sitesRepo: SitesRepository,
  ) {}
  @Get('branches')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('branch:read')
  branches(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    return this.branchesRepo.displayNames(requireTenantId(p), q.ids);
  }
  @SiteManagerAccess('customer_site:read_self', true)
  @Get('sites')
  @RequirePermissions('customer:read')
  async sites(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    if (p.customerSiteId) await currentAssignment(this.db, p);
    return this.sitesRepo.displayNames(dataScope(p), q.ids);
  }
  @Get('customers')
  @RequirePermissions('customer:read')
  customers(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    return this.customersRepo.displayNames(dataScope(p), q.ids);
  }
  @SiteManagerAccess('customer_site:read_self', true)
  @Get('locations')
  @RequirePermissions('customer:read')
  async locations(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    if (p.customerSiteId) await currentAssignment(this.db, p);
    return this.sitesRepo.displayLocationNames(dataScope(p), q.ids);
  }
}
