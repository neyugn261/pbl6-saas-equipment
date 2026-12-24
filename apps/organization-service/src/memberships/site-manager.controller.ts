import {
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import { IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import {
  CurrentUser,
  RequirePermissions,
  SiteManagerAccess,
  type Principal,
} from '@pbl6/auth';
import { active, currentAssignment, identity, customerOwner } from './site-assignment';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
import { enqueueMembershipChanged } from './membership-events';

class Expected {
  @IsUUID() expectedUserId!: string;
  @IsInt() @Min(1) revision!: number;
}
class Assign {
  @IsUUID() userId!: string;
  @IsOptional() @IsUUID() expectedUserId?: string;
  @IsOptional() @IsInt() @Min(1) revision?: number;
}
export async function retireManager(
  tx: Prisma.TransactionClient,
  customerSiteId: string,
) {
  const old = await tx.customerUserMembership.findFirst({
    where: { customerSiteId, ...active },
  });
  if (old)
    await enqueueMembershipChanged(
      tx,
      await tx.customerUserMembership.update({
        where: { id: old.id },
        data: { status: 'INACTIVE', revision: { increment: 1 } },
      }),
    );
}
@Controller()
export class SiteManagerController {
  constructor(private db: PrismaService) {}
  @SiteManagerAccess('customer_site:read_self', true)
  @RequirePermissions('customer_site:read_self')
  @Get('internal/my/site-assignment')
  async self(@CurrentUser() p: Principal) {
    return currentAssignment(this.db, p);
  }
  @Get('sites/:id/manager')
  @RequirePermissions('site_manager:manage')
  async current(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const owner = customerOwner(p);
    const site = await this.db.customerSite.findFirst({
      where: {
        ...owner,
        id,
        deletedAt: null,
        customer: { deletedAt: null, status: 'ACTIVE' },
      },
    });
    if (!site) throw new NotFoundException();
    const manager = await this.db.customerUserMembership.findFirst({
      where: { ...owner, ...active, customerSiteId: id },
      select: { userId: true, revision: true },
    });
    return { status: site.status, manager };
  }
  @Put('sites/:id/manager')
  @RequirePermissions('site_manager:manage')
  async assign(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Assign,
  ) {
    const user = await identity<{ id: string; status: string }>(
      '/internal/site-managers/' + body.userId,
      p,
    );
    if (user.id !== body.userId || !['ACTIVE', 'INVITED'].includes(user.status))
      throw new ConflictException('Tài khoản chưa hoạt động.');
    return this.update(p, id, body, body.userId);
  }
  @Delete('sites/:id/manager')
  @RequirePermissions('site_manager:manage')
  revoke(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Expected,
  ) {
    return this.update(p, id, body);
  }
  private update(
    p: Principal,
    id: string,
    body: Assign | Expected,
    userId?: string,
  ) {
    const owner = customerOwner(p);
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM customer_sites WHERE id=${id}::uuid AND tenant_id=${owner.tenantId}::uuid AND customer_id=${owner.customerId}::uuid FOR UPDATE`;
      const site = await tx.customerSite.findFirst({
        where: {
          ...owner,
          id,
          deletedAt: null,
          customer: { deletedAt: null, status: 'ACTIVE' },
        },
      });
      if (!site) throw new NotFoundException();
      if (site.status !== 'ACTIVE') throw new ConflictException();
      const old = await tx.customerUserMembership.findFirst({
        where: { ...owner, ...active, customerSiteId: id },
      });
      if (userId && old?.userId === userId) return old;
      if (
        (old?.userId ?? null) !== (body.expectedUserId ?? null) ||
        (old?.revision ?? null) !== (body.revision ?? null)
      )
        throw new ConflictException('Phân công đã thay đổi.');
      await retireManager(tx, id);
      if (!userId) return { manager: null };
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}::uuid::text,0)) IS NULL AS locked`;
      const existing = await tx.customerUserMembership.findUnique({
        where: { userId },
      });
      if (
        existing &&
        (existing.tenantId !== owner.tenantId ||
          existing.customerId !== owner.customerId ||
          existing.status === 'ACTIVE' ||
          existing.membershipKind !== 'SITE_MANAGER')
      )
        throw new ConflictException('Tài khoản đã được phân công.');
      const row = await tx.customerUserMembership.upsert({
        where: { userId },
        create: { ...owner, ...active, customerSiteId: id, userId },
        update: {
          customerSiteId: id,
          status: 'ACTIVE',
          revision: { increment: 1 },
        },
      });
      await enqueueMembershipChanged(tx, row);
      return row;
    });
  }
}
