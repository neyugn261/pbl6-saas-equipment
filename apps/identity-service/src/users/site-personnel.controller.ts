import { Body, Controller, ForbiddenException, Post } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsEmail, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { AllowUserTypes, CurrentUser, RequirePermissions, SiteManagerAccess, dataScope, type Principal } from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';
import { UsersService } from './users.service';

class Invitation {
  @IsUUID() siteId!: string;
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @Matches(/\S/) @MaxLength(150) fullName!: string;
}
class Directory {
  @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true }) ids!: string[];
}

// Organization supplies only the IDs from the caller's current site assignments.
@Controller('internal/site-personnel')
@AllowUserTypes('CUSTOMER')
export class SitePersonnelController {
  constructor(private db: PrismaService, private users: UsersService) {}

  @Post('invite')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async invite(@CurrentUser() p: Principal, @Body() input: Invitation) {
    const { tenantId, customerId } = dataScope(p);
    if (!customerId || (!p.roles.includes('CUSTOMER_ADMIN') &&
      !(p.roles.includes('CUSTOMER_SITE_MANAGER') && p.customerSiteId === input.siteId))) throw new ForbiddenException();
    const email = input.email.trim().toLowerCase();
    // Resume a failed Organization link without issuing a second token.
    const pending = await this.db.user.findFirst({
      where: { tenantId, email, userType: 'CUSTOMER', status: { in: ['INVITED', 'ACTIVE'] },
        provisionCustomerId: customerId, provisionSiteId: input.siteId, customerLink: null,
        roles: { some: { assignedBy: p.userId, role: { code: 'CUSTOMER_USER' } } } },
      select: { id: true, fullName: true },
    });
    if (pending) return pending;
    const result = await this.users.inviteSiteEmployee(p, input.siteId, email, input.fullName.trim());
    return { id: result.user.id, fullName: result.user.fullName, activationToken: result.activationToken };
  }

  @Post('directory')
  @RequirePermissions('site_member:manage')
  @SiteManagerAccess('site_member:manage', true)
  async directory(@CurrentUser() p: Principal, @Body() input: Directory) {
    const { tenantId, customerId } = dataScope(p);
    if (!customerId) throw new ForbiddenException();
    const users = await this.db.user.findMany({
      where: { tenantId, id: { in: input.ids }, userType: 'CUSTOMER', OR: [
        { customerLink: { customerId, status: 'ACTIVE' } },
        { customerLink: null, provisionCustomerId: customerId },
      ] },
      select: { id: true, fullName: true, email: true, status: true, userType: true,
        roles: { select: { role: { select: { code: true } } } } },
    });
    return users.map(u => ({ ...u, roles: u.roles.map(r => r.role.code) }));
  }
}
