import { config as loadEnv } from 'dotenv';
import { createHash } from 'node:crypto';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { createPrismaAdapter } from '@pbl6/service-kit/prisma';
import catalog from '../../../scripts/demo/catalog.cjs';
import receptionFixtures from '../../../scripts/demo/reception-fixtures.cjs';

loadEnv({ path: '.env', quiet: true });
loadEnv({ path: '../../.env', quiet: true });
if (process.env.NODE_ENV === 'production')
  throw new Error('Asset demo seed is disabled in production');
if (!process.env.ASSET_DATABASE_URL)
  throw new Error('ASSET_DATABASE_URL is required');
const { id, tenant } = catalog;
const today =
  process.env.DEMO_SEED_DATE ||
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );
const prisma = new PrismaClient({
  adapter: createPrismaAdapter(process.env.ASSET_DATABASE_URL),
});
const actorId = process.env.ASSET_SEED_ACTOR_ID;
if (!actorId)
  throw new Error(
    'Run pnpm demo:seed to seed equipment with an authenticated demo actor.',
  );
try {
  await prisma.$transaction(async (tx) => {
    for (const { manufacturerCode, categoryCode, ...row } of catalog.models) {
      const existing = await tx.equipmentModel.findUnique({
        where: { id: row.id },
        include: { manufacturerRef: true, categoryRef: true },
      });
      const manufacturer = await tx.equipmentManufacturer.upsert({
        where: {
          tenantId_code: { tenantId: tenant.id, code: manufacturerCode },
        },
        create: {
          tenantId: tenant.id,
          code: manufacturerCode,
          name: row.manufacturer,
        },
        update: {},
      });
      const category = await tx.equipmentCategory.upsert({
        where: { tenantId_code: { tenantId: tenant.id, code: categoryCode } },
        create: { tenantId: tenant.id, code: categoryCode, name: row.category },
        update: {},
      });
      const seedManufacturer =
        !existing?.manufacturerId ||
        (existing.manufacturerRef?.code.startsWith('LEGACY-') &&
          existing.manufacturerRef.legacyName === row.manufacturer);
      const seedCategory =
        !existing?.categoryId ||
        existing.categoryRef?.code === 'LEGACY-UNCLASSIFIED';
      await tx.equipmentModel.upsert({
        where: { id: row.id },
        create: {
          ...row,
          tenantId: tenant.id,
          manufacturerId: manufacturer.id,
          categoryId: category.id,
        },
        update: {
          ...(seedManufacturer ? { manufacturerId: manufacturer.id } : {}),
          ...(seedCategory
            ? { category: row.category, categoryId: category.id }
            : {}),
        },
      });
    }
    for (const [i, { warranty, ...row }] of catalog.equipment.entries()) {
      const reception = receptionFixtures.receptionFor(
        { ...row, warranty },
        today,
      );
      const existing = await tx.equipment.findUnique({
        where: { id: row.id },
        include: { registration: true },
      });
      if (existing && !existing.registration?.importedCommitment)
        throw new Error(
          'Demo equipment uses the old seed profile. Stop backend and use pnpm demo:reset on disposable demo databases to load complete reception lots; existing business progress has not been overwritten.',
        );
      await tx.equipment.upsert({
        where: { id: row.id },
        create: {
          ...row,
          tenantId: tenant.id,
          handoverDate: new Date(reception.handoverDate + 'T00:00:00Z'),
          installationDate: new Date(reception.handoverDate + 'T00:00:00Z'),
          commissionedDate: new Date(reception.handoverDate + 'T00:00:00Z'),
          purchaseDate: new Date(reception.purchaseDate + 'T00:00:00Z'),
        },
        update: {},
      });
      await tx.equipmentHistory.upsert({
        where: { id: id(1301 + i) },
        create: {
          id: id(1301 + i),
          tenantId: tenant.id,
          equipmentId: row.id,
          eventType: 'REGISTERED',
          description: 'Ghi nhận bàn giao thiết bị cho khách hàng.',
        },
        update: {},
      });
      if (warranty !== 'NONE')
        await tx.warranty.upsert({
          where: { id: id(1201 + i) },
          create: {
            id: id(1201 + i),
            tenantId: tenant.id,
            equipmentId: row.id,
            startDate: new Date(reception.warrantyStart + 'T00:00:00Z'),
            endDate: new Date(reception.warrantyEnd + 'T00:00:00Z'),
            warrantyType: 'SELLER_COMMITMENT',
            policySnapshot: {
              schema: 'seller-warranty.v1',
              status: 'YES',
              registrationId: receptionFixtures.fixtureId(`registration:${row.id}`),
              batchCode: reception.commitment.batchCode,
              policyCode: reception.commitment.policyCode,
              policyVersion: '1',
              terms: reception.commitment.warranty.snapshot,
              startDate: reception.warrantyStart,
              endDate: reception.warrantyEnd,
            },
            terms:
              'Bảo hành lỗi kỹ thuật do nhà sản xuất; không bao gồm hư hỏng do sử dụng sai.',
          },
          update: {},
        });
      const plan = catalog.plans.find((plan) => plan.equipmentId === row.id);
      const registrationId = receptionFixtures.fixtureId(
        `registration:${row.id}`,
      );
      await tx.equipmentRegistration.upsert({
        where: {
          tenantId_equipmentId: { tenantId: tenant.id, equipmentId: row.id },
        },
        create: {
          id: registrationId,
          tenantId: tenant.id,
          equipmentId: row.id,
          deliveryMethod: 'CUSTOMER_SITE',
          status: 'COMPLETED',
          createdWithEquipment: true,
          importedCommitment: reception.commitment,
          createActorId: actorId,
          createKey: receptionFixtures.fixtureId(`command:${row.id}`),
          createRequestHash: createHash('sha256')
            .update(
              JSON.stringify({
                equipmentId: row.id,
                commitment: reception.commitment,
              }),
            )
            .digest('hex'),
          updatedBy: actorId,
          submittedBy: actorId,
          completedBy: actorId,
          submittedAt: new Date(),
          completedAt: new Date(),
          warrantyDecision: warranty === 'NONE' ? 'NONE' : 'CREATE',
          ...(warranty === 'NONE'
            ? { warrantyReason: 'Lô mẫu xác nhận không kèm bảo hành.' }
            : {
                warrantyId: id(1201 + i),
                warrantyPayload: {
                  mode: 'CREATE',
                  startDate: reception.warrantyStart,
                  endDate: reception.warrantyEnd,
                  warrantyType: 'SELLER_COMMITMENT',
                },
              }),
          maintenanceDecision: plan ? 'UNCONFIRMED' : 'NONE',
          ...(plan
            ? {}
            : {
                maintenanceReason:
                  'Khách hàng không chọn gói bảo trì trong lô mẫu.',
              }),
        },
        update: {},
      });
    }
  });
  console.log(
    'Asset demo seed: 2 models, 6 equipment with complete reception lots, 5 warranties and explicit maintenance choices; existing progress preserved.',
  );
} finally {
  await prisma.$disconnect();
}
