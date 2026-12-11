import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, RequirePermissions } from '@pbl6/auth';
import type { Principal } from '@pbl6/auth';
import { ListPlatformUsersDto } from './dto/list-platform-users.dto';
import { UsersService } from './users.service';

@Controller('platform/tenants/:tenantId/users')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('tenant:read')
export class PlatformUsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Query() query: ListPlatformUsersDto,
  ) {
    return this.users.listPlatformTenantUsers(principal, tenantId, query);
  }
}
