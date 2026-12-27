import { ConflictException, Injectable } from '@nestjs/common';
import { toSkipTake } from '@pbl6/service-kit';
import { codeOrNameMatches, type ListQueryDto } from '../common/validation';
import {
  Branch,
  BranchUserAssignment,
  Prisma,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { enqueueSiteRouting } from '../sites/site-routing';

/** Data access for internal branches (organization_db only). Soft-deleted rows are never returned. */
@Injectable()
export class BranchesRepository {
  async sites(
    tenantId: string,
    branchId: string,
    query: import('../common/validation').ListQueryDto,
  ) {
    const where = {
      tenantId,
      defaultServicingBranchId: branchId,
      deletedAt: null,
      customer: { deletedAt: null },
      ...(query.q
        ? {
            OR: [
              { code: { contains: query.q, mode: 'insensitive' as const } },
              { name: { contains: query.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    return this.prisma.$transaction([
      this.prisma.customerSite.findMany({
        where,
        include: { customer: { select: { id: true, name: true, code: true } } },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.customerSite.count({ where }),
    ]);
  }
  constructor(private readonly prisma: PrismaService) {}

  async primaryBranch(tenantId: string, userId: string) {
    const assignment = await this.prisma.branchUserAssignment.findFirst({
      where: {
        tenantId,
        userId,
        isPrimary: true,
        branch: { deletedAt: null, status: 'ACTIVE' },
      },
      include: { branch: true },
    });
    return assignment?.branch ?? null;
  }

  primaryAssignments(tenantId: string) {
    return this.prisma.branchUserAssignment.findMany({
      where: {
        tenantId,
        isPrimary: true,
        branch: { deletedAt: null, status: 'ACTIVE' },
      },
      select: { userId: true },
    });
  }

  displayNames(tenantId: string, ids: string[]) {
    return this.prisma.branch.findMany({
      where: { tenantId, id: { in: [...new Set(ids)] }, deletedAt: null },
      select: { id: true, tenantId: true, name: true, code: true },
    });
  }

  async list(
    tenantId: string,
    query: ListQueryDto,
  ): Promise<[Branch[], number]> {
    const where: Prisma.BranchWhereInput = {
      tenantId,
      deletedAt: null,
      status: query.status,
      ...codeOrNameMatches(query.q),
    };
    return this.prisma.$transaction([
      this.prisma.branch.findMany({
        where,
        include: {
          _count: {
            select: {
              servicedSites: { where: { deletedAt: null } },
              userAssignments: { where: { isPrimary: true } },
            },
          },
        },
        orderBy: { code: 'asc' },
        ...toSkipTake(query),
      }),
      this.prisma.branch.count({ where }),
    ]);
  }

  find(tenantId: string, id: string): Promise<Branch | null> {
    return this.prisma.branch.findFirst({
      where: { id, tenantId, deletedAt: null },
    });
  }

  create(data: Prisma.BranchUncheckedCreateInput,actorId?:string): Promise<Branch> {
 return this.prisma.$transaction(async tx=>{
 const row=await tx.branch.create({data});
 if(actorId)await tx.platformAudit.create({data:{tenantId:row.tenantId,actorId,targetType:'BRANCH',targetId:row.id,action:'BRANCH_CREATED',after:{name:row.name,address:row.address,status:row.status}}});
 return row;
 })
 }
  update(
    id: string,
    data: Prisma.BranchUncheckedUpdateInput,
    actorId?: string,
  ): Promise<Branch> {
    return this.prisma.$transaction(
      async (tx) => {
        const previous = await tx.branch.findUniqueOrThrow({ where: { id } });
        if (
          (data.status === 'INACTIVE' && previous.status === 'ACTIVE') ||
          data.deletedAt
        ) {
          const [site, person] = await Promise.all([
            tx.customerSite.findFirst({
              where: {
                tenantId: previous.tenantId,
                defaultServicingBranchId: id,
                deletedAt: null,
              },
            }),
            tx.branchUserAssignment.findFirst({
              where: { tenantId: previous.tenantId, branchId: id },
            }),
          ]);
          if (site || person)
            throw new ConflictException(
              'Vẫn còn địa điểm hoặc nhân viên thuộc chi nhánh.',
            );
        }
        const branch = await tx.branch.update({ where: { id }, data });
        if (actorId && (data.deletedAt||['name','address','status','phone','email'].some(k=>previous[k as keyof Branch]!==branch[k as keyof Branch])))
          await tx.platformAudit.create({
            data: {
              tenantId: branch.tenantId,
              actorId,
              targetType: 'BRANCH',
              targetId: id,
              action:data.deletedAt?'BRANCH_REMOVED':previous.status!==branch.status?'BRANCH_STATUS':'BRANCH_UPDATED',
 before:{name:previous.name,address:previous.address,status:previous.status,phone:previous.phone,email:previous.email},
 after:data.deletedAt?{}:{name:branch.name,address:branch.address,status:branch.status,phone:branch.phone,email:branch.email},
            },
          });
        if (data.status !== undefined || data.deletedAt !== undefined) {
          const sites = await tx.customerSite.findMany({
            where: { tenantId: branch.tenantId, defaultServicingBranchId: id },
          });
          for (const site of sites) {
            const changed = await tx.customerSite.update({
              where: { id: site.id },
              data: { routingVersion: { increment: 1 } },
            });
            await enqueueSiteRouting(tx, changed);
          }
        }
        return branch;
      },
      { isolationLevel: 'Serializable' },
    );
  }

  listAssignments(
    tenantId: string,
    branchId: string,
  ): Promise<BranchUserAssignment[]> {
    return this.prisma.branchUserAssignment.findMany({
      where: { tenantId, branchId },
      orderBy: { createdAt: 'asc' },
    });
  }

  /**
   * Assigns the user to the branch, or updates `isPrimary` of an existing
   * assignment. A primary branch takes the flag from the user's previous
   * primary branch in the same transaction (uq_branch_user_assignments_primary).
   */
  assign(
    tenantId: string,
    branchId: string,
    userId: string,
    isPrimary: boolean,
    validateUser: () => Promise<unknown>,
    actorId?: string,
  ): Promise<BranchUserAssignment> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockStaffAssignments(tx, userId);
      await validateUser();
      const prior = await tx.branchUserAssignment.findFirst({
        where: { tenantId, userId, isPrimary: true },
      });
      if (prior?.branchId === branchId && !isPrimary)
        throw new ConflictException(
          'Hãy gỡ phân công trước khi đổi chi nhánh chính thành chi nhánh bổ sung.',
        );
      if (actorId && isPrimary && prior?.branchId !== branchId)
        await tx.platformAudit.create({
          data: {
            tenantId,
            actorId,
            targetType: 'STAFF',
            targetId: userId,
            action: 'STAFF_BRANCH',
            before: { branchId: prior?.branchId ?? null },
            after: { branchId },
          },
        });
      if (isPrimary) {
        await tx.branchUserAssignment.updateMany({
          where: {
            tenantId,
            userId,
            isPrimary: true,
            branchId: { not: branchId },
          },
          data: { isPrimary: false },
        });
      }
      return tx.branchUserAssignment.upsert({
        where: { branchId_userId: { branchId, userId } },
        create: { tenantId, branchId, userId, isPrimary },
        update: { isPrimary },
      });
    });
  }

  async removeStaffAssignments(
    tenantId: string,
    userId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockStaffAssignments(tx, userId);
      await tx.branchUserAssignment.deleteMany({ where: { tenantId, userId } });
    });
  }

  private async lockStaffAssignments(
    tx: Prisma.TransactionClient,
    userId: string,
  ) {
    // Serialize assignment and revocation cleanup for this staff account.
    await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${userId}::uuid::text, 1))`;
  }

  /** False when the user was not assigned to the branch. */
  async unassign(
    tenantId: string,
    branchId: string,
    userId: string,
    actorId?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockStaffAssignments(tx, userId);
      const { count } = await tx.branchUserAssignment.deleteMany({
        where: { tenantId, branchId, userId },
      });
      if (count && actorId)
        await tx.platformAudit.create({
          data: {
            tenantId,
            actorId,
            targetType: 'STAFF',
            targetId: userId,
            action: 'STAFF_REMOVE',
            before: { branchId },
          },
        });
      return count > 0;
    });
  }

  /** Live sites that use the branch as default servicing branch, or staff assigned to it. */
  async isInUse(tenantId: string, id: string): Promise<boolean> {
    const [sites, assignments] = await this.prisma.$transaction([
      this.prisma.customerSite.count({
        where: { tenantId, defaultServicingBranchId: id, deletedAt: null },
      }),
      this.prisma.branchUserAssignment.count({
        where: { tenantId, branchId: id },
      }),
    ]);
    return sites > 0 || assignments > 0;
  }
}
