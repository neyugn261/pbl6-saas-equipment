import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import type { AccountToken, User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import type { ListUsersDto } from './dto/list-users.dto';
import type { ListPlatformUsersDto } from './dto/list-platform-users.dto';
import type { Page } from '@pbl6/service-kit';
import { toSkipTake, toPage } from '@pbl6/service-kit';
import type {
  InternalUserListItem,
  UserSummary,
  UserProfile,
} from './users.types';
import {
  enqueueRecipientSnapshot,
  lockRecipient,
} from '../events/recipient-snapshots';

const userWithRoles = {
  include: {
    roles: { include: { role: { select: { code: true } } } },
    customerLink: { select: { customerId: true, status: true, membershipKind: true, customerSiteId: true, revision: true } },
  },
} satisfies Prisma.UserDefaultArgs;

const invitationDetails = {
  where: { purpose: 'ACCOUNT_ACTIVATION' },
  orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }],
  take: 1,
  select: {
    createdAt: true,
    expiresAt: true,
    usedAt: true,
    activationDelivery: { select: { status: true, sentAt: true, lastError: true } },
  },
};

export type UserWithRoles = Prisma.UserGetPayload<typeof userWithRoles>;

function toRoleCodes(user: UserWithRoles): string[] {
  return user.roles.map((r) => r.role.code);
}

function toCustomerId(user: UserWithRoles): string | null {
  return user.userType === 'CUSTOMER' && user.customerLink?.status === 'ACTIVE'
    ? user.customerLink.customerId
    : null;
}

@Injectable()
export class UsersRepository {
  async emailAvailable(email: string) {
    return { available: (await this.prisma.user.count({ where: { email: { equals: email.trim(), mode: 'insensitive' } } })) === 0 };
  }
  constructor(private readonly prisma: PrismaService) {}

