import { Controller, ForbiddenException, Get, Query } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsISO8601, IsUUID } from 'class-validator';
import { Transform } from 'class-transformer';
import { PrismaService } from '../prisma/prisma.service';
class UsageQuery {
  @Transform(({ value }) => typeof value === 'string' ? value.split(',') : value)
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ArrayUnique() @IsUUID('all', { each: true }) tenantIds: string[];
  @IsISO8601({ strict: true }) asOf: string;
}
@Controller('platform/usage-counts')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('tenant:read')
export class PlatformUsageController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  async counts(@Query() query: UsageQuery) {
    // Physical instances only. Catalogue/staging and retired machines do not occupy quota.
    return usageCounts(this.db, query.tenantIds, query.asOf);
  }
}


async function usageCounts(db: PrismaService, tenantIds: string[], asOf: string) {
    const groups = await db.equipment.groupBy({ by: ['tenantId'], where: {
      tenantId: { in: tenantIds }, status: { not: 'RETIRED' },
      OR: [{ registration: null }, { registration: { status: { in: ['COMPLETED', 'PENDING_MAINTENANCE'] } } }],
    }, _count: { id: true } });
    return { asOf: asOf, readAt: new Date(), items: tenantIds.map(tenantId => ({ tenantId,
      total: groups.find(g => g.tenantId === tenantId)?._count.id ?? 0 })) };
}

@Controller('subscription/usage-counts')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('user:manage')
export class TenantUsageController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  counts(@CurrentUser() actor: Principal) {
    if (!actor.tenantId || !actor.roles.includes('TENANT_ADMIN')) throw new ForbiddenException();
    return usageCounts(this.db, [actor.tenantId], new Date().toISOString());
  }
}
