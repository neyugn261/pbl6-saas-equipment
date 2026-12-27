import type { Principal } from '@pbl6/auth';
import { GovernanceService } from '../../../src/branches/governance.service';
import { randomUUID } from 'node:crypto';
import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { RoleCode } from '@pbl6/auth';
import { configureApp, UpstreamError } from '@pbl6/service-kit';
import { signTestAccessToken } from '@pbl6/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../../../src/app.module';
import {
  IdentityClient,
  type IdentityUser,
} from '../../../src/identity/identity.client';
import { PrismaService } from '../../../src/prisma/prisma.service';

/** What Identity knows besides the profile: who invited the account, its customer link. */
interface FakeAccount {
  user: IdentityUser;
  invitedBy: string | null;
  customerId: string | null;
}

/**
 * Identity's `GET /internal/users/{id}` as agreed in the contract: only users
 * of the caller's tenant are found (the token is decoded for it). A CUSTOMER
 * caller (Customer Admin, ADR 0008 D1) only finds CUSTOMER accounts linked to
 * its own customer, or CUSTOMER_USER accounts it invited that are not linked
 * to any customer yet; any other account is not found.
 */
export class FakeIdentityClient extends IdentityClient {
  private readonly accounts = new Map<string, FakeAccount>();

  add(
    user: Partial<IdentityUser> & Pick<IdentityUser, 'tenantId' | 'userType' | 'roles'>,
    meta: { invitedBy?: string; customerId?: string } = {},
  ): string {
    const id = user.id ?? randomUUID();
    this.accounts.set(id, {
      user: { id, status: 'ACTIVE', email: `${id}@example.com`, fullName: 'Test', ...user },
      invitedBy: meta.invitedBy ?? null,
      customerId: meta.customerId ?? null,
    });
    return id;
  }

  /** Identity's copy of a membership (CustomerMembershipChanged, ADR 0003). */
  linkTo(userId: string, customerId: string | null): void {
    const account = this.accounts.get(userId);
    if (account) account.customerId = customerId;
  }

  clear(): void {
    this.accounts.clear();
  }

  async cancelStaffInvitation(userId: string, accessToken: string): Promise<void> {
    const user = await this.findUser(userId, accessToken);
    if (!user) return;
    if (user.userType !== 'TENANT_STAFF' || user.roles.includes('TENANT_ADMIN'))
      throw new UpstreamError('identity-service', 404, 'NOT_FOUND', null);
    if (user.status !== 'INVITED') throw new UpstreamError('identity-service', 409, 'INVITATION_NOT_PENDING', null);
    this.accounts.delete(userId);
  }

  async findUser(userId: string, accessToken: string): Promise<IdentityUser | null> {
    const claims = JSON.parse(Buffer.from(accessToken.split('.')[1], 'base64url').toString());
    const account = this.accounts.get(userId);
    if (!account || account.user.tenantId !== claims.tenant_id) return null;
    if (claims.user_type !== 'CUSTOMER') return account.user;
    const { user, invitedBy, customerId } = account;
    if (user.userType !== 'CUSTOMER') return null;
    if (customerId !== null) return customerId === claims.customer_id ? user : null;
    const invitedUser = invitedBy === claims.sub && user.roles.every((role) => role === 'CUSTOMER_USER');
    return invitedUser ? user : null;
  }
}

export async function createTestApp(): Promise<{
  app: INestApplication<App>;
  prisma: PrismaService;
  identity: FakeIdentityClient;
}> {
  // Only substitute external services. Tenant, branch, site and staff checks use the real database.
  class LocalGovernance extends GovernanceService {
    protected override async read<T>(_p: Principal, key: string, path: string): Promise<T> {
      const responses: Record<string, unknown> = path.includes('/tenant-review/staff/')
        ? { WORKORDER: { jobs: [], appointments: 0 }, INVENTORY: { parts: [] } }
        : path.includes('/tenant-review/branch/')
          ? {
              WORKORDER: { orders: 0 }, SERVICE_REQUEST: { requests: 0 },
              INVENTORY: { stock: 0, pending: 0, parts: 0, low: 0 },
              MAINTENANCE: { plans: 0 }, ASSET: { equipment: 0, equipmentRows: [] },
            }
          : {};
      if (!responses[key]) throw new Error('Unexpected organization dependency: ' + path);
      return responses[key] as T;
    }
  }
  const identity = new FakeIdentityClient();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule],
  })
    .overrideProvider(GovernanceService)
    .useClass(LocalGovernance)
    .overrideProvider(IdentityClient)
    .useValue(identity)
    .compile();
  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app, { logger: new Logger('e2e') });
  await app.init();
  return { app, prisma: app.get(PrismaService), identity };
}

/** Clears every organization table. */
export async function resetDatabase(prisma: PrismaService): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE tenant_contract_attachments, tenant_contracts, customer_site_members, customer_user_memberships, branch_user_assignments, customer_contacts, locations, customer_sites, customers, branches, outbox_events, subscription_upgrade_requests, subscription_periods, tenants',
  );
}

export async function createTenant(prisma: PrismaService, code: string): Promise<string> {
  const tenant = await prisma.tenant.create({ data: { code, name: code } });
  return tenant.id;
}

/** `Authorization` header value for a caller with `role` in `tenantId`. */
export function bearer(
  role: RoleCode,
  tenantId?: string,
  customerId?: string,
  userId: string = randomUUID(),
): string {
  return `Bearer ${signTestAccessToken({ role, tenantId, customerId, userId })}`;
}

/** Small HTTP helper: `api(app, token).post('/branches', body)`. */
export function api(app: INestApplication<App>, authorization: string) {
  const http = () => request(app.getHttpServer());
  return {
    get: (url: string) => http().get(url).set('authorization', authorization),
    post: (url: string, body: object = {}) =>
      http().post(url).set('authorization', authorization).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).set('authorization', authorization).send(body),
    delete: (url: string) => http().delete(url).set('authorization', authorization),
  };
}
