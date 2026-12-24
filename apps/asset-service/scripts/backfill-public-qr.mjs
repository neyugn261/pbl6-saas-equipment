import { config } from 'dotenv';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

config({ path: fileURLToPath(new URL('../../../.env', import.meta.url)), quiet: true });

const platformToken = process.env.PUBLIC_QR_PLATFORM_TOKEN;
const organizationUrl = process.env.ORGANIZATION_SERVICE_URL;
const databaseUrl = process.env.ASSET_DATABASE_URL;
const apply = process.argv.includes('--apply');
if (!platformToken || !organizationUrl || !databaseUrl) {
  throw new Error('Set PUBLIC_QR_PLATFORM_TOKEN, ORGANIZATION_SERVICE_URL and ASSET_DATABASE_URL.');
}

const eligible = `
  FROM equipment_qr_codes qr
  JOIN equipments e ON e.tenant_id = qr.tenant_id AND e.id = qr.equipment_id
  WHERE qr.tenant_id = ANY($1::uuid[]) AND qr.revoked_at IS NULL
    AND NOT qr.public_enabled AND qr.public_equipment_version IS NULL
    AND e.status <> 'RETIRED' AND qr.token ~ '^[A-Za-z0-9_-]{43}$'`;

async function activeTenants() {
  const ids = new Set();
  const pageSize = 100;
  for (let page = 1; ; page++) {
    const url = new URL('tenants', organizationUrl.replace(/\/?$/, '/'));
    url.search = new URLSearchParams({ status: 'ACTIVE', page: String(page), pageSize: String(pageSize) });
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${platformToken}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Organization tenant lookup failed with HTTP ${response.status}.`);
    const data = await response.json();
    for (const tenant of data.items) {
      if (tenant.status === 'ACTIVE') ids.add(tenant.id);
    }
    if (data.items.length < pageSize || page * pageSize >= data.total) return [...ids];
  }
}

const tenants = await activeTenants();
const db = new pg.Client({ connectionString: databaseUrl });
await db.connect();
try {
  if (!apply) {
    const { rows } = await db.query(`SELECT count(*)::int AS count ${eligible}`, [tenants]);
    console.log(`QR eligible for default public lookup: ${rows[0].count}`);
  } else {
    const result = await db.query(`
      WITH candidates AS (SELECT qr.id, e.snapshot_version ${eligible}),
      enabled AS (
        UPDATE equipment_qr_codes qr
        SET public_enabled = true, public_equipment_version = candidates.snapshot_version
        FROM candidates
        WHERE qr.id = candidates.id AND qr.revoked_at IS NULL
          AND NOT qr.public_enabled AND qr.public_equipment_version IS NULL
        RETURNING qr.tenant_id, qr.equipment_id, qr.id
      )
      INSERT INTO equipment_history
        (tenant_id, equipment_id, event_type, reference_type, reference_id, actor_type, changes)
      SELECT tenant_id, equipment_id, 'PUBLIC_QR_ENABLED', 'QR_CODE', id, 'SYSTEM',
        '{"publicEnabled":{"before":false,"after":true}}'::jsonb
      FROM enabled`, [tenants]);
    console.log(`Default public lookup enabled on ${result.rowCount} issued QR codes.`);
  }
} finally {
  await db.end();
}
