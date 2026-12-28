import {ActivityQuery} from './activity-query';
import { GovernanceService } from './governance.service';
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
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  type Principal,
  RequirePermissions,
  requireTenantId,
} from '@pbl6/auth';
import type { Page } from '@pbl6/service-kit';
import { ListQueryDto } from '../common/validation';
import type {
  BranchResponse,
  BranchUserAssignmentResponse,
} from './branch.response';
import { BranchesService } from './branches.service';
import {
  AssignBranchUserDto,
  CreateBranchDto,
  UpdateBranchDto,
} from './dto/branch.dto';

/** Internal branches of the vendor; staff only. */
@Controller('branches')
@AllowUserTypes('TENANT_STAFF')
export class BranchesController {
  @Get(':branchId/sites')
  @RequirePermissions('customer:read')
  sites(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() p: Principal,
    @Query() q: ListQueryDto,
  ) {
    return this.branches.sites(requireTenantId(p), id, q);
  }
  constructor(
    private readonly branches: BranchesService,
    private readonly review: GovernanceService,
  ) {}
  @Get('review/primary/:id')
 @RequirePermissions('branch:manage')
 reviewPrimary(@CurrentUser() p:Principal,@Param('id',ParseUUIDPipe) id:string){return this.branches.ownBranch(p,id)}
 @Get('review/invitations')
  @RequirePermissions('branch:manage','user:read')
  invitations(@CurrentUser() p:Principal){return this.review.invitations(p);}

  @Get('me/primary')
  @RequirePermissions('branch:read')
  ownBranch(@CurrentUser() p:Principal){return this.branches.ownBranch(p);}

  @Get('review/staff')
  @RequirePermissions('branch:manage', 'user:read')
  staff(@CurrentUser() p: Principal) {
    return this.review.staff(p);
  }
  @Get('review/events/:id')
  @RequirePermissions('branch:manage')
  staffEvents(
 @Query() q:ActivityQuery,    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.review.events(p,q,id);
  }
  @Get('review/events')
  @RequirePermissions('branch:manage')
  events(@CurrentUser() p: Principal,@Query() q:ActivityQuery) {
    return this.review.events(p,q);
  }
  @Get('review/staff/:id')
  @RequirePermissions('branch:manage')
  duties(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.review.duties(p, id);
  }
  @Get(':id/impact')
  @RequirePermissions('branch:manage')
  impact(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.review.impact(p, id);
  }
  @Post(':id/transfer/:target')
  @RequirePermissions('branch:manage')
  transfer(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('target', ParseUUIDPipe) target: string,
  ) {
    return this.review.move(p, id, target);
  }

  @Get()
  @RequirePermissions('branch:read')
  list(
    @Query() query: ListQueryDto,
    @CurrentUser() user: Principal,
  ): Promise<Page<BranchResponse>> {
    return this.branches.list(requireTenantId(user), query);
  }

  @Post()
  @RequirePermissions('branch:manage')
  create(
    @Body() body: CreateBranchDto,
    @CurrentUser() user: Principal,
  ): Promise<BranchResponse> {
    return this.branches.create(requireTenantId(user), body,user.userId);
  }

  @Get(':branchId')
  @RequirePermissions('branch:read')
  get(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<BranchResponse> {
    return this.branches.get(requireTenantId(user), id);
  }

  @Patch(':branchId')
  @RequirePermissions('branch:manage')
  async update(
    @Param('branchId', ParseUUIDPipe) id: string,
    @Body() body: UpdateBranchDto,
    @CurrentUser() user: Principal,
  ): Promise<BranchResponse> {
    if (
      body.status === 'INACTIVE' &&
      (await this.branches.get(requireTenantId(user), id)).status === 'ACTIVE'
    )
      await this.review.assertClear(user, id);
    return this.branches.update(requireTenantId(user), id, body, user.userId);
  }

  @Delete(':branchId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('branch:manage')
  async remove(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    await this.review.assertClear(user, id);
    return this.branches.remove(requireTenantId(user), id,user.userId);
  }

  @Get(':branchId/users')
  @RequirePermissions('user:read')
  listUsers(
    @Param('branchId', ParseUUIDPipe) id: string,
    @CurrentUser() user: Principal,
  ): Promise<BranchUserAssignmentResponse[]> {
    return this.branches.listUsers(requireTenantId(user), id);
  }

  @Post(':branchId/users')
  @RequirePermissions('branch:manage')
  async assignUser(
    @Param('branchId', ParseUUIDPipe) id: string,
    @Body() body: AssignBranchUserDto,
    @CurrentUser() user: Principal,
  ): Promise<BranchUserAssignmentResponse> {
    await this.review.checkMove(user, body.userId, id, body.isPrimary ?? false);
    return this.branches.assignUser(user, id, body);
  }

  @Delete(':branchId/users/:userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('branch:manage')
  async unassignUser(
    @Param('branchId', ParseUUIDPipe) id: string,
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: Principal,
  ): Promise<void> {
    await this.review.checkMove(user, userId, id, false, true);
    return this.branches.unassignUser(
      requireTenantId(user),
      id,
      userId,
      user.userId,
    );
  }
}

@Controller('staff-invitations')
@AllowUserTypes('TENANT_STAFF')
export class StaffInvitationsController {
  constructor(private readonly branches: BranchesService) {}

  @Delete(':userId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('user:manage', 'branch:manage')
  cancel(
    @Param('userId', ParseUUIDPipe) userId: string,
    @CurrentUser() user: Principal,
  ) {
    return this.branches.cancelStaffInvitation(user, userId);
  }
}
