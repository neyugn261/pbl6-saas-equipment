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
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { AllowUserTypes, CurrentUser, RequirePermissions } from '@pbl6/auth';
import type { Principal } from '@pbl6/auth';
import { UsersService } from './users.service';
import { InviteTenantAdminDto, CheckAdminEmailDto } from './dto/invite-tenant-admin.dto';
import { UpdateStatusDto } from './dto/update-status.dto';
import { AssignRolesDto } from './dto/assign-roles.dto';
import type { InviteUserResult, UserProfile } from './users.types';
import { PasswordRecoveryService } from '../auth/password-recovery.service';
import { ListUsersDto } from './dto/list-users.dto';

/** Platform-only tenant provisioning and Tenant Admin recovery. */
@Controller('platform/tenants/:tenantId/admins')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('tenant:manage')
export class PlatformAdminsController {
  constructor(private readonly users: UsersService, private readonly recovery: PasswordRecoveryService) {}

  @Get()
  list(@CurrentUser() principal: Principal, @Param('tenantId', ParseUUIDPipe) tenantId: string, @Query() query: ListUsersDto) {
    return this.users.listPlatformTenantAdmins(principal, query, tenantId);
  }

  @Post(':id/password-recovery')
  @HttpCode(HttpStatus.ACCEPTED)
  async passwordRecovery(@CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string, @Req() request: Request) {
    const target = await this.users.tenantAdminRecoveryTarget(principal, tenantId, id);
    await this.recovery.forgot(target, request.ip ?? 'unknown', id);
    return { queued: true };
  }

  @Post(':id/password-reissue')
  @HttpCode(HttpStatus.ACCEPTED)
  async passwordReissue(@CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string, @Req() request: Request) {
    const target = await this.users.tenantAdminRecoveryTarget(principal, tenantId, id);
    await this.recovery.reissue(tenantId, id, target.email, request.ip ?? 'unknown', 'TENANT_ADMIN', principal.userId);
    return { queued: true };
  }

  @Post()
  invite(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Body() body: InviteTenantAdminDto,
  ): Promise<InviteUserResult> {
    return this.users.inviteTenantAdmin(principal, tenantId, body);
  }

  @Post(':id/resend')
  resend(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: InviteTenantAdminDto,
  ): Promise<InviteUserResult> {
    return this.users.inviteTenantAdmin(principal, tenantId, body, userId);
  }

  @Delete(':id/invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  cancelInvitation(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('id', ParseUUIDPipe) userId: string,
  ): Promise<void> {
    return this.users.cancelTenantAdminInvitation(principal, tenantId, userId);
  }

  @Post(':id/status')
  @HttpCode(HttpStatus.OK)
  updateStatus(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: UpdateStatusDto,
  ): Promise<UserProfile> {
    return this.users.updateTenantAdminStatus(
      principal,
      tenantId,
      userId,
      body,
    );
  }

  @Patch(':id/roles')
  updateRoles(
    @CurrentUser() principal: Principal,
    @Param('tenantId', ParseUUIDPipe) tenantId: string,
    @Param('id', ParseUUIDPipe) userId: string,
    @Body() body: AssignRolesDto,
  ): Promise<UserProfile> {
    return this.users.updateTenantAdminRoles(principal, tenantId, userId, body);
  }
}

@Controller('platform/provisioning')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('tenant:manage')
export class PlatformProvisioningController {
  constructor(private readonly users: UsersService) {}
  @Get('summary')
  summary(@CurrentUser() principal: Principal,@Query() query:ListUsersDto) {return this.users.tenantAdminSummary(principal,query);}
  @Post('email-check')
  email(@CurrentUser() principal: Principal,@Body() body:CheckAdminEmailDto) {return this.users.emailAvailable(principal,body.email);}

  @Get('admins')
  admins(@CurrentUser() principal: Principal, @Query() query: ListUsersDto) {
    return this.users.listPlatformTenantAdmins(principal, query);
  }

  @Get('awaiting-activation')
  tenants(@CurrentUser() principal: Principal, @Query() query: ListUsersDto) {
    return this.users.tenantsAwaitingActivation(principal, query);
  }

  @Get('invitations')
  invitations(@CurrentUser() principal: Principal, @Query() query: ListUsersDto) {
    return this.users.listPlatformTenantAdmins(principal, { ...query, status: 'INVITED' });
  }
}
