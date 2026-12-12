// Idempotent development fixture. It validates Asset via the real authenticated
// API and writes only Maintenance's database through its repository.
const assert = require('node:assert/strict');
require('dotenv').config({ path: '../../.env', quiet: true });
const { NestFactory } = require('@nestjs/core');
const { AccessTokenVerifier } = require('@pbl6/auth');
assert.ok(
  ['development', 'test'].includes(process.env.NODE_ENV ?? 'development'),
  'Development seed is forbidden in production',
);
process.env.RABBITMQ_URL = '';
process.env.MAINTENANCE_SCHEDULER_ENABLED = 'false';
const { AppModule } = require('../dist/app.module');
const { PlansRepository } = require('../dist/plans/plans.repository');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { ASSET_CLIENT } = require('../dist/asset/asset.client');
const { vietnamToday } = require('../dist/common/calendar');
const catalog = require('../../../scripts/demo/catalog.cjs');
const {
  receptionFor,
  fixtureId,
} = require('../../../scripts/demo/reception-fixtures.cjs');
async function main() {
  let token = process.env.MAINTENANCE_SEED_ACCESS_TOKEN;
  if (!token) {
    assert.ok(
      process.env.IDENTITY_SERVICE_URL && process.env.SEED_DEMO_PASSWORD,
      'Identity URL and demo password are required',
    );
    const response = await fetch(
      process.env.IDENTITY_SERVICE_URL.replace(/\/$/, '') + '/auth/login',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          tenantCode: catalog.tenant.code,
          email: 'service.manager@demo.local',
          password: process.env.SEED_DEMO_PASSWORD,
        }),
      },
    );
    assert.equal(response.status, 200, 'Demo manager login failed');
    token = (await response.json()).accessToken;
  }
  const principal = new AccessTokenVerifier({
    secret: process.env.JWT_ACCESS_SECRET,
    issuer: process.env.JWT_ISSUER ?? 'pbl6-identity',
    audience: process.env.JWT_AUDIENCE ?? 'pbl6',
  }).verify(token);
  assert.ok(
    principal.tenantId &&
      principal.userType === 'TENANT_STAFF' &&
      principal.permissions.has('maintenance:manage'),
    'Seed requires a Maintenance manager',
  );
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn'],
  });
  try {
    const db = app.get(PrismaService);
    const fixtures = process.env.MAINTENANCE_SEED_EQUIPMENT_ID
      ? [
          {
            ...catalog.plans[0],
            equipmentId: process.env.MAINTENANCE_SEED_EQUIPMENT_ID,
            ...(process.env.MAINTENANCE_SEED_PLAN_ID
              ? { id: process.env.MAINTENANCE_SEED_PLAN_ID }
              : {}),
          },
        ]
      : catalog.plans;
    for (const fixture of fixtures) {
      const existing = await db.maintenancePlan.findUnique({
        where: { id: fixture.id },
      });
      if (existing) {
        assert.equal(
          existing.tenantId,
          principal.tenantId,
          'Reserved Plan belongs to another tenant',
        );
        console.log(
          'Maintenance demo Plan already exists; schedule and Tasks preserved',
        );
        continue;
      }
      const equipment = await app
        .get(ASSET_CLIENT)
        .equipment(fixture.equipmentId, principal);
      assert.ok(
        equipment && equipment.status !== 'RETIRED',
        'Seed Equipment is missing or retired',
      );
      const baseFixture = catalog.equipment.find(
        (row) => row.id === fixture.equipmentId,
      );
      const reception = baseFixture
        ? receptionFor(
            baseFixture,
            process.env.DEMO_SEED_DATE || vietnamToday(),
          )
        : null;
      await db.$transaction(async (tx) => {
        const createdPlan = await app.get(PlansRepository).create(
          principal.tenantId,
          {
            equipmentId: fixture.equipmentId,
            name: fixture.name,
            frequencyUnit: 'MONTH',
            frequencyValue: 3,
            nextDueDate:
              reception?.fixedDates[0] ||
              process.env.DEMO_SEED_DATE ||
              vietnamToday(),
          },
          equipment,
          fixture.id,
          principal.userId,
          principal.roles,
          tx,
        );
        if (reception?.selected) {
          const registrationId = fixtureId(
            `registration:${fixture.equipmentId}`,
          );
          const commitment = await tx.maintenanceCommitment.upsert({
            where: {
              tenantId_registrationId: {
                tenantId: principal.tenantId,
                registrationId,
              },
            },
            create: {
              tenantId: principal.tenantId,
              registrationId,
              equipmentId: equipment.id,
              customerId: equipment.customerId,
              customerSiteId: equipment.customerSiteId,
              branchId: catalog.branches.find(
                (row) => row.code === fixture.branch,
              ).id,
              maintenanceStatus: 'YES',
              planningStatus: 'ACTIVE',
              handoverCompleted: true,
              handoverDate: new Date(reception.handoverDate + 'T00:00:00Z'),
              maintenanceCount: 4,
              fixedDates: reception.fixedDates,
              sourceSnapshot: {
                schema: 'seller-intake.v1',
                terms: reception.commitment,
                assetCode: baseFixture.assetCode,
                serialNumber: baseFixture.serialNumber,
                name: fixture.name,
                model: catalog.models.find(
                  (row) => row.id === baseFixture.modelId,
                ).name,
                warranty: {
                  status: reception.commitment.warranty.status,
                  endDate: reception.warrantyEnd,
                },
                maintenance: {
                  status: 'YES',
                  count: 4,
                  fixedDates: reception.fixedDates,
                  terms: reception.commitment.maintenance.snapshot,
                },
              },
              scheduleLocked: true,
            },
            update: {},
          });
          await tx.maintenancePlan.update({
            where: { id: createdPlan.id },
            data: {
              scheduleMode: 'FIXED_DATES',
              fixedDates: reception.fixedDates,
              maxOccurrences: reception.fixedDates.length,
              termMode: 'COMMITMENT',
              endDate: new Date(
                reception.commitment.maintenance.snapshot.endDate +
                  'T00:00:00Z',
              ),
              checklist: reception.selected.body.plans[0].checklist,
              branchId: catalog.branches.find(
                (row) => row.code === fixture.branch,
              ).id,
              commitmentId: commitment.id,
            },
          });
        }
        const revision = await tx.modelMaintenanceRevision.findFirst({
          where: {
            tenantId: principal.tenantId,
            modelId: equipment.modelId,
            isDefault: true,
            status: 'PUBLISHED',
          },
        });
        if (!reception?.selected && revision?.body?.rules?.[0]?.checklist) {
          await tx.maintenancePlan.update({
            where: { id: createdPlan.id },
            data: {
              policyVersionId: revision.id,
              checklist: revision.body.rules[0].checklist,
            },
          });
        }
      });
      console.log(
        'Seeded Maintenance Plan ' +
          fixture.id +
          '; first due date is today in Vietnam',
      );
    }
  } finally {
    await app.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
