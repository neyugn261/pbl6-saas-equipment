import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { enqueueRecipientSnapshot } from '../../src/events/recipient-snapshots';

interface DemoUser {
  email: string;
  fullName: string;
  role: string;
  userType: 'PLATFORM_STAFF' | 'TENANT_STAFF' | 'CUSTOMER';
  customerId?: string | null;
  membershipId?: string | null;
  customerSiteId?: string | null;
}
const catalog = require('../../../../scripts/demo/catalog.cjs') as {
  tenant: { id: string; code: string };
  users: DemoUser[];
  administration: {
    vendor: { id: string; code: string };
    invitation: { email: string; fullName: string; phone: string };
    staff: DemoUser;
    staffInvitations: {
      email: string;
      fullName: string;
      role: string;
      status: 'ACTIVE' | 'INVITED';
      deliveryStatus: 'SENT' | 'EXPIRED';
    }[];
  };
};
export const DEMO_TENANT = {
  tenantId: catalog.tenant.id,
  code: catalog.tenant.code,
};
export const DEMO_CUSTOMER_ID = '00000000-0000-4000-8000-000000000101';

/** Identity owns users/roles and its projections; business links arrive from Organization events. */
export async function seedDevData(
  prisma: PrismaClient,
  password: string,
  withStaffInvitations = false,
): Promise<void> {
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.tenantDirectory.upsert({
    where: { tenantId: DEMO_TENANT.tenantId },
    create: { ...DEMO_TENANT, status: 'ACTIVE' },
    update: {},
  });
  const { vendor, invitation, staff } = catalog.administration;
  await prisma.tenantDirectory.upsert({
    where: { tenantId: vendor.id },
    create: { tenantId: vendor.id, code: vendor.code, status: 'ACTIVE' },
    update: {},
  });
  const roles = new Map(
    (await prisma.role.findMany()).map((role) => [role.code, role.id]),
  );
  for (const demo of [...catalog.users, staff]) {
    const tenantId =
      demo.userType === 'PLATFORM_STAFF' ? null : DEMO_TENANT.tenantId;
    await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { tenantId, email: demo.email },
      });
      const user =
        existing ??
        (await tx.user.create({
          data: {
            tenantId,
            ...(demo.role === 'CUSTOMER_SITE_MANAGER' ? {
              provisionCustomerId: demo.customerId, provisionSiteId: demo.customerSiteId,
            } : {}),
            email: demo.email,
            fullName: demo.fullName,
            userType: demo.userType,
            status: 'ACTIVE',
            passwordHash,
          },
        }));
      const roleId = roles.get(demo.role);
      if (!roleId)
        throw new Error(`Seed the permission catalogue first: ${demo.role}`);
      if (!existing)
        await tx.userRole.create({ data: { userId: user.id, roleId } });
      // Organization is authoritative for manager assignment. Do not create an active
      // projection if this site already belongs to another manager.
      if (demo.role === 'CUSTOMER_SITE_MANAGER' && existing &&
          (existing.provisionCustomerId !== demo.customerId || existing.provisionSiteId !== demo.customerSiteId))
        throw new Error('Demo manager email belongs to another account');
      if (demo.role !== 'CUSTOMER_SITE_MANAGER' && demo.customerId && demo.membershipId)
        await tx.userCustomerLink.upsert({
          where: { userId: user.id },
          create: {
            userId: user.id,
            tenantId: DEMO_TENANT.tenantId,
            customerId: demo.customerId,
            membershipId: demo.membershipId,
            status: 'ACTIVE',
            sourceChangedAt: new Date(0),
          },
          update: {},
        });
      if (!existing) await enqueueRecipientSnapshot(tx, user.id);
    });
  }
  const adminRoleId = roles.get('TENANT_ADMIN');
  if (!adminRoleId) throw new Error('Seed the permission catalogue first: TENANT_ADMIN');
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT tenant_id FROM tenant_directory WHERE tenant_id = ${vendor.id}::uuid FOR UPDATE`;
    const existing = await tx.user.findFirst({
      where: { tenantId: vendor.id, email: { equals: invitation.email, mode: 'insensitive' } },
      select: { id: true },
    });
    if (existing) return;
    const admin = await tx.user.create({
      data: {
        tenantId: vendor.id,
        ...invitation,
        userType: 'TENANT_STAFF',
        status: 'INVITED',
      },
    });
    await tx.userRole.create({ data: { userId: admin.id, roleId: adminRoleId } });
    // Demonstration of a pending invitation. Only an explicit resend issues a deliverable link.
    await tx.accountToken.create({
      data: {
        userId: admin.id,
        purpose: 'ACCOUNT_ACTIVATION',
        tokenHash: randomBytes(32).toString('hex'),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await enqueueRecipientSnapshot(tx, admin.id);
  });

  if (!withStaffInvitations) return;
  const day = 86_400_000;
  const seedTime = Date.now();
  for (const fixture of catalog.administration.staffInvitations) {
    const roleId = roles.get(fixture.role);
    if (!roleId) throw new Error(`Seed the permission catalogue first: ${fixture.role}`);
    const active = fixture.status === 'ACTIVE';
    const expired = fixture.deliveryStatus === 'EXPIRED';
    const createdAt = new Date(seedTime - (expired ? 2 * day : active ? day : 60_000));
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT tenant_id FROM tenant_directory WHERE tenant_id = ${DEMO_TENANT.tenantId}::uuid FOR UPDATE`;
      const existing = await tx.user.findFirst({ where: { email: { equals: fixture.email, mode: 'insensitive' } } });
      if (existing) {
        if (existing.tenantId !== DEMO_TENANT.tenantId || existing.userType !== 'TENANT_STAFF')
          throw new Error(`Demo employee email is already in use: ${fixture.email}`);
        return;
      }
      const employee = await tx.user.create({ data: {
        tenantId: DEMO_TENANT.tenantId,
        userType: 'TENANT_STAFF',
        email: fixture.email,
        fullName: fixture.fullName,
        status: fixture.status,
        passwordHash: active ? passwordHash : null,
        createdAt,
        roles: { create: { roleId } },
        accountTokens: { create: {
          purpose: 'ACCOUNT_ACTIVATION',
          tokenHash: randomBytes(32).toString('hex'),
          expiresAt: new Date(createdAt.getTime() + day),
          usedAt: active ? new Date(createdAt.getTime() + 15 * 60_000) : null,
          createdAt,
          // Demo delivery history has no ciphertext or runnable SMTP job.
          activationDelivery: { create: {
            email: fixture.email,
            status: fixture.deliveryStatus,
            sentAt: expired ? null : createdAt,
            createdAt,
          } },
        } },
      } });
      await enqueueRecipientSnapshot(tx, employee.id);
    });
  }
}
