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
import { IsEmail, IsIn, IsString, Matches, MaxLength } from 'class-validator';
import { CurrentUser, RequirePermissions, SiteManagerAccess, type Principal } from '@pbl6/auth';
import { active, currentAssignment, customerOwner, identity } from './site-assignment';
import { MembershipsRepository } from './memberships.repository';
import { PrismaService } from '../prisma/prisma.service';

class Email {
  @IsEmail() @MaxLength(255) email!: string;
}
class Invitation extends Email {
  @IsString() @Matches(/\S/) @MaxLength(150) fullName!: string;
}
class Decision {
  @IsIn(['REVOKED']) status!: 'REVOKED';
}
type Person = { id: string; fullName: string };

@Controller('site-members')
export class SiteMembersController {
  constructor(private db: PrismaService, private memberships: MembershipsRepository) {}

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
      if (!p.customerSiteId || p.customerSiteId !== site) throw new ForbiddenException();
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
        status: { in: ['ACTIVE', 'REVOKED'] },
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
  @Get('directory')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async directory(@CurrentUser() p: Principal) {
    const owner = customerOwner(p);
    const manager = p.roles.includes('CUSTOMER_SITE_MANAGER');
    if (!manager && !p.roles.includes('CUSTOMER_ADMIN')) throw new ForbiddenException();
    const assignment = manager ? await currentAssignment(this.db, p) : null;
    const siteId = assignment?.customerSiteId;
    if (manager && !siteId) throw new ForbiddenException();
    const sites = await this.db.customerSite.findMany({
      where: { ...owner, deletedAt: null, customer: { status: 'ACTIVE', deletedAt: null }, ...(siteId ? { id: siteId, status: 'ACTIVE' } : {}) },
      select: { id: true, name: true, status: true }, orderBy: { name: 'asc' },
    });
    const allowed = sites.map(site => site.id);
    const membershipSites = { status: 'ACTIVE', customerSiteId: { in: allowed } };
    const rows = await this.db.customerUserMembership.findMany({
      where: { ...owner, status: 'ACTIVE', customer: { status: 'ACTIVE', deletedAt: null },
        ...(siteId ? { OR: [{ membershipKind: 'SITE_MANAGER', customerSiteId: siteId },
          { membershipKind: 'MEMBER', sites: { some: membershipSites } }] } : {}) },
      select: { userId: true, membershipKind: true, customerSiteId: true,
        sites: { where: membershipSites, select: { id: true, customerSiteId: true } } },
    });
    const users = new Map<string, Person>();
    for (let offset = 0; offset < rows.length; offset += 200) {
      const ids = rows.slice(offset, offset + 200).map(r => r.userId);
      const batch = await identity<Person[]>('/internal/site-personnel/directory', p, { ids });
      for (const user of batch) users.set(user.id, user);
    }
    const items = rows.flatMap(row => {
      const user = users.get(row.userId);
      if (!user) return [];
      const links = row.membershipKind === 'SITE_MANAGER'
        ? sites.filter(s => s.id === row.customerSiteId).map(s => ({ customerSiteId: s.id, id: null }))
        : row.sites;
      return [{ ...user, sites: links }];
    });
    return { sites, items };
  }

  @Post(':site/invite')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async inviteEmployee(@CurrentUser() p: Principal, @Param('site', ParseUUIDPipe) site: string, @Body() body: Invitation) {
    await this.manager(p, site);
    const { tenantId, customerId } = customerOwner(p);
    const user = await identity<Person & { activationToken?: string }>('/internal/site-personnel/invite', p,
      { siteId: site, email: body.email, fullName: body.fullName });
    await this.manager(p, site);
    const result = await this.memberships.link(tenantId, customerId, user.id, false, site, user.fullName);
    if (!('membership' in result)) throw new ConflictException();
    return { activationToken: user.activationToken };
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
    const { id: membershipId, customerId } = await this.membership(p, user.id);
    const customerSiteId = site;
    const data = { status: 'ACTIVE' as const, reviewedBy: p.userId, fullName: user.fullName };
    return this.db.customerSiteMember.upsert({
      where: { membershipId_customerSiteId: { membershipId, customerSiteId } },
      create: { membershipId, customerId, customerSiteId, ...data },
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
        status: { in: ['ACTIVE', 'REVOKED'] },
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
        status: 'ACTIVE',
      },
      data: { status: 'REVOKED', reviewedBy: p.userId },
    });
    if (!result.count) throw new ConflictException();
    return body;
  }
}
