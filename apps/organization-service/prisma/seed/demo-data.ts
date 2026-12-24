import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { enqueueMembershipChanged } from '../../src/memberships/membership-events';
import { enqueueSiteRouting } from '../../src/sites/site-routing';

type DemoUser = {
  role: string;
  email: string;
  branchId: string | null;
  customerId: string | null;
  membershipId: string | null;
  customerSiteId: string | null;
};
const catalog = require('../../../../scripts/demo/catalog.cjs');
const administration = catalog.administration as {
  vendor: {
    id: string; code: string; name: string; legalName: string; taxCode: string;
    address: string; email: string; phone: string; contactName: string; plan: string;
  };
  contracts: { number: string; starts: number; ends: number; renewalEnds?: number; terminated?: boolean }[];
  customer: object;
  handoverSite: object;
  unallocatedSite: object;
  contact: object;
};
export const DEMO_TENANT: { id: string; code: string; name: string } =
  catalog.tenant;
export const DEMO_PLATFORM_ADMIN: { email: string; fullName: string } =
  catalog.users.find((user: { role: string }) => user.role === 'PLATFORM_ADMIN');
export const DEMO_MEMBERSHIPS = (catalog.users as DemoUser[])
  .filter((u) => u.customerId)
  .map((u) => ({
    id: u.membershipId!,
    role: u.role,
    email: u.email,
    customerId: u.customerId!,
    customerSiteId: u.customerSiteId,
  }));
export const DEMO_BRANCH_STAFF = (catalog.users as DemoUser[])
  .filter((u) => u.branchId)
  .map((u) => ({ email: u.email, branchId: u.branchId! }));
export const DEMO_EMAILS = [...DEMO_MEMBERSHIPS, ...DEMO_BRANCH_STAFF].map(
  (u) => u.email,
);
export interface SeedSummary {
  memberships: number;
  branchStaff: number;
}

type CatalogLocation = {
  id: string;
  customerSiteId: string;
  parentId: string | null;
  code: string | null;
  name: string;
  type: string;
};

type CatalogContact = {
  id: string;
  customerId: string;
  customerSiteId: string | null;
  name: string;
  email: string;
  phone: string;
  position: string;
  isPrimary: boolean;
};

async function seedLocations(prisma: PrismaClient, tenantId: string) {
  const locations = catalog.locations as CatalogLocation[];
  const expectedById = new Map(locations.map(location => [location.id, location]));

  await prisma.$transaction(async tx => {
    const existing = await tx.location.findMany({
      where: { tenantId },
      select: { id: true, customerSiteId: true, parentId: true, code: true },
    });
    const staleIds = new Set(existing
      .filter(row => {
        const expected = expectedById.get(row.id);
        return !expected ||
          expected.customerSiteId !== row.customerSiteId ||
          expected.parentId !== row.parentId ||
          expected.code !== row.code;
      })
      .map(row => row.id));

    while (staleIds.size > 0) {
      const rows = await tx.location.findMany({
        where: { tenantId, id: { in: [...staleIds] } },
        select: { id: true, parentId: true },
      });
      const parentIds = new Set(rows
        .map(row => row.parentId)
        .filter((id): id is string => id !== null));
      const leafIds = rows
        .filter(row => !parentIds.has(row.id))
        .map(row => row.id);
      if (leafIds.length === 0) {
        throw new Error('Cannot replace stale demo locations because their hierarchy contains a cycle');
      }
      await tx.location.deleteMany({
        where: { tenantId, id: { in: leafIds } },
      });
      for (const id of leafIds) staleIds.delete(id);
    }

    for (const location of locations)
      await tx.location.upsert({
        where: { id: location.id },
        create: { ...location, tenantId },
        update: {},
      });
  });
}

async function seedContacts(prisma: PrismaClient, tenantId: string) {
  const contacts = [...catalog.contacts, administration.contact] as CatalogContact[];
  const expectedById = new Map(contacts.map(contact => [contact.id, contact]));

  await prisma.$transaction(async tx => {
    const existing = await tx.customerContact.findMany({
      where: { tenantId },
      select: { id: true, customerId: true, customerSiteId: true },
    });
    const staleIds = existing
      .filter(row => {
        const expected = expectedById.get(row.id);
        return !expected ||
          expected.customerId !== row.customerId ||
          expected.customerSiteId !== row.customerSiteId;
      })
      .map(row => row.id);
    if (staleIds.length > 0)
      await tx.customerContact.deleteMany({
        where: { tenantId, id: { in: staleIds } },
      });

    for (const contact of contacts)
      await tx.customerContact.upsert({
        where: { id: contact.id },
        create: { ...contact, tenantId },
        update: {},
      });
  });
}

