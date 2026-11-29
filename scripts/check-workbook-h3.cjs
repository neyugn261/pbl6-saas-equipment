// H3 verification: only dedicated owning-service test DBs and isolated test shadows.
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const { Client } = require('../apps/asset-service/node_modules/pg');
const { config } = require('../apps/asset-service/node_modules/dotenv');
config({ path: path.join(root, '.env'), quiet: true });
const { requireTestDatabaseUrl } = require('../packages/testing/dist');
(async () => {
  for (const service of ['asset', 'organization', 'maintenance']) {
    const prefix = service.toUpperCase();
    const key = `${prefix}_TEST_DATABASE_URL`;
    if (!process.env[key] && service === 'maintenance') {
      const url = new URL(requireTestDatabaseUrl('ASSET_TEST_DATABASE_URL'));
      url.pathname = '/maintenance_test_db';
      process.env[key] = url.href;
    }
    const test = new URL(requireTestDatabaseUrl(key));
    const shadow = new URL(test.href);
    shadow.pathname = `/${service}_h3_shadow_test_db`;
    const admin = new URL(test.href); admin.pathname = '/postgres';
    const client = new Client({ connectionString: admin.href, connectionTimeoutMillis: 5000 });
    try {
      await client.connect();
      for (const name of [test.pathname.slice(1), shadow.pathname.slice(1)]) {
        if (![`${service}_test_db`, `${service}_h3_shadow_test_db`].includes(name)) throw Error('Unsafe database');
        if (!(await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount) {
          await client.query(`CREATE DATABASE "${name}"`);
        }
      }
    } finally { await client.end(); }
    const cwd = path.join(root, 'apps', `${service}-service`);
    const env = { ...process.env, [`${prefix}_DATABASE_URL`]: test.href, [`${prefix}_SHADOW_DATABASE_URL`]: shadow.href };
    const prisma = (args) => execFileSync(process.execPath, [path.join(cwd, 'node_modules/prisma/build/index.js'), ...args], { cwd, env, stdio: 'inherit' });
    console.log(`VERIFY ${service}: ${test.pathname.slice(1)}; shadow ${shadow.pathname.slice(1)}`);
    prisma(['migrate', 'deploy']);
    prisma(['migrate', 'deploy']);
    prisma(['migrate', 'diff', '--from-migrations', 'prisma/migrations', '--to-schema', 'prisma/schema.prisma', '--exit-code']);
    prisma(['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code']);
    console.log(`PASS ${service}: migration x2, migration/schema drift, test DB/schema drift`);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
