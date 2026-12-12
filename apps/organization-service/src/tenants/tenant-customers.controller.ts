import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AllowUserTypes, RequirePermissions } from '@pbl6/auth';
import { ListQueryDto } from '../common/validation';
import { CustomersService } from '../customers/customers.service';
import { TenantsService } from './tenants.service';

@Controller('tenants/:tenantId/customers')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('customer:read')
export class TenantCustomersController {
  constructor(private readonly tenants: TenantsService, private readonly customers: CustomersService) {}

  @Get()
  async list(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Query() query: ListQueryDto) {
    await this.tenants.get(tenantId);
    return this.customers.list({ tenantId, customerId: null }, query);
  }

  @Get(':customerId')
  async get(@Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('customerId', ParseUUIDPipe) customerId: string) {
    await this.tenants.get(tenantId);
    return this.customers.get({ tenantId, customerId: null }, customerId);
  }
}
