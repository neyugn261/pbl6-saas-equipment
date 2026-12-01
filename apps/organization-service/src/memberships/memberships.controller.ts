import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  type Principal,
  RequirePermissions,
} from '@pbl6/auth';
import {
  ChangeMembershipStatusDto,
  LinkMembershipDto,
} from './dto/membership.dto';
import type { MembershipResponse } from './membership.response';
import { MembershipsService } from './memberships.service';

/** Account management (`user:*`): Tenant Admin, or Customer Admin for its own customer. */
@Controller()
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  @Get('internal/my/customer-membership')
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('equipment:read')
  self(@CurrentUser() user: Principal) { return this.memberships.self(user); }

  @Get('customers/:customerId/memberships')
  @RequirePermissions('user:read')
  list(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @CurrentUser() user: Principal,
  ): Promise<MembershipResponse[]> {
    return this.memberships.list(user, customerId);
  }

  @Get('customers/:customerId/branch-directory')
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('customer:read')
  branchDirectory(@Param('customerId', ParseUUIDPipe) customerId: string, @CurrentUser() user: Principal) {
    return this.memberships.branchDirectory(user, customerId);
  }

  @Get('sites/:siteId/users')
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('user:read')
  siteUsers(@Param('siteId', ParseUUIDPipe) siteId: string, @CurrentUser() user: Principal) {
    return this.memberships.listSiteUsers(user, siteId);
  }

  @Get('customers/:customerId/representatives')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('customer:read')
  representatives(@Param('customerId', ParseUUIDPipe) customerId: string, @CurrentUser() user: Principal) {
    return this.memberships.representatives(user, customerId);
  }

  @Post('customers/:customerId/representatives')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('user:manage', 'role:assign')
  linkRepresentative(@Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() body: LinkMembershipDto, @CurrentUser() user: Principal) {
    return this.memberships.link(user, customerId, body.userId, true);
  }

  @Post('customers/:customerId/memberships')
  @RequirePermissions('user:manage')
  link(
    @Param('customerId', ParseUUIDPipe) customerId: string,
    @Body() body: LinkMembershipDto,
    @CurrentUser() user: Principal,
  ): Promise<MembershipResponse> {
    return this.memberships.link(user, customerId, body.userId, false, body.customerSiteId);
  }

  @Post('memberships/:membershipId/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('user:manage')
  changeStatus(
    @Param('membershipId', ParseUUIDPipe) id: string,
    @Body() body: ChangeMembershipStatusDto,
    @CurrentUser() user: Principal,
  ): Promise<MembershipResponse> {
    return this.memberships.changeStatus(user, id, body);
  }
}
