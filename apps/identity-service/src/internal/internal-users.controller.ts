import { Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, RequirePermissions } from '@pbl6/auth';
import type { Principal } from '@pbl6/auth';
import type { Page } from '@pbl6/service-kit';
import { InternalUsersService } from './internal-users.service';
import { ListInternalUsersDto } from './dto/list-internal-users.dto';
import type { InternalUserListItem, UserSnapshot } from '../users/users.types';
import { UsersService } from '../users/users.service';

/**
 * Internal API consumed by peer services (ADR 0004).
 * All routes require a valid bearer token; no public routes.
 * Scoped to the caller's tenantId; returns 404 if outside tenant.
 */
@Controller('internal/users')
export class InternalUsersController {
  constructor(private readonly service: InternalUsersService, private readonly users: UsersService) {}

  @Delete(':id/staff-invitation')
  @HttpCode(HttpStatus.NO_CONTENT)
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('user:manage')
  cancelStaffInvitation(@CurrentUser() principal: Principal, @Param('id', ParseUUIDPipe) userId: string) {
    return this.users.cancelStaffInvitation(principal, userId);
  }

  /** Get a single user snapshot. Validates tenantId against the caller's token. */
  @Get(':id')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  getUserSnapshot(
    @CurrentUser() principal: Principal,
    @Param('id', ParseUUIDPipe) userId: string,
  ): Promise<UserSnapshot> {
    return this.service.getUserSnapshot(principal, userId);
  }

  /** List user snapshots in the caller's tenant. */
  @Get()
  @AllowUserTypes('TENANT_STAFF')
  listUserSnapshots(
    @CurrentUser() principal: Principal,
    @Query() query: ListInternalUsersDto,
  ): Promise<Page<InternalUserListItem>> {
    return this.service.listUserSnapshots(principal, query);
  }
}
