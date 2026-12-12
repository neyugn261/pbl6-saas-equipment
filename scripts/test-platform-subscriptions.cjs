/** Real PostgreSQL invariants. Only dedicated *_test databases are accepted. */
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');
const root = resolve(__dirname, '..'), service = resolve(root, 'apps/organization-service');
const req = createRequire(resolve(service, 'package.json'));
const target = process.env.PLATFORM_ORGANIZATION_TEST_DATABASE_URL;
if (!target || !new URL(target).pathname.endsWith('_test')) throw new Error('Set PLATFORM_ORGANIZATION_TEST_DATABASE_URL to a dedicated *_test database');
if (process.env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(new URL(target).hostname))
  throw new Error('Platform database checks require a local test environment');
execFileSync(process.execPath, [req.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
  cwd: service, env: { ...process.env, ORGANIZATION_DATABASE_URL: target }, stdio: 'inherit',
});
req('tsx/cjs');
const { PrismaClient } = req('./src/generated/prisma/client.ts');
const { createPrismaAdapter } = req('@pbl6/service-kit/prisma');
const { TenantContractsService } = req('./src/tenants/tenant-contracts.service.ts');
const { SubscriptionsService } = req('./src/tenants/subscriptions.service.ts');
const db = new PrismaClient({ adapter: createPrismaAdapter(target) });
const db2 = new PrismaClient({ adapter: createPrismaAdapter(target) });
const identityRequire = createRequire(resolve(root, 'apps/identity-service/package.json'));
const actor = randomUUID(), suffix = randomUUID().slice(0, 8);
const tenants = { get: id => db.tenant.findUniqueOrThrow({ where: { id } }) };
const subscriptions = new SubscriptionsService(db);
const contracts = new TenantContractsService(db, tenants, subscriptions);
const competing = new TenantContractsService(db2, tenants, new SubscriptionsService(db2));
async function main() {
  const tenant = await db.tenant.create({ data: { code: `PA-${suffix}`, name: 'Platform V3 isolated test' } });
  const plan = await subscriptions.savePlan({ code: `P-${suffix}`, name: 'Standard test', monthlyPrice: 1499000,
    equipmentLimit: 3000, userLimit: 50, branchLimit: 5, active: true }, actor);
  const input = { number: 'V3', platformRepresentative: 'Servio', vendorRepresentative: 'Vendor', signedOn: '2026-12-11',
    startsOn: '2027-01-01', endsOn: '2027-12-31', plan: plan.code, planId: plan.id, months: 12, discountBps: 1000, scope: 'Core services' };
  const attempts = await Promise.allSettled([
    contracts.create(tenant.id, input, actor), competing.create(tenant.id, { ...input, number: 'COMPETING' }, actor),
  ]);
  assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1, 'only one overlapping primary succeeds');
  const first = attempts.find(r => r.status === 'fulfilled').value;
  const p = await db.subscriptionPeriod.findUniqueOrThrow({ where: { sourceRevisionId: first.id } });
  assert.equal(Number(p.total), 16189200); assert.equal(Number(p.mrr), 1349100);
  await subscriptions.savePlan({ ...plan, monthlyPrice: 2999000, equipmentLimit: 10000, version: 1 }, actor, plan.id);
  assert.equal((await db.subscriptionPeriod.findUniqueOrThrow({ where: { id: p.id } })).monthlyPrice, 1499000, 'signed snapshot is immutable');
  const renewal = { ...input, startsOn: '2028-01-01', endsOn: '2028-12-31', reason: 'Early renewal' };
  const racedRenewals = await Promise.allSettled([contracts.renew(tenant.id, first.id, renewal, actor), competing.renew(tenant.id, first.id, renewal, actor)]);
  assert.equal(racedRenewals.filter(r => r.status === 'fulfilled').length, 1, 'stale legal revision cannot renew twice');
  assert.equal(await db.subscriptionPeriod.count({ where: { tenantId: tenant.id } }), 2, 'adjacent periods allowed');
  const latest = racedRenewals.find(r => r.status === 'fulfilled').value;
  const finalRace = await Promise.allSettled([
    contracts.terminate(tenant.id, latest.id, 'End agreement', actor),
    competing.renew(tenant.id, latest.id, { ...input, startsOn: '2029-01-01', endsOn: '2029-12-31', reason: 'Concurrent renewal' }, actor),
  ]);
  assert.equal(finalRace.filter(r => r.status === 'fulfilled').length, 1, 'termination vs renewal is serialized');
  const failedAudits = await db.platformAudit.count({ where: { tenantId: tenant.id, action: 'CONTRACT_CREATED' } });
  assert.equal(failedAudits, 1, 'rolled back overlap does not leave success audit');
  await assert.rejects(contracts.create(tenant.id, { ...input, number: 'BAD-END', endsOn: '2027-12-30' }, actor));
  assert.equal(await db.tenantContract.count({ where: { tenantId: tenant.id, number: 'BAD-END' } }), 0, 'period error rolls back legal revision');
  const second = await db.tenant.create({ data: { code: `CLOCK-${suffix}`, name: 'Clock test' } });
  const current = await contracts.create(second.id, { ...input, monthlyPrice: 1499000, startsOn: '2026-01-01', endsOn: '2026-12-31', discountBps: 0 }, actor);
  await contracts.renew(second.id, current.id, { ...input, monthlyPrice: 2999000, startsOn: '2027-01-01', endsOn: '2027-12-31', reason: 'Signed early', discountBps: 0 }, actor);
  const before = await subscriptions.tenantTerms(second.id, new Date('2026-12-31T16:59:59.999Z'));
  const after = await subscriptions.tenantTerms(second.id, new Date('2026-12-31T17:00:00Z'));
  assert.equal(before.current.monthlyPrice, 1499000, 'early renewal must preserve the current snapshot');
  assert.equal(after.current.monthlyPrice, 2999000);
  assert.notEqual(before.current.id, after.current.id, 'Vietnam midnight switches exactly to the next period');
  const notices = await contracts.list({ status: 'EXPIRING', page: 1, pageSize: 100 }, second.id);
  assert.equal(notices.total, 0, 'signed adjacent renewal removes renewal attention');
  const legacyTenant = await db.tenant.create({ data: { code: `LEGACY-${suffix}`, name: 'Legacy confirmation test' } });
  const legacy = await contracts.create(legacyTenant.id, { ...input, planId: undefined, months: undefined, discountBps: undefined }, actor);
  assert.equal((await subscriptions.tenantTerms(legacyTenant.id)).state, 'MISSING_TERMS');
  await subscriptions.confirmLegacy(legacyTenant.id, legacy.id, { ...input, primary: false, reason: 'Verified original agreement' }, actor);
  const period = await db.subscriptionPeriod.findUniqueOrThrow({ where: { sourceRevisionId: legacy.id } });
  await subscriptions.makePrimary(legacyTenant.id, period.id, 'Confirmed main subscription', actor);
  assert.equal((await db.subscriptionPeriod.findUniqueOrThrow({ where: { id: period.id } })).primary, true);
  await assert.rejects(subscriptions.confirmLegacy(legacyTenant.id, legacy.id, { ...input, reason: 'Do not overwrite' }, actor));
  const nonPrimary = await contracts.create(legacyTenant.id, { ...input, number: 'OVERLAPPING-NONPRIMARY', primary: false }, actor);
  const nonPrimaryPeriod = await db.subscriptionPeriod.findUniqueOrThrow({ where: { sourceRevisionId: nonPrimary.id } });
  await assert.rejects(subscriptions.makePrimary(legacyTenant.id, nonPrimaryPeriod.id, 'Must reject overlap', actor));
  await auditPagination();
  await legacyMigration();
  console.log('PASS PostgreSQL: primary overlap, adjacent periods, exact money, immutable snapshot, renewal race, terminate/renew race, audit rollback.');
}
async function legacyMigration() {
  const { Client } = req('pg'), { readFileSync, readdirSync } = require('node:fs');
  const adminUrl = new URL(target); adminUrl.pathname = '/postgres';
  const admin = new Client({ connectionString: adminUrl.href }); await admin.connect();
  const name = `servio_pa_legacy_${randomUUID().replaceAll('-', '')}_test`;
  assert.match(name, /^servio_pa_legacy_[a-f0-9]+_test$/);
  const url = new URL(target); url.pathname = '/' + name;
  let connection;
  try {
    await admin.query(`CREATE DATABASE "${name}"`);
    connection = new Client({ connectionString: url.href }); await connection.connect();
    const directory = resolve(service, 'prisma/migrations');
    const migrations = readdirSync(directory).filter(n => n !== 'migration_lock.toml').sort();
    for (const migration of migrations.filter(n => n < '20261211150000_platform_subscriptions'))
      await connection.query(readFileSync(resolve(directory, migration, 'migration.sql'), 'utf8'));
    const tenantId = randomUUID(), id = randomUUID(), attachment = Buffer.from('%PDF-1.4 legacy contents');
    await connection.query('INSERT INTO tenants(id,code,name) VALUES($1,$2,$3)', [tenantId, 'LEGACY', 'Legacy vendor']);
    await connection.query(`INSERT INTO tenant_contracts(id,tenant_id,number,platform_representative,vendor_representative,signed_on,starts_on,ends_on,plan,scope,recorded_by)
      VALUES($1,$2,'LEGACY-1','Servio','Vendor','2026-01-01','2026-01-01','2026-12-31','CUSTOM-LEGACY','Original legal terms',$3)`, [id, tenantId, actor]);
    await connection.query('INSERT INTO tenant_contract_attachments(contract_id,name,content) VALUES($1,$2,$3)', [id, 'old.pdf', attachment]);
    await connection.query(readFileSync(resolve(directory, '20261211150000_platform_subscriptions/migration.sql'), 'utf8'));
    const legal = (await connection.query('SELECT plan,scope FROM tenant_contracts WHERE id=$1', [id])).rows[0];
    assert.equal(legal.plan, 'CUSTOM-LEGACY'); assert.equal(legal.scope, 'Original legal terms');
    assert.deepEqual((await connection.query('SELECT content FROM tenant_contract_attachments WHERE contract_id=$1', [id])).rows[0].content, attachment);
    assert.equal(Number((await connection.query('SELECT count(*) AS n FROM subscription_periods')).rows[0].n), 0, 'migration must not invent price/primary');
    console.log('PASS legacy migration: original legal data and PDF preserved; no price, quota or primary inferred.');
  } finally {
    await connection?.end();
    // Only the exact temporary database created by this invocation is removed.
    await admin.query(`DROP DATABASE IF EXISTS "${name}"`); await admin.end();
  }
}
async function auditPagination() {
  const identityUrl = new URL(process.env.IDENTITY_DATABASE_URL); identityUrl.pathname = '/servio_platform_identity_test';
  if (!['localhost', '127.0.0.1', '[::1]'].includes(identityUrl.hostname)) throw new Error('Identity audit checks require a local test database');
  execFileSync(process.execPath, [identityRequire.resolve('prisma/build/index.js'), 'migrate', 'deploy'], {
    cwd: resolve(root, 'apps/identity-service'), env: { ...process.env, IDENTITY_DATABASE_URL: identityUrl.href }, stdio: 'inherit',
  });
  const { PrismaClient: IdentityDb } = identityRequire('./src/generated/prisma/client.ts');
  const identityDb = new IdentityDb({ adapter: createPrismaAdapter(identityUrl.href) });
  const { PlatformAuditController } = identityRequire('./dist/users/platform-audit.controller.js');
  const reader = new PlatformAuditController(identityDb);
  const { createServer } = require('node:http');
  const server = createServer(async (request, response) => {
    try {
      const q = Object.fromEntries(new URL(request.url, 'http://localhost').searchParams); q.pageSize = Number(q.pageSize || 20);
      response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(await reader.read(q)));
    } catch (e) { response.statusCode = 500; response.end('{}'); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const tenantId = randomUUID(), occurredAt = new Date('2026-12-10T09:00:00.123Z');
    for (let i = 0; i < 23; i++) {
      // Deliberately equal timestamp AND local ID across the two services.
      const data = { id: randomUUID(), actorId: actor, tenantId, occurredAt, action: 'TEST_ACTION', targetType: 'TENANT', targetId: tenantId };
      await db.platformAudit.create({ data }); await identityDb.platformAudit.create({ data });
    }
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const service = new SubscriptionsService(db, { get: () => baseUrl });
    const seen = new Set(); let cursor;
    do {
      const page = await service.combinedAudit({ tenantId, pageSize: 7, cursor }, 'test-forwarded-token');
      assert.equal(page.incomplete, false);
      for (const row of page.items) { const key = `${row.source}:${row.id}`; assert.ok(!seen.has(key), 'cursor does not duplicate'); seen.add(key); }
      cursor = page.nextCursor;
    } while (cursor);
    assert.equal(seen.size, 46, 'all equal-time records from both sources are returned');
    const first = await service.combinedAudit({ tenantId, pageSize: 7 }, 'test');
    await assert.rejects(service.combinedAudit({ tenantId, action: 'CHANGED', pageSize: 7, cursor: first.nextCursor }, 'test'));
    await new Promise(r => server.close(r));
    const partial = await service.combinedAudit({ tenantId, pageSize: 7 }, 'test');
    assert.equal(partial.incomplete, true); assert.equal(partial.nextCursor, null);
    console.log('PASS PostgreSQL audit: same timestamp/local ID across services, full cursor traversal, filter reset, source failure without cursor advance.');
  } finally { if (server.listening) await new Promise(r => server.close(r)); await identityDb.$disconnect(); }
}
main().finally(async () => { await db.$disconnect(); await db2.$disconnect(); }).catch(error => { console.error(error.message); process.exitCode = 1; });
