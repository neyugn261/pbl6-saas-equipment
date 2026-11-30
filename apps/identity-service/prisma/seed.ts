/**
 * Seed entry point, run by `prisma db seed` (see prisma.config.ts).
 *
 *   pnpm db:seed       permission catalog (approved, idempotent)
 *   pnpm db:seed:dev   + demo tenant and demo accounts (refuses in production)
 */
import { config as loadEnv } from 'dotenv';
import { PrismaClient } from '../src/generated/prisma/client.js';
import { createPrismaAdapter } from '@pbl6/service-kit/prisma';
import { CATALOG_STATUS } from '@pbl6/auth';
import { seedDevData, DEMO_TENANT } from './seed/seed-dev-data';
import { seedPermissions } from './seed/seed-permissions';

loadEnv({ path: '.env', quiet: true });
loadEnv({ path: '../../.env', quiet: true });

async function main(): Promise<void> {
  const url = process.env.IDENTITY_DATABASE_URL;
  if (!url) {
    throw new Error('IDENTITY_DATABASE_URL is not set');
  }
  const withDevData = process.argv.includes('--dev');
  if (withDevData && process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed demo accounts when NODE_ENV=production');
  }
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (withDevData && (!demoPassword || demoPassword.length < 8)) {
    throw new Error(
      'SEED_DEMO_PASSWORD (at least 8 characters) is required for --dev',
    );
  }

  const prisma = new PrismaClient({ adapter: createPrismaAdapter(url) });
  try {
    await seedPermissions(prisma);
    console.log(
      `Seeded permission catalog (${CATALOG_STATUS}).`,
    );
    if (withDevData) {
      await seedDevData(prisma, demoPassword!, process.argv.includes('--staff-invitations'));
      console.log(`Seeded tenant ${DEMO_TENANT.code} and development accounts.`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