async function seedVendorContracts(prisma: PrismaClient, recordedBy: string, today: Date) {
  const vendor = administration.vendor;
  const date = (days: number) => new Date(+today + days * 86_400_000);
  const template = new Uint8Array(await readFile(resolve(__dirname, '../../../../apps/web/public/templates/mau-hop-dong-pbl6.pdf')));
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${vendor.id}::uuid FOR UPDATE`;
    for (const fixture of administration.contracts) {
      const existing = await tx.tenantContract.findFirst({
        where: { tenantId: vendor.id, number: fixture.number },
        select: { id: true },
      });
      if (existing) continue;
      const versioned = fixture.renewalEnds !== undefined || fixture.terminated === true;
      const terms = {
        tenantId: vendor.id,
        number: fixture.number,
        signedOn: date(Math.min(fixture.starts - 7, 0)),
        startsOn: date(fixture.starts),
        endsOn: date(fixture.ends),
        plan: vendor.plan,
        scope: 'Quản lý hồ sơ thiết bị, bảo hành, bảo trì và công việc dịch vụ.',
        limits: 'Tối đa 2 chi nhánh và 20 tài khoản vận hành.',
        support: 'Hỗ trợ sử dụng phần mềm trong giờ hành chính.',
        platformRepresentative: DEMO_PLATFORM_ADMIN.fullName,
        vendorRepresentative: vendor.contactName,
        recordedBy,
      };
      await tx.tenantContract.create({ data: { ...terms, current: !versioned } });
      if (versioned) await tx.tenantContract.create({
        data: {
          ...terms,
          revision: 2,
          ...(fixture.renewalEnds !== undefined ? {
            signedOn: date(-20),
            startsOn: date(fixture.ends + 1),
            endsOn: date(fixture.renewalEnds),
            reason: 'Gia hạn theo phụ lục hợp đồng.',
            attachment: { create: { name: 'mau-hop-dong-pbl6.pdf', content: template } },
          } : {
            terminated: true,
            reason: 'Hai bên thống nhất kết thúc hợp đồng.',
          }),
        },
      });
    }
  });
}

/** Own DB only. Preserve operator changes; reset is an explicit root command. */
export async function seedDemoData(
  prisma: PrismaClient,
  userIds: Map<string, string>,
): Promise<SeedSummary> {
  const tenantId = DEMO_TENANT.id;
  const vendors = [{
    ...DEMO_TENANT,
    legalName: DEMO_TENANT.name,
    address: 'Đà Nẵng',
    email: 'tenant.admin@demo.local',
  }, administration.vendor];
  for (const vendor of vendors) await prisma.$transaction(async (tx) => {
    const existing = await tx.tenant.findUnique({ where: { id: vendor.id } });
    if (existing) return;
    await tx.tenant.create({ data: vendor });
    await enqueueEvent(tx, Events.TenantCreated, {
      tenantId: vendor.id,
      aggregateId: vendor.id,
      payload: {
        tenantId: vendor.id,
        code: vendor.code,
        name: vendor.name,
        status: 'ACTIVE',
      },
    });
  });
  const recordedBy = userIds.get(DEMO_PLATFORM_ADMIN.email);
  if (recordedBy) {
    const today = new Date(new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }));
    const number = 'PBL6-DEMO-MP';
    await prisma.tenantContract.upsert({
      where: { tenantId_number_revision: { tenantId, number, revision: 1 } },
      create: {
        tenantId, number, signedOn: today, startsOn: today,
        endsOn: new Date(+today + 21 * 86_400_000),
        platformRepresentative: DEMO_PLATFORM_ADMIN.fullName,
        vendorRepresentative: 'Đại diện Công ty Minh Phát',
        plan: 'BASIC',
        scope: 'Theo dõi bảo hành, bảo trì và công việc dịch vụ.',
        recordedBy,
      },
      update: {},
    });
    await seedVendorContracts(prisma, recordedBy, today);
  }
  for (const branch of catalog.branches)
    await prisma.branch.upsert({
      where: { id: branch.id },
      create: { ...branch, tenantId },
      update: {},
    });
  for (const customer of [...catalog.customers, administration.customer])
    await prisma.customer.upsert({
      where: { id: customer.id },
      create: { ...customer, tenantId },
      update: {},
    });
  for (const site of [...catalog.sites, administration.handoverSite, administration.unallocatedSite])
    await prisma.$transaction(async (tx) => {
      const existing = await tx.customerSite.findUnique({
        where: { id: site.id },
      });
      if (existing?.routingVersion) return;
      const changed = existing
        ? await tx.customerSite.update({
            where: { id: site.id },
            data: { routingVersion: 1 },
          })
        : await tx.customerSite.create({
            data: { ...site, tenantId, routingVersion: 1 },
          });
      await enqueueSiteRouting(tx, changed);
    });
  await seedLocations(prisma, tenantId);
  await seedContacts(prisma, tenantId);
  let memberships = 0,
    branchStaff = 0;
  for (const fixture of DEMO_MEMBERSHIPS) {
    const userId = userIds.get(fixture.email);
    if (!userId) continue;
    await prisma.$transaction(async (tx) => {
      const existing = await tx.customerUserMembership.findUnique({ where: { userId } });
      if (existing) {
        if (fixture.role === 'CUSTOMER_SITE_MANAGER') return;
        // Backfill old demo accounts only when no grant, request or revocation exists.
        const siteId = fixture.customerSiteId;
        if (fixture.role === 'CUSTOMER_USER' && siteId && existing.id === fixture.id &&
            existing.tenantId === tenantId && existing.customerId === fixture.customerId &&
            existing.status === 'ACTIVE' && existing.membershipKind === 'MEMBER' &&
            (!existing.customerSiteId || existing.customerSiteId === siteId) &&
            !await tx.customerSiteMember.findFirst({ where: { membershipId: existing.id } }) &&
            await tx.customerSite.findFirst({ where: { id: siteId, tenantId, customerId: existing.customerId,
              status: 'ACTIVE', deletedAt: null, customer: { status: 'ACTIVE', deletedAt: null } } })) {
          const updated = await tx.customerUserMembership.update({
            where: { id: existing.id }, data: { customerSiteId: siteId },
          });
          await tx.customerSiteMember.create({ data: {
            membershipId: existing.id, customerId: existing.customerId, customerSiteId: siteId,
            fullName: catalog.users.find((u: DemoUser) => u.email === fixture.email).fullName,
            status: 'ACTIVE',
          } });
          await enqueueMembershipChanged(tx, updated);
        }
        return;
      }
      const manager = fixture.role === 'CUSTOMER_SITE_MANAGER';
      if (manager && (!fixture.customerSiteId || !await tx.customerSite.findFirst({
        where: { id: fixture.customerSiteId, tenantId, customerId: fixture.customerId,
          status: 'ACTIVE', deletedAt: null, customer: { status: 'ACTIVE', deletedAt: null } },
      }) || await tx.customerUserMembership.findFirst({
        where: { tenantId, customerSiteId: fixture.customerSiteId, status: 'ACTIVE', membershipKind: 'SITE_MANAGER' },
      }))) return;
      const row = await tx.customerUserMembership.create({
        data: {
          id: fixture.id,
          membershipKind: manager ? 'SITE_MANAGER' : 'MEMBER',
          tenantId,
          userId,
          customerId: fixture.customerId,
          customerSiteId: fixture.customerSiteId,
        },
      });
      if (fixture.role === 'CUSTOMER_USER' && fixture.customerSiteId) {
        await tx.customerSiteMember.create({ data: {
          membershipId: row.id, customerId: row.customerId, customerSiteId: fixture.customerSiteId,
          fullName: catalog.users.find((u: DemoUser) => u.email === fixture.email).fullName,
          status: 'ACTIVE',
        } });
      }
      await enqueueMembershipChanged(tx, row);
    });
    memberships++;
  }
  for (const fixture of DEMO_BRANCH_STAFF) {
    const userId = userIds.get(fixture.email);
    if (!userId) continue;
    if (
      !(await prisma.branchUserAssignment.findFirst({
        where: { tenantId, userId, isPrimary: true },
      }))
    )
      await prisma.branchUserAssignment.upsert({
        where: { branchId_userId: { branchId: fixture.branchId, userId } },
        create: {
          tenantId,
          branchId: fixture.branchId,
          userId,
          isPrimary: true,
        },
        update: { isPrimary: true },
      });
    branchStaff++;
  }
  return { memberships, branchStaff };
}
