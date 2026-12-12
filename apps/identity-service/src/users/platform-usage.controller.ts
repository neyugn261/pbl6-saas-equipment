import { Controller, Get, Query } from '@nestjs/common';
import { AllowUserTypes, RequirePermissions } from '@pbl6/auth';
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
    const groups = await this.db.user.groupBy({ by: ['tenantId', 'status'], where: {
      tenantId: { in: query.tenantIds }, userType: 'TENANT_STAFF', OR: [
        { status: { in: ['ACTIVE', 'SUSPENDED'] } },
        { status: 'INVITED', accountTokens: { some: { purpose: 'ACCOUNT_ACTIVATION', usedAt: null, expiresAt: { gt: new Date(query.asOf) } } } },
      ],
    }, _count: { id: true } });
    return { asOf: query.asOf, readAt: new Date(), items: query.tenantIds.map(tenantId => {
      const count = (status: string) => groups.find(g => g.tenantId === tenantId && g.status === status)?._count.id ?? 0;
      const active = count('ACTIVE'), suspended = count('SUSPENDED'), validInvited = count('INVITED');
      return { tenantId, active, suspended, validInvited, total: active + suspended + validInvited };
    }) };
  }
}
