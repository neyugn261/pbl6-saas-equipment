// Local MP only. Read Maintenance's own DB to avoid logging in on every boot.
// All writes go through the versioned package API.
const { Client } = require('pg');
const { DemoRuntime } = require('../../../scripts/demo/runtime.cjs');
const {
  isLegacy,
  syncPackages,
} = require('../../../scripts/demo/appliance-packages.cjs');
const known = require('../../../scripts/demo/legacy-package-fingerprints.json');
const catalog = require('../../../scripts/demo/catalog.cjs');
const { setTimeout: pause } = require('node:timers/promises');
async function sync(auto = false) {
  const runtime = new DemoRuntime();
  if (
    process.env.NODE_ENV !== 'development' ||
    process.env.DEMO_SYNC_PACKAGES === 'false'
  )
    return;
  const db = new Client({ connectionString: runtime.urls.maintenance });
  await db.connect();
  try {
    const { rows } = await db.query(
      'SELECT DISTINCT ON (code) code,body,status FROM maintenance_packages WHERE tenant_id=$1 AND code=ANY($2::text[]) ORDER BY code,revision DESC',
      [catalog.tenant.id, Object.keys(known)],
    );
    if (!rows.length) {
      console.log(
        '[packages] Chưa có dữ liệu MP. Dùng pnpm demo:seed khi đã dừng backend.',
      );
      return;
    }
    if (
      auto &&
      rows.length === Object.keys(known).length &&
      !rows.some((r) => r.status === 'ACTIVE' && isLegacy(r.code, r.body))
    )
      return;
  } finally {
    await db.end();
  }
  const port = Number(process.env.API_GATEWAY_PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error('Invalid gateway port');
  runtime.base = 'http://127.0.0.1:' + port;
  const maintenance = new URL(process.env.MAINTENANCE_SERVICE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(maintenance.hostname))
    throw Error('Local Maintenance required');
  if (auto) {
    const ready = async (url) =>
      fetch(url, { signal: AbortSignal.timeout(2500) })
        .then((r) => r.ok)
        .catch(() => false);
    const until = Date.now() + 150000;
    while (
      !(await ready(runtime.base + '/health')) ||
      !(await ready(maintenance.origin + '/health'))
    ) {
      if (Date.now() > until)
        throw Error('Backend chưa sẵn sàng. Chạy pnpm demo:sync:packages sau.');
      await pause(2000);
    }
  }
  const auth = await runtime.api('POST', '/api/identity/auth/login', null, {
    tenantCode: catalog.tenant.code,
    email: 'service.manager@demo.local',
    password: process.env.SEED_DEMO_PASSWORD,
  });
  try {
    if (auth.user?.tenantId !== catalog.tenant.id)
      throw Error('Expected local MP tenant');
    const result = await syncPackages(runtime, auth.accessToken);
    console.log('[packages]', result);
  } finally {
    await runtime
      .api(
        'POST',
        '/api/identity/auth/logout',
        null,
        { refreshToken: auth.refreshToken },
        [200, 204],
      )
      .catch(() => console.warn('[packages] Không đóng được phiên đồng bộ.'));
  }
}
module.exports = { sync };
if (require.main === module)
  sync().catch((e) => {
    console.error('[packages]', e.message);
    process.exitCode = 1;
  });