  async listPlatformUsers(tenantId: string, query: ListPlatformUsersDto) {
    const page = { page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const now = new Date();
    const where: Prisma.UserWhereInput = {
      tenantId,
      userType: query.customerId ? 'CUSTOMER' : query.userType ?? { in: ['TENANT_STAFF', 'CUSTOMER'] },
      status: query.status,
      // Apply before pagination/count; activated members keep their token history.
      AND: [{ OR: [
        { status: { not: 'INVITED' } },
        { accountTokens: { some: {
          purpose: 'ACCOUNT_ACTIVATION', usedAt: null, expiresAt: { gt: now },
        } } },
      ] }],
      ...(query.role ? { roles: { some: { role: { code: query.role } } } } : {}),
      ...(query.q ? { OR: [
        { fullName: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
      ] } : {}),
    };
    if (query.customerId) {
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), { OR: [
        { customerLink: { is: { tenantId, customerId: query.customerId } } },
        // A current link always overrides invitation history, even when inactive.
        { customerLink: { is: null }, roles: { some: {
          role: { code: 'CUSTOMER_USER' },
          assigner: { is: { tenantId, userType: 'CUSTOMER', customerLink: { is: {
            tenantId, customerId: query.customerId, status: 'ACTIVE',
          } } } },
        } } },
      ] }];
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where, ...toSkipTake(page), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          ...userWithRoles.include,
          roles: { include: { role: { select: { code: true } }, assigner: { select: {
            tenantId: true, userType: true, customerLink: true,
          } } } },
          accountTokens: invitationDetails,
        },
      }),
      this.prisma.user.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return toPage(rows.map(row => {
      const inviter = row.userType === 'CUSTOMER'
        ? row.roles.find(role => role.role.code === 'CUSTOMER_USER')?.assigner : null;
      const inferredCustomer = inviter?.tenantId === tenantId && inviter.userType === 'CUSTOMER' &&
        inviter.customerLink?.status === 'ACTIVE' ? inviter.customerLink.customerId : null;
      return {
        ...this.toProfile(row),
        customerId: row.customerLink?.customerId ?? inferredCustomer,
        membershipStatus: row.customerLink?.status ?? null,
        invitation: row.accountTokens[0] ?? null,
        activatedAt: row.status !== 'INVITED' ? row.accountTokens[0]?.usedAt ?? null : null,
      };
    }), total, page);
  }

  async listTenantAdmins(query: ListUsersDto, tenantId?: string) {
    return this.listInvitedAccounts(query, {
      tenantId: tenantId ?? query.tenantId ?? { not: null },
      userType: 'TENANT_STAFF',
      status: query.status,
      roles: { some: { role: { code: 'TENANT_ADMIN' } } },
      ...(query.q?{OR:[{fullName:{contains:query.q,mode:'insensitive'}},{email:{contains:query.q,mode:'insensitive'}}]}:{}),
    });
  }
  async tenantAdminSummary(query: ListUsersDto) {
    const groups=await this.prisma.user.groupBy({by:['status'],where:{tenantId:query.tenantId??{not:null},userType:'TENANT_STAFF',roles:{some:{role:{code:'TENANT_ADMIN'}}},
      ...(query.q?{OR:[{fullName:{contains:query.q,mode:'insensitive'}},{email:{contains:query.q,mode:'insensitive'}}]}:{})},_count:{id:true}});
    const counts=Object.fromEntries(['ACTIVE','INVITED','SUSPENDED','DISABLED'].map(status=>[status,groups.find(g=>g.status===status)?._count.id??0]));
    return {total:Object.values(counts).reduce((sum,n)=>sum+n,0),...counts};
  }

  async listStaffInvitations(tenantId: string, query: ListUsersDto) {
    return this.listInvitedAccounts(query, {
      tenantId,
      userType: 'TENANT_STAFF',
      status: query.status,
      roles: { none: { role: { code: 'TENANT_ADMIN' } }, ...(query.role?{some:{role:{code:query.role}}}:{}) },
      ...(query.q?.trim()?{OR:[{fullName:{contains:query.q.trim(),mode:'insensitive'}},{email:{contains:query.q.trim(),mode:'insensitive'}}]}:{}),
      AND:[{OR:[{status:'INVITED'},{accountTokens:{some:{purpose:'ACCOUNT_ACTIVATION'}}}]}],
    });
  }

  private async listInvitedAccounts(query: ListUsersDto, scope: Prisma.UserWhereInput) {
    const valid = {
      purpose: 'ACCOUNT_ACTIVATION',
      usedAt: null,
      expiresAt: { gt: new Date() },
      ...(query.invitation === 'FAILED' ? { activationDelivery: { lastError: { not: null } } } : {}),
    };
    const where: Prisma.UserWhereInput = query.invitation
      ? { AND: [scope, { status: 'INVITED' }, {
          accountTokens: query.invitation === 'EXPIRED' ? { none: valid,some:{purpose:'ACCOUNT_ACTIVATION'} } : { some: valid },
        }] }
      : scope;
    const page = { page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where, ...toSkipTake(page), orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: { ...userWithRoles.include, accountTokens: invitationDetails },
      }),
      this.prisma.user.count({ where }),
    ], { isolationLevel: 'RepeatableRead' });
    return toPage(rows.map(row => ({
      ...this.toProfile(row),
      invitation: row.accountTokens[0] ?? null,
      activatedAt: row.status !== 'INVITED' ? row.accountTokens[0]?.usedAt ?? null : null,
    })), total, page);
  }

  async tenantsAwaitingActivation(query: ListUsersDto) {
    const page = { page: query.page ?? 1, pageSize: query.pageSize ?? 20 };
    const { skip, take } = toSkipTake(page);
    const where = Prisma.sql`FROM tenant_directory d WHERE d.status = 'ACTIVE' AND NOT EXISTS (
      SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON r.id = ur.role_id
      WHERE u.tenant_id = d.tenant_id AND u.status = 'ACTIVE' AND r.code = 'TENANT_ADMIN'
    )`;
    const [rows, counts] = await this.prisma.$transaction([
      this.prisma.$queryRaw<{tenantId: string; code: string}[]>`SELECT d.tenant_id AS "tenantId", d.code ${where}
        ORDER BY d.code OFFSET ${skip} LIMIT ${take}`,
      this.prisma.$queryRaw<{ total: number }[]>`SELECT count(*)::int AS total ${where}`,
    ], { isolationLevel: 'RepeatableRead' });
    return toPage(rows, counts[0].total, page);
  }

  async displayNames(tenantId: string, ids: string[]) {
    const rows = await this.prisma.user.findMany({
      where: { tenantId, id: { in: [...new Set(ids)] } },
      select: { id: true, tenantId: true, fullName: true },
    });
    return rows.map(row => ({ id: row.id, tenantId: row.tenantId, name: row.fullName }));
  }

  async findUsers(
    tenantId: string,
    query: ListUsersDto,
    customerId: string | null,
    invitedByUserId: string | null,
  ): Promise<Page<UserSummary>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 20;
    const { skip, take } = toSkipTake({ page, pageSize });

    if (
      customerId !== null &&
      query.userType &&
      query.userType !== 'CUSTOMER'
    ) {
      return toPage([], 0, { page, pageSize });
    }

    const where: Prisma.UserWhereInput = { tenantId };
    if (customerId !== null) {
      where.userType = 'CUSTOMER';
      where.AND = [
        {
          roles: {
            some: { role: { code: 'CUSTOMER_USER' } },
            every: { role: { code: 'CUSTOMER_USER' } },
          },
        },
        {
          OR: [
            { customerLink: { is: { customerId, status: 'ACTIVE' } } },
            ...(invitedByUserId
              ? [
                  {
                    customerLink: { is: null },
                    roles: {
                      some: {
                        assignedBy: invitedByUserId,
                        role: { code: 'CUSTOMER_USER' },
                      },
                      every: { role: { code: 'CUSTOMER_USER' } },
                    },
                  },
                ]
              : []),
          ],
        },
      ];
    }
    if (query.status) where.status = query.status;
    if (query.userType) where.userType = query.userType;
    if (query.q) {
      const search = {
        OR: [
          { fullName: { contains: query.q, mode: 'insensitive' as const } },
          { email: { contains: query.q, mode: 'insensitive' as const } },
        ],
      };
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), search];
    }
    if (query.role) {
      where.roles = {
        some: { role: { code: query.role } },
      };
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        ...userWithRoles,
      }),
      this.prisma.user.count({ where }),
    ]);

    const items: UserSummary[] = users.map((u) => ({
      id: u.id,
      userType: u.userType as UserSummary['userType'],
      email: u.email,
      fullName: u.fullName,
      phone: u.phone,
      status: u.status as UserSummary['status'],
      roles: toRoleCodes(u),
      createdAt: u.createdAt,
    }));

    return toPage(items, total, { page, pageSize });
  }

  async findInternalUsers(
    tenantId: string,
    query: {
      page?: number;
      pageSize?: number;
      status?: string;
      role?: string;
      userType?: string;
    },
  ): Promise<Page<InternalUserListItem>> {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 50;
    const { skip, take } = toSkipTake({ page, pageSize });

    const where: Prisma.UserWhereInput = { tenantId };
    if (query.status) where.status = query.status;
    if (query.userType) where.userType = query.userType;
    if (query.role) {
      where.roles = {
        some: { role: { code: query.role } },
      };
    }

    const [users, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        ...userWithRoles,
      }),
      this.prisma.user.count({ where }),
    ]);

    const items: InternalUserListItem[] = users.map((u) => ({
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      roles: toRoleCodes(u),
    }));
    return toPage(items, total, { page, pageSize });
  }

  async findUserById(id: string): Promise<UserWithRoles | null> {
    return this.prisma.user.findUnique({ where: { id }, ...userWithRoles });
  }

  private async createInvitedUser(
    tx: Prisma.TransactionClient,
    data: Pick<Prisma.UserUncheckedCreateInput, 'provisionCustomerId' | 'provisionSiteId' | 'tenantId' | 'userType' | 'email' | 'fullName' | 'phone'>,
  ): Promise<User> {
    try {
      return await tx.user.create({ data: { ...data, status: 'INVITED', passwordHash: null } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException({
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email này đã được dùng cho một tài khoản Servio.',
        });
      }
      throw error;
    }
  }

  async createInvitation(data: {
    provisionCustomerId?: string;
    provisionSiteId?: string;
    tenantId: string | null;
    userType: string;
    email: string;
    fullName: string;
    phone?: string | null;
    roleCodes: string[];
    assignedBy: string;
    tokenHash: string;
    expiresAt: Date;
    activationCiphertext?: string; deferActivation?:boolean;
  }): Promise<User> {
    return this.prisma.$transaction(async (tx) => {
      const roles = await tx.role.findMany({
        where: { code: { in: data.roleCodes } },
        select: { id: true },
      });
      if (roles.length !== new Set(data.roleCodes).size) {
        throw new Error('Role catalog is missing an assignable role');
      }

      const user = await this.createInvitedUser(tx, {
        provisionCustomerId: data.provisionCustomerId,
        provisionSiteId: data.provisionSiteId,
        tenantId: data.tenantId,
        userType: data.userType,
        email: data.email,
        fullName: data.fullName,
        phone: data.phone ?? null,
      });
      for (const role of roles) {
        await tx.userRole.create({
          data: {
            userId: user.id,
            roleId: role.id,
            assignedBy: data.assignedBy,
          },
        });
      }
      if(!data.deferActivation){const token = await tx.accountToken.create({
        data: {
          userId: user.id,
          purpose: 'ACCOUNT_ACTIVATION',
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
        },
      });
      if (data.activationCiphertext) {
        await tx.activationDelivery.create({
          data: {
            tokenId: token.id,
            email: data.email,
            ciphertext: data.activationCiphertext,
          },
        });
      }
      }if(user.userType==='TENANT_STAFF')await tx.platformAudit.create({data:{tenantId:data.tenantId,actorId:data.assignedBy,targetId:user.id,targetType:'STAFF',action:data.deferActivation?'STAFF_CREATED':'STAFF_INVITED',after:{roles:data.roleCodes,status:'INVITED'}}});
      if (user.userType !== 'PLATFORM_STAFF') {
        await enqueueRecipientSnapshot(tx, user.id);
      }
      return user;
    });
  }

  /** Serializes managed invitations per tenant and rotates a token on explicit resend. */
  async createOrRenewManagedInvitation(data: {
    tenantId: string;
    email: string;
    fullName: string;
    phone: string | null;
    assignedBy: string;
    tokenHash: string;
    expiresAt: Date;
    activationCiphertext?: string;
    customer?: boolean;
    resendUserId?: string;
  }): Promise<{ id: string; issued: boolean } | null> {
    const roleCode = data.customer ? 'CUSTOMER_ADMIN' : 'TENANT_ADMIN';
    const userType = data.customer ? 'CUSTOMER' : 'TENANT_STAFF';
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT tenant_id FROM tenant_directory
        WHERE tenant_id = ${data.tenantId}::uuid FOR UPDATE`;
      const matches = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE tenant_id = ${data.tenantId}::uuid
        AND lower(email) = lower(${data.email}) FOR UPDATE`;
      const existing = matches.length
        ? await tx.user.findUnique({
            where: { id: matches[0].id },
            ...userWithRoles,
          })
        : null;
      if (existing) {
        if (
          existing.userType !== userType ||
          !existing.roles.some(role => role.role.code === roleCode) ||
          (!data.customer && existing.roles.length !== 1)
        )
          return null;
        if (data.customer && !data.resendUserId) return { id: existing.id, issued: false };
        if (existing.status !== 'INVITED' ||
          (data.resendUserId && existing.id !== data.resendUserId)) return null;
        await tx.accountToken.updateMany({
          where: {
            userId: existing.id,
            purpose: 'ACCOUNT_ACTIVATION',
            usedAt: null,
          },
          data: { usedAt: new Date() },
        });
        await tx.$executeRaw`
          UPDATE activation_deliveries SET status = 'EXPIRED', ciphertext = NULL
          WHERE status = 'PENDING' AND token_id IN (
            SELECT id FROM account_tokens
            WHERE user_id = ${existing.id}::uuid AND purpose = 'ACCOUNT_ACTIVATION'
              AND used_at IS NOT NULL
          )`;
        const token = await tx.accountToken.create({
          data: {
            userId: existing.id,
            purpose: 'ACCOUNT_ACTIVATION',
            tokenHash: data.tokenHash,
            expiresAt: data.expiresAt,
          },
        });
        if (data.activationCiphertext) {
          await tx.activationDelivery.create({
            data: {
              tokenId: token.id,
              email: data.email,
              ciphertext: data.activationCiphertext,
            },
          });
        }
        if (!data.customer) await tx.platformAudit.create({ data: { actorId: data.assignedBy, tenantId: data.tenantId,
          action: 'ADMIN_INVITATION_QUEUED', targetType: 'TENANT_ADMIN', targetId: existing.id,
          after: { status: 'INVITED', request: 'resend' } } });
        return { id: existing.id, issued: true };
      }
      if (data.resendUserId) return null;
      const role = await tx.role.findUniqueOrThrow({
        where: { code: roleCode },
      });
      const user = await this.createInvitedUser(tx, {
        tenantId: data.tenantId,
        userType,
        email: data.email,
        fullName: data.fullName,
        phone: data.phone,
      });
      await tx.userRole.create({
        data: { userId: user.id, roleId: role.id, assignedBy: data.assignedBy },
      });
      const token = await tx.accountToken.create({
        data: {
          userId: user.id,
          purpose: 'ACCOUNT_ACTIVATION',
          tokenHash: data.tokenHash,
          expiresAt: data.expiresAt,
        },
      });
      if (data.activationCiphertext) {
        await tx.activationDelivery.create({
          data: {
            tokenId: token.id,
            email: data.email,
            ciphertext: data.activationCiphertext,
          },
        });
      }
      await enqueueRecipientSnapshot(tx, user.id);
      if (!data.customer) await tx.platformAudit.create({ data: { actorId: data.assignedBy, tenantId: data.tenantId,
        action: 'ADMIN_INVITATION_QUEUED', targetType: 'TENANT_ADMIN', targetId: user.id,
        after: { status: 'INVITED', request: 'invite' } } });
      return { id: user.id, issued: true };
    });
  }

  async cancelInvitation(
    tenantId: string,
    userId: string,
    tenantAdmin: boolean,
    actorId?: string,
  ): Promise<'cancelled' | 'missing' | 'not-found' | 'not-invited'> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockRecipient(tx, userId, { allowMissing: true }))) return 'missing';
      const user = await tx.user.findUnique({ where: { id: userId }, ...userWithRoles });
      if (!user || user.tenantId !== tenantId) return 'missing';
      if (user.userType !== 'TENANT_STAFF' ||
          user.roles.some(({ role }) => role.code === 'TENANT_ADMIN') !== tenantAdmin) return 'not-found';
      if (user.status !== 'INVITED') return 'not-invited';

      // Stop downstream routing and let the user deletion cascade to tokens and mail jobs.
      await tx.user.update({ where: { id: userId }, data: { status: 'DISABLED' } });
      await enqueueRecipientSnapshot(tx, userId);
      await tx.user.delete({ where: { id: userId } });
      if (!tenantAdmin && actorId) await tx.platformAudit.create({data:{actorId,tenantId,targetId:userId,targetType:'STAFF',action:'STAFF_INVITATION_CANCELLED',before:{status:'INVITED',name:user.fullName},after:{invitation:'CANCELLED'}}});
      if (tenantAdmin && actorId) await tx.platformAudit.create({ data: { actorId, tenantId,
        action: 'ADMIN_INVITATION_CANCELLED', targetType: 'TENANT_ADMIN', targetId: userId,
        before: { status: 'INVITED' }, after: { invitation: 'CANCELLED' } } });
      return 'cancelled';
    });
  }

  /** Replaces the user's roles atomically; assignedBy is the caller's userId. */
  async resendStaff(tenantId:string,userId:string,actorId:string,tokenHash:string,expiresAt:Date,ciphertext:string|undefined,first=false){
 return this.prisma.$transaction(async tx=>{
 await lockRecipient(tx,userId);
 const staff=await tx.user.findFirst({where:{id:userId,tenantId,status:'INVITED',userType:'TENANT_STAFF',roles:{none:{role:{code:'TENANT_ADMIN'}}}}});
 if(!staff)return false;
 const previous=await tx.accountToken.findFirst({where:{userId,purpose:'ACCOUNT_ACTIVATION'}});
 if(first===Boolean(previous))return false;
 const recent=await tx.accountToken.findFirst({where:{userId,purpose:'ACCOUNT_ACTIVATION',createdAt:{gt:new Date(Date.now()-60000)}}});
 if(recent)return false;
 await tx.accountToken.updateMany({where:{userId,purpose:'ACCOUNT_ACTIVATION',usedAt:null},data:{usedAt:new Date()}});
 const token=await tx.accountToken.create({data:{userId,purpose:'ACCOUNT_ACTIVATION',tokenHash,expiresAt}});
 if(ciphertext)await tx.activationDelivery.create({data:{tokenId:token.id,email:staff.email,ciphertext}});
 await tx.platformAudit.create({data:{tenantId,actorId,targetId:userId,targetType:'STAFF',action:first?'STAFF_INVITED':'STAFF_RESEND',after:{expiresAt:expiresAt.toISOString()}}});
 return true
 })
 }
  async setRoles(
    userId: string,
    roleCodes: string[],
    assignedBy: string,
  ): Promise<void> {
    // Resolve role ids
    const roles = await this.prisma.role.findMany({
      where: { code: { in: roleCodes } },
      select: { id: true, code: true },
    });

    await this.prisma.$transaction(async (tx) => {
      await lockRecipient(tx, userId);
      const staff=await tx.user.findUniqueOrThrow({where:{id:userId},include:{roles:{include:{role:true}}}});
      const oldRoles=staff.roles.map(r=>r.role.code);
      if(oldRoles.length===roleCodes.length&&oldRoles.every(r=>roleCodes.includes(r)))return;
      if(staff.userType==='TENANT_STAFF')await tx.platformAudit.create({data:{tenantId:staff.tenantId,actorId:assignedBy,targetId:userId,targetType:'STAFF',action:'STAFF_ROLES',before:{roles:staff.roles.map(x=>x.role.code)},after:{roles:roleCodes}}});
      await tx.authSession.updateMany({where:{userId,revokedAt:null},data:{revokedAt:new Date()}});
      await tx.userRole.deleteMany({ where: { userId } });
      for (const role of roles) {
        await tx.userRole.create({
          data: { userId, roleId: role.id, assignedBy },
        });
      }
      await enqueueRecipientSnapshot(tx, userId);
    });
  }

  /** Platform role changes share the same tenant lock as admin suspensions. */
  async setTenantAdminRole(
    userId: string,
    tenantId: string,
    roleCodes: string[],
    assignedBy: string,
  ): Promise<'updated' | 'last-admin' | 'stale'> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT tenant_id FROM tenant_directory
        WHERE tenant_id = ${tenantId}::uuid FOR UPDATE`;
      await tx.$queryRaw`
        SELECT u.id FROM users u
        JOIN user_roles ur ON ur.user_id = u.id
        JOIN roles r ON r.id = ur.role_id
        WHERE u.tenant_id = ${tenantId}::uuid AND r.code = 'TENANT_ADMIN'
        ORDER BY u.id FOR UPDATE OF u`;
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      if (locked.length === 0) return 'stale';
      const user = await tx.user.findUnique({
        where: { id: userId },
        ...userWithRoles,
      });
      if (
        !user ||
        user.tenantId !== tenantId ||
        user.userType !== 'TENANT_STAFF'
      ) {
        return 'stale';
      }
      const currentRoles = toRoleCodes(user);
      if (currentRoles.some((code) => code !== 'TENANT_ADMIN')) return 'stale';
      if (
        currentRoles.includes('TENANT_ADMIN') &&
        !roleCodes.includes('TENANT_ADMIN') &&
        user.status === 'ACTIVE'
      ) {
        const activeAdmins = await tx.user.count({
          where: {
            tenantId,
            status: 'ACTIVE',
            roles: { some: { role: { code: 'TENANT_ADMIN' } } },
          },
        });
        if (activeAdmins <= 1) return 'last-admin';
      }
      await tx.userRole.deleteMany({ where: { userId } });
      if (roleCodes.includes('TENANT_ADMIN')) {
        const role = await tx.role.findUniqueOrThrow({
          where: { code: 'TENANT_ADMIN' },
        });
        await tx.userRole.create({
          data: { userId, roleId: role.id, assignedBy },
        });
      }
      await tx.authSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await enqueueRecipientSnapshot(tx, userId);
      return 'updated';
    });
  }

  /** Status change and session revocation share one transaction. */
  async changeUserStatus(
    id: string,
    tenantId: string,
    currentStatus: string,
    nextStatus: string,
    protectLastTenantAdmin = false,
    actorId?: string,
    reason?: string,
  ): Promise<'updated' | 'last-admin' | 'stale'> {
    return this.prisma.$transaction(async (tx) => {
      if (protectLastTenantAdmin && nextStatus === 'SUSPENDED') {
        // Serialize platform admin changes within a tenant. Counting without
        // this lock would let two concurrent requests suspend both admins.
        await tx.$queryRaw`
          SELECT tenant_id FROM tenant_directory
          WHERE tenant_id = ${tenantId}::uuid FOR UPDATE`;
        await tx.$queryRaw`
          SELECT u.id FROM users u
          JOIN user_roles ur ON ur.user_id = u.id
          JOIN roles r ON r.id = ur.role_id
          WHERE u.tenant_id = ${tenantId}::uuid AND r.code = 'TENANT_ADMIN'
          ORDER BY u.id FOR UPDATE OF u`;
        await lockRecipient(tx, id);
        const activeAdmins = await tx.user.count({
          where: {
            tenantId,
            status: 'ACTIVE',
            roles: { some: { role: { code: 'TENANT_ADMIN' } } },
          },
        });
        if (activeAdmins <= 1) return 'last-admin';
      } else {
        await lockRecipient(tx, id);
      }

      const changed = await tx.user.updateMany({
        where: { id, tenantId, status: currentStatus },
        data: { status: nextStatus },
      });
      if (changed.count !== 1) return 'stale';
      if (!protectLastTenantAdmin && actorId)await tx.platformAudit.create({data:{tenantId,actorId,targetId:id,targetType:'STAFF',action:'STAFF_STATUS',reason,before:{status:currentStatus},after:{status:nextStatus}}});
      if (protectLastTenantAdmin && actorId) await tx.platformAudit.create({ data: { actorId, tenantId,
        action: 'ADMIN_STATUS_CHANGED', targetType: 'TENANT_ADMIN', targetId: id,
        before: { status: currentStatus }, after: { status: nextStatus } } });
      if (nextStatus === 'SUSPENDED') {
        await tx.authSession.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      await enqueueRecipientSnapshot(tx, id);
      return 'updated';
    });
  }

  async setPasswordAndActivate(
    userId: string,
    passwordHash: string,
    tokenId: string,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockRecipient(tx, userId, { allowMissing: true }))) return false;
      const now = new Date();
      const claimed = await tx.accountToken.updateMany({
        where: { id: tokenId, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count !== 1) return false;

      const activated = await tx.user.updateMany({
        where: { id: userId, status: 'INVITED' },
        data: { passwordHash, status: 'ACTIVE' },
      });
      if (activated.count !== 1) {
        throw new Error('Invited user state changed during activation');
      }
      await tx.activationDelivery.updateMany({
        where: { tokenId, status: 'PENDING' },
        data: { status: 'EXPIRED', ciphertext: null },
      });
      await enqueueRecipientSnapshot(tx, userId);
      return true;
    });
  }

  findActivationToken(
    tokenHash: string,
  ): Promise<(AccountToken & { user: UserWithRoles }) | null> {
    return this.prisma.accountToken.findUnique({
      where: { tokenHash },
      include: { user: userWithRoles },
    }) as Promise<(AccountToken & { user: UserWithRoles }) | null>;
  }

  toProfile(user: UserWithRoles): UserProfile {
    return {
      id: user.id,
      tenantId: user.tenantId,
      userType: user.userType as UserProfile['userType'],
      email: user.email,
      fullName: user.fullName,
      phone: user.phone,
      status: user.status as UserProfile['status'],
      roles: toRoleCodes(user),
      customerId: toCustomerId(user),
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    };
  }

  toSnapshot(user: UserWithRoles): import('./users.types').UserSnapshot {
    return {
      id: user.id,
      tenantId: user.tenantId,
      userType: user.userType as UserProfile['userType'],
      status: user.status as UserProfile['status'],
      roles: toRoleCodes(user),
      email: user.email,
      fullName: user.fullName,
    };
  }
}
