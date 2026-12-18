import { config as loadEnv } from 'dotenv';
import { createPrismaAdapter } from '@pbl6/service-kit/prisma';
import { PrismaClient } from '../src/generated/prisma/client.js';

const { seedSubscriptionPlans } = require('./seed/subscription-plans.cjs') as {
  seedSubscriptionPlans: (
    db: Pick<PrismaClient, 'subscriptionPlan'>,
    nodeEnv?: string,
  ) => Promise<{ count: number }>;
};

loadEnv({ path: '.env', quiet: true });
loadEnv({ path: '../../.env', quiet: true });

async function main() {
  // Fail before opening a database connection in a deployed environment.
  if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') {
    throw new Error('Subscription demo catalogue is only available in development');
  }
  const url = process.env.ORGANIZATION_DATABASE_URL;
  if (!url) throw new Error('ORGANIZATION_DATABASE_URL is not set');
  const db = new PrismaClient({ adapter: createPrismaAdapter(url) });
  try {
    const result = await seedSubscriptionPlans(db);
    console.log(
      'Subscription demo catalogue: ' + result.count +
      ' missing plans created; existing prices, limits and active flags preserved.',
    );
  } finally {
    await db.$disconnect();
  }
}
main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Subscription catalogue seed failed');
  process.exitCode = 1;
});
