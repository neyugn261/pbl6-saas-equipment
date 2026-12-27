import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { UpstreamUnavailableError } from '@pbl6/service-kit';
import type { Principal } from '@pbl6/auth';
import type { PrismaClient } from '../generated/prisma/client.js';
import type { ReferencesClient } from '../references/references.client';
import { sameUuid } from '../common/uuid';

export const DEMO_WO = {
  tenantId: '00000000-0000-4000-8000-000000000001',
  branchId: '00000000-0000-4000-8000-000000000301',
  technicianId: '00000000-0000-4000-8000-000000004001',
  employeeCode: 'KT001',
  skills: require('../../../../scripts/demo/catalog.cjs')
    .skills as ReadonlyArray<{ id: string; code: string; name: string }>,
} as const;

// Retry only transport failures on read-only lookups, before starting the transaction.
export async function readDemoReference<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof UpstreamUnavailableError)) throw error;
      const cause = error.cause instanceof Error ? error.cause : undefined;
      const reason = cause?.cause as NodeJS.ErrnoException | undefined;
      console.warn(`Demo lookup ${error.service} (${attempt}/3): ${reason?.code ?? cause?.name ?? 'transport error'}`);
      if (attempt >= 3) throw error;
      await delay(500 * attempt);
    }
  }
}

/** Development-only fixtures: references use authenticated APIs; writes stay in WO DB. */
export async function seedDemo(
  db: PrismaClient,
  refs: ReferencesClient,
  manager: Principal,
  technicianUserId: string,
  nodeEnv: string,
  fixture: {
    tenantId: string;
    branchId: string;
    technicianId: string;
    employeeCode: string;
    skills: typeof DEMO_WO.skills;
  } = DEMO_WO,
) {
  assert.ok(
    ['development', 'test'].includes(nodeEnv),
    'Demo seed is forbidden outside development/test',
  );
  assert.ok(
    sameUuid(manager.tenantId, fixture.tenantId) &&
      manager.userType === 'TENANT_STAFF' &&
      manager.permissions.has('technician:manage'),
    'Seed requires a DEMO staff account with technician:manage',
  );
  const [user, branch] = await Promise.all([
    readDemoReference(() => refs.user(technicianUserId, manager.accessToken)),
    readDemoReference(() => refs.branch(fixture.branchId, manager.accessToken)),
  ]);
  assert.ok(
    user &&
      sameUuid(user.id, technicianUserId) &&
      sameUuid(user.tenantId, fixture.tenantId) &&
      user.userType === 'TENANT_STAFF' &&
      user.roles.includes('TECHNICIAN') &&
      user.status === 'ACTIVE',
    'Seed requires the active DEMO Technician from Identity',
  );
  assert.ok(
    branch &&
      sameUuid(branch.id, fixture.branchId) &&
      branch.status === 'ACTIVE',
    'Seed requires the active DEMO HCM branch from Organization',
  );

  return db.$transaction(async (tx) => {
    const key = 'workorder-demo-seed:' + fixture.tenantId;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))::text`;
    const fixed = await tx.technician.findUnique({
      where: { id: fixture.technicianId },
    });
    if (fixed)
      assert.ok(
        sameUuid(fixed.tenantId, fixture.tenantId) &&
          sameUuid(fixed.userId, technicianUserId),
        'Reserved Technician ID is already in use',
      );
    const byUser = await tx.technician.findUnique({
      where: {
        tenantId_userId: {
          tenantId: fixture.tenantId,
          userId: technicianUserId,
        },
      },
    });
    const byCode = await tx.technician.findUnique({
      where: {
        tenantId_employeeCode: {
          tenantId: fixture.tenantId,
          employeeCode: fixture.employeeCode,
        },
      },
    });
    if (byCode)
      assert.ok(
        sameUuid(byCode.userId, technicianUserId),
        'Demo employee code belongs to another user',
      );
    // Adopt a profile already created by UI/smoke; never rebind it or reset status/branch/code.
    const technician =
      byUser ??
      (await tx.technician.create({
        data: {
          id: fixture.technicianId,
          tenantId: fixture.tenantId,
          userId: technicianUserId,
          branchId: fixture.branchId,
          employeeCode: fixture.employeeCode,
        },
      }));
    await tx.$queryRaw`SELECT id FROM technicians WHERE id = ${technician.id}::uuid FOR UPDATE`;
    const skillIds: string[] = [];
    for (const skillFixture of fixture.skills) {
      const reserved = await tx.skill.findUnique({
        where: { id: skillFixture.id },
      });
      if (reserved)
        assert.ok(
          sameUuid(reserved.tenantId, fixture.tenantId) &&
            reserved.code === skillFixture.code,
          'Reserved Skill ID is already in use',
        );
      const skill =
        (await tx.skill.findUnique({
          where: {
            tenantId_code: {
              tenantId: fixture.tenantId,
              code: skillFixture.code,
            },
          },
        })) ??
        (await tx.skill.create({
          data: { ...skillFixture, tenantId: fixture.tenantId },
        }));
      await tx.technicianSkill.upsert({
        where: {
          technicianId_skillId: {
            technicianId: technician.id,
            skillId: skill.id,
          },
        },
        create: {
          tenantId: fixture.tenantId,
          technicianId: technician.id,
          skillId: skill.id,
          level: 3,
        },
        update: {},
      });
      skillIds.push(skill.id);
    }
    return {
      technicianId: technician.id,
      employeeCode: technician.employeeCode,
      skillIds,
    };
  });
}
