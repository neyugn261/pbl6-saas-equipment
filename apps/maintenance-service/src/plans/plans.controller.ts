import {
  ActivityWindow,
  activityWindow,
  toSkipTake,
  auditFields,
} from '@pbl6/service-kit';
import { PrismaService as GovernanceDb } from '../prisma/prisma.service';
import {
  Param as Key,
  ParseUUIDPipe as Uuid,
  ForbiddenException as Denied,
} from '@nestjs/common';
import {
  requireTenantId as tenantOf,
  CurrentUser as Caller,
  type Principal as Actor,
} from '@pbl6/auth';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  BranchScoped,
  CurrentUser,
  SiteManagerAccess,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  CreatePlanDto,
  ListPlansDto,
  ListTasksDto,
  PatchPlanDto,
  ReplacementDto,
} from './dto';
import { PlansService } from './plans.service';

@BranchScoped()
@Controller('maintenance-plans')
export class PlansController {
  constructor(
    private readonly governanceDb: GovernanceDb,
    private readonly service: PlansService,
  ) {}
  @Get('tenant-review/events')
  @RequirePermissions('branch:manage')
  async feedevents(@Caller() p: Actor, @Query() q: ActivityWindow) {
    if (!p.roles.includes('TENANT_ADMIN')) throw new Denied();
    const tenantId = tenantOf(p),
      db = this.governanceDb,
      range = activityWindow(q),
      paging = toSkipTake(q);
    return (
      await db.modelPolicyAudit.findMany({
        where: { tenantId, actorId: q.actorId, createdAt: range },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        ...paging,
      })
    ).map((r) => ({
      id: r.id,
      actorId: r.actorId,
      occurredAt: r.createdAt,
      targetId: r.modelId,
      action: 'POLICY_' + r.action,
      after: auditFields(r.payload, [
        'code',
        'revision',
        'status',
        'isDefault',
      ]),
    }));
  }
  @Get('tenant-review/branch/:id')
  @RequirePermissions('branch:manage')
  async reviewbranch(@Caller() p: Actor, @Key('id', Uuid) id: string) {
    if (!p.roles.includes('TENANT_ADMIN')) throw new Denied();
    const tenantId = tenantOf(p),
      db = this.governanceDb;
    return {
      plans: await db.maintenancePlan.count({
        where: {
          tenantId,
          branchId: id,
          OR: [
            { status: { not: 'INACTIVE' } },
            {
              tasks: {
                some: { status: { in: ['PENDING', 'WORK_ORDER_CREATED'] } },
              },
            },
          ],
        },
      }),
    };
  }
@SiteManagerAccess('maintenance:read')
  @Get()
  @BranchScoped()
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  @RequirePermissions('maintenance:read')
  list(@CurrentUser() p: Principal, @Query() q: ListPlansDto) {
    return this.service.list(p, q);
  }
  @Post()
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('maintenance:manage')
  create(@CurrentUser() p: Principal, @Body() input: CreatePlanDto) {
    return this.service.create(p, input);
  }
  @SiteManagerAccess('maintenance:read')
  @Get(':id')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  @RequirePermissions('maintenance:read')
  detail(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(p, id);
  }
  @Get(':id/adjustment-context')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('maintenance:manage')
  adjustmentContext(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.adjustmentContext(p, id);
  }
  @Patch(':id')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('maintenance:manage')
  patch(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PatchPlanDto,
  ) {
    return this.service.patch(p, id, input);
  }
}
@Controller('maintenance-tasks')
export class TasksController {
  constructor(private readonly service: PlansService) {}
  @SiteManagerAccess('maintenance:read')
  @Get()
  @BranchScoped()
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  @RequirePermissions('maintenance:read')
  list(@CurrentUser() p: Principal, @Query() q: ListTasksDto) {
    return this.service.tasks(p, q);
  }
  @SiteManagerAccess('maintenance:read')
  @Get(':id')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  @RequirePermissions('maintenance:read')
  detail(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.task(p, id);
  }
  @Post(':id/replacement')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('maintenance:manage')
  replacement(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ReplacementDto,
  ) {
    return this.service.replacement(p, id, input.requestId);
  }
}
