import {
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { IsEmail, IsIn, MaxLength } from 'class-validator';
import { CurrentUser, RequirePermissions, SiteManagerAccess, type Principal } from '@pbl6/auth';
import { active, currentAssignment, customerOwner, identity } from './site-assignment';
import { PrismaService } from '../prisma/prisma.service';

class Email {
  @IsEmail() @MaxLength(255) email!: string;
}
class Decision {
  @IsIn(['ACTIVE', 'REJECTED', 'REVOKED']) status!: 'ACTIVE' | 'REJECTED' | 'REVOKED';
}
type Person = { id: string; fullName: string };

@Controller('site-members')
export class SiteMembersController {
  constructor(private db: PrismaService) {}

  private async checkSite(p: Principal, id: string) {
    const owner = customerOwner(p);
    const site = await this.db.customerSite.findFirst({
      where: {
        id,
        ...owner,
        status: 'ACTIVE',
        deletedAt: null,
        customer: { status: 'ACTIVE', deletedAt: null },
      },
      select: { id: true, name: true },
    });
    if (!site) throw new NotFoundException();
    return site;
  }
  private async manager(p: Principal, site: string) {
    if (p.roles.includes('CUSTOMER_SITE_MANAGER')) {
      const row = await currentAssignment(this.db, p);
      if (row.customerSiteId !== site) throw new ForbiddenException();
    } else if (!p.roles.includes('CUSTOMER_ADMIN')) throw new ForbiddenException();
    await this.checkSite(p, site);
  }
  private async membership(p: Principal, userId: string) {
    const row = await this.db.customerUserMembership.findFirst({
      where: {
        ...customerOwner(p),
        userId,
        status: 'ACTIVE',
        membershipKind: 'MEMBER',
        customer: { status: 'ACTIVE', deletedAt: null },
      },
    });
    if (!row) throw new ForbiddenException();
    return row;
  }
  @Get(':site/admin-context')
  @RequirePermissions('site_manager:manage')
  async adminContext(@CurrentUser() p: Principal, @Param('site', ParseUUIDPipe) site: string) {
    const user = await identity<Person>('/internal/admin-session', p);
    return { fullName: user.fullName, customerSite: await this.checkSite(p, site) };
  }
  @Get('company')
  @SiteManagerAccess('customer_site:read_self', true)
  @RequirePermissions('site_member:self')
  async company(@CurrentUser() p: Principal) {
    const {tenantId,customerId}=customerOwner(p);
    if(p.roles.includes('CUSTOMER_SITE_MANAGER')) await currentAssignment(this.db,p);
    else await this.membership(p,p.userId);
    return this.db.customer.findFirstOrThrow({where:{tenantId,id:customerId,status:'ACTIVE',deletedAt:null},select:{name:true}});
  }

  @Get('self')
  @RequirePermissions('site_member:self')
  async self(@CurrentUser() p: Principal) {
    const user = await identity<Person>('/internal/member-session', p);
    if (user.id !== p.userId) throw new ForbiddenException();
    const membership = await this.membership(p, p.userId);
    const rows = await this.db.customerSiteMember.findMany({
      where: {
        membershipId: membership.id,
        customerId: membership.customerId,
        site: { tenantId: membership.tenantId, status: 'ACTIVE', deletedAt: null },
      },
      select: { customerSiteId: true, status: true, site: { select: { name: true } } },
    });
    const managers = await this.db.customerUserMembership.findMany({
      where: {
        ...customerOwner(p),
        ...active,
        customerSiteId: { in: rows.map((r) => r.customerSiteId) },
      },
      select: { customerSiteId: true },
    });
    const assigned = new Set(managers.map((m) => m.customerSiteId));
    return {
      userId: user.id,
      fullName: user.fullName,
      ...customerOwner(p),
      sites: rows.map((r) => ({ ...r, hasManager: assigned.has(r.customerSiteId) })),
    };
  }
  @Post(':site/join')
  @RequirePermissions('site_member:self')
  async join(@CurrentUser() p: Principal, @Param('site', ParseUUIDPipe) site: string) {
    const user = await identity<Person>('/internal/member-session', p);
    if (user.id !== p.userId) throw new ForbiddenException();
    await this.checkSite(p, site);
    return this.add(p, site, user, false);
  }
  @Post(':site/add')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async invite(
    @CurrentUser() p: Principal,
    @Param('site', ParseUUIDPipe) site: string,
    @Body() body: Email,
  ) {
    await this.manager(p, site);
    const user = await identity<Person>(
      '/internal/member-email/' + encodeURIComponent(body.email),
      p,
    );
    return this.add(p, site, user, true);
  }
  private async add(p: Principal, customerSiteId: string, user: Person, approved: boolean) {
    const { id: membershipId, customerId } = await this.membership(p, user.id);
    const data = approved ? { status: 'ACTIVE', reviewedBy: p.userId } : {};
    // A repeat join must never reopen a rejected or revoked membership.
    return this.db.customerSiteMember.upsert({
      where: { membershipId_customerSiteId: { membershipId, customerSiteId } },
      create: { membershipId, customerId, customerSiteId, fullName: user.fullName, ...data },
      update: data,
      select: { status: true },
    });
  }
  @Get(':site')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async list(@CurrentUser() p: Principal, @Param('site', ParseUUIDPipe) site: string) {
    await this.manager(p, site);
    return this.db.customerSiteMember.findMany({
      where: {
        customerSiteId: site,
        customerId: p.customerId!,
        membership: { ...customerOwner(p), status: 'ACTIVE', membershipKind: 'MEMBER' },
      },
      select: { id: true, fullName: true, status: true, updatedAt: true },
      orderBy: { updatedAt: 'desc' },
    });
  }
  @Post(':site/:id/decision')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async decide(
    @CurrentUser() p: Principal,
    @Param('site', ParseUUIDPipe) site: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: Decision,
  ) {
    await this.manager(p, site);
    const result = await this.db.customerSiteMember.updateMany({
      where: {
        id,
        customerSiteId: site,
        customerId: p.customerId!,
        membership: { ...customerOwner(p), status: 'ACTIVE', membershipKind: 'MEMBER' },
        status: body.status === 'REVOKED' ? 'ACTIVE' : 'PENDING',
      },
      data: { status: body.status, reviewedBy: p.userId },
    });
    if (!result.count) throw new ConflictException();
    return body;
  }
}
