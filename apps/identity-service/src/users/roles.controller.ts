import { ActivityWindow, activityWindow, toSkipTake } from '@pbl6/service-kit';
import { Query } from '@nestjs/common';
import { Controller, Get } from '@nestjs/common';
import {
  CurrentUser,
  type Principal,
  requireTenantId,
  RequirePermissions,
} from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';

@Controller('roles')
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('tenant-events')
  @RequirePermissions('branch:manage')
  events(@CurrentUser() p: Principal, @Query() q: ActivityWindow) {
    return this.prisma.platformAudit.findMany({
      where: {
        tenantId: requireTenantId(p),
        actorId: q.actorId,
        occurredAt: activityWindow(q),
        action: {
          in: ['STAFF_CREATED','STAFF_INVITED', 'STAFF_INVITATION_CANCELLED', 'STAFF_ROLES', 'STAFF_STATUS', 'STAFF_RESEND'],
        },
      },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      ...toSkipTake(q),
    });
  }
  @Get()
  @RequirePermissions('role:read')
  async listRoles() {
    const items = await this.prisma.role.findMany({
      orderBy: { code: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        description: true,
        permissions: {
          select: { permission: { select: { code: true, name: true } } },
        },
        userType: true,
      },
    });
    return { items };
  }
}
