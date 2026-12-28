import { Injectable, UnauthorizedException } from '@nestjs/common';
import {
  AuthSession,
  Prisma,
  TenantDirectory,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';

const userWithRoles = {
  include: {
    roles: { include: { role: { select: { code: true } } } },
    customerLink: true,
  },
} satisfies Prisma.UserDefaultArgs;

export type UserWithRoles = Prisma.UserGetPayload<typeof userWithRoles>;
export type SessionWithUser = AuthSession & { user: UserWithRoles };

export interface NewSession {
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
}

/** Thrown when a session was revoked concurrently between read and rotate. */
export class SessionAlreadyRevokedError extends Error {}

/** Data access for login, sessions and the tenant read model (identity_db only). */
@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async updateOwnPhone(id:string,phone:string) {
    return this.prisma.user.update({where:{id,status:'ACTIVE'},data:{phone},select:{phone:true}});
  }

  async initialChallenge(user: UserWithRoles, tokenHash: string) {
    return this.prisma.$transaction(async tx => {
      const now = new Date();
      const valid = await tx.user.updateMany({where:{id:user.id,status:'ACTIVE',passwordHash:user.passwordHash,
        mustChangePassword:true,temporaryPasswordExpiresAt:{gt:now}},data:{mustChangePassword:true}});
      if (!valid.count) throw new UnauthorizedException('Mật khẩu tạm đã hết hạn.');
      await tx.accountToken.updateMany({where:{userId:user.id,purpose:'INITIAL_PASSWORD',usedAt:null},data:{usedAt:now}});
      await tx.accountToken.create({data:{userId:user.id,purpose:'INITIAL_PASSWORD',tokenHash,expiresAt:new Date(Date.now()+300000)}});
    });
  }

  findTenantByCode(code: string): Promise<TenantDirectory | null> {
    return this.prisma.tenantDirectory.findUnique({ where: { code } });
  }

  findTenantById(tenantId: string): Promise<TenantDirectory | null> {
    return this.prisma.tenantDirectory.findUnique({ where: { tenantId } });
  }

  /**
   * Null selects platform accounts. Undefined selects business accounts by
   * email across tenants. An ID limits lookup to that tenant. Raw SQL matches
   * the case-insensitive unique index uq_users_email.
   */
  async findLoginCandidate(
    tenantId: string | null | undefined,
    email: string,
  ): Promise<UserWithRoles | null> {
    const rows =
      tenantId === null
        ? await this.prisma.$queryRaw<{ id: string }[]>`
            SELECT id FROM users
            WHERE tenant_id IS NULL AND lower(email) = lower(${email})`
        : tenantId === undefined
          ? await this.prisma.$queryRaw<{ id: string }[]>`
              SELECT id FROM users
              WHERE tenant_id IS NOT NULL AND lower(email) = lower(${email})`
          : await this.prisma.$queryRaw<{ id: string }[]>`
              SELECT id FROM users
              WHERE tenant_id = ${tenantId}::uuid AND lower(email) = lower(${email})`;
    if (rows.length === 0) {
      return null;
    }
    return this.findUserWithRoles(rows[0].id);
  }

  findUserWithRoles(id: string): Promise<UserWithRoles | null> {
    return this.prisma.user.findUnique({ where: { id }, ...userWithRoles });
  }

  async findRecoveryUserId(email: string): Promise<string | null> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM users WHERE lower(email) = lower(${email})`;
    return rows[0]?.id ?? null;
  }

  /** Creates the session of a successful login and records the login time. */
  async createLoginSession(session: NewSession, expectedPasswordHash: string | null): Promise<AuthSession> {
    return this.prisma.$transaction(async (tx) => {
      // Same lock as password mutation: a login verified before reset must not
      // create a fresh session after reset has revoked the old sessions.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${session.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: session.userId } });
      if (user.status !== 'ACTIVE' || user.passwordHash !== expectedPasswordHash)
        throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Credentials changed; log in again' });
      const created = await tx.authSession.create({ data: session });
      await tx.user.update({
        where: { id: session.userId },
        data: { lastLoginAt: new Date() },
      });
      return created;
    });
  }

  findSessionByHash(refreshTokenHash: string): Promise<SessionWithUser | null> {
    return this.prisma.authSession.findUnique({
      where: { refreshTokenHash },
      include: { user: userWithRoles },
    });
  }

  findSessionById(id: string): Promise<AuthSession | null> {
    return this.prisma.authSession.findUnique({ where: { id } });
  }

  /**
   * Revokes `currentId` and creates its replacement in one transaction. The
   * conditional update makes concurrent use of the same refresh token fail
   * for every caller except the first.
   */
  async rotateSession(
    currentId: string,
    replacement: NewSession,
  ): Promise<AuthSession> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${replacement.userId}::uuid FOR UPDATE`;
      const revoked = await tx.authSession.updateMany({
        where: { id: currentId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (revoked.count !== 1) {
        throw new SessionAlreadyRevokedError();
      }
      return tx.authSession.create({ data: replacement });
    });
  }

  async revokeSession(id: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeSessionByHash(refreshTokenHash: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { refreshTokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllSessions(userId: string): Promise<void> {
    await this.prisma.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
}
