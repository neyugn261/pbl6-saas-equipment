const test = require('node:test');
const assert = require('node:assert/strict');
const { seedSubscriptionPlans } = require('../../apps/organization-service/prisma/seed/subscription-plans.cjs');
const plans = require('./subscription-plans.json');

function database(initial = []) {
  const rows = new Map(initial.map(row => [row.code, { ...row }]));
  let calls = 0;
  return {
    rows,
    get calls() { return calls; },
    subscriptionPlan: {
      async createMany({ data, skipDuplicates }) {
        calls++;
        assert.equal(skipDuplicates, true);
        let count = 0;
        for (const row of data) if (!rows.has(row.code)) {
          rows.set(row.code, { ...row }); count++;
        }
        return { count };
      },
    },
  };
}

test('fresh development database gets all public demo packages, repeating does not duplicate', async () => {
  const db = database();
  assert.equal((await seedSubscriptionPlans(db, 'development')).count, 3);
  assert.deepEqual([...db.rows.keys()], ['BASIC', 'STANDARD', 'PREMIUM']);
  assert.ok([...db.rows.values()].every(row => row.active && row.description.includes('minh họa')));
  assert.equal((await seedSubscriptionPlans(db, 'development')).count, 0);
  assert.equal(db.rows.size, 3);
});

test('existing edited and withdrawn packages keep their prices, limits and status; only missing codes are inserted', async () => {
  const modified = { ...plans[0], active: false, monthlyPrice: 123456, equipmentLimit: 71, name: 'My package' };
  const custom = { code: 'CUSTOM', active: true, monthlyPrice: 100 };
  const db = database([modified, custom]);
  assert.equal((await seedSubscriptionPlans(db, 'development')).count, 2);
  assert.deepEqual(db.rows.get('BASIC'), modified);
  assert.deepEqual(db.rows.get('CUSTOM'), custom);
  assert.equal(db.rows.size, 4);
  assert.equal((await seedSubscriptionPlans(db, 'development')).count, 0);
});

test('production, staging and test environments cannot write illustrative prices', async () => {
  const db = database();
  for (const env of ['production', 'staging', 'test']) {
    await assert.rejects(seedSubscriptionPlans(db, env), /outside development/);
  }
  assert.equal(db.calls, 0);
});

test('database failure propagates to stop dev startup instead of silently serving an empty catalogue', async () => {
  await assert.rejects(seedSubscriptionPlans({
    subscriptionPlan: { async createMany() { throw new Error('Database unavailable'); } },
  }, 'development'), /Database unavailable/);
});
