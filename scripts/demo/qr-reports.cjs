// Run from repository root with node --env-file=.env scripts/demo/qr-reports.cjs
const { Client } = require('../../apps/asset-service/node_modules/pg');
const { createHash } = require('node:crypto');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const tenant = '00000000-0000-4000-8000-000000000001';
async function seed() {
  const [asset, org] = ['ASSET', 'ORGANIZATION'].map((key) => {
    const connectionString = process.env[key + '_DATABASE_URL'];
    const url = new URL(connectionString);
    if (
      !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/' + key.toLowerCase() + '_db'
    )
      throw Error('Local demo only');
    return new Client({ connectionString });
  });
  try {
    await Promise.all([asset.connect(), org.connect()]);
    const { rows } = await asset.query(
      `SELECT e.*,q.id AS qr,q.token FROM equipments e JOIN equipment_qr_codes q ON e.id=q.equipment_id AND e.tenant_id=q.tenant_id
 WHERE e.tenant_id=$1 AND e.asset_code IN ('SA-001','SA-002','MB-001') AND q.public_enabled AND q.revoked_at IS NULL AND e.snapshot_version=q.public_equipment_version AND e.status<>'RETIRED'`,
      [tenant],
    );
    await asset.query('BEGIN');
    for (const e of rows) {
      const site = (
        await org.query(
          'SELECT default_servicing_branch_id FROM customer_sites WHERE tenant_id=$1 AND id=$2 AND customer_id=$3 AND status=$4',
          [tenant, e.customer_site_id, e.customer_id, 'ACTIVE'],
        )
      ).rows[0];
      const branch =
        site &&
        (e.service_branch_id ||
          site.default_servicing_branch_id ||
          e.sold_branch_id);
      if (!branch) continue;
      await asset.query(
        'UPDATE equipment_qr_codes SET public_branch_id=$1 WHERE id=$2 AND public_branch_id IS NULL',
        [branch, e.qr],
      );
      const [type, n] =
        e.asset_code === 'SA-001'
          ? ['Không làm lạnh', 4]
          : e.asset_code === 'SA-002'
            ? ['Tiếng ồn bất thường', 12]
            : ['Có khói hoặc rò điện', 1];
      const key = hash('demo-qr-v1' + e.id);
      await asset.query(
        `INSERT INTO public_qr_inquiries(tenant_id,equipment_id,customer_id,customer_site_id,branch_id,issue_type,token_hash,request_hash,contact_name,contact_phone,description,created_at)
   SELECT $1,$2,$7,$8,$3,$4,$5,$5,'Khách demo 01','0900000000',$6,now()-interval '20 minutes'
   WHERE NOT EXISTS(SELECT 1 FROM public_qr_inquiries WHERE equipment_id=$2 AND issue_type=$4::varchar AND status='NEW') ON CONFLICT DO NOTHING`,
        [
          tenant,
          e.id,
          branch,
          type,
          key,
          'Demo · ' + type + ' khi máy đang chạy.',e.customer_id,e.customer_site_id,
        ],
      );
      const group = (
        await asset.query(
          'SELECT id,created_at FROM public_qr_inquiries WHERE token_hash=$1 AND status=$2',
          [key, 'NEW'],
        )
      ).rows[0];
      if (!group) continue;
      for (let i = 1; i < n; i++)
        await asset.query(
          `INSERT INTO public_qr_reports(inquiry_id,token_hash,request_hash,contact_name,contact_phone,description,created_at)
   VALUES($1,$2,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
          [
            group.id,
            hash(key + i),
            'Khách demo ' + (i + 1),
            '09000000' + String(i).padStart(2, '0'),
            'Demo · ' + type + ' vẫn tiếp diễn sau vài phút.',
            new Date(+group.created_at + i * 60000),
          ],
        );
      console.log(
        e.asset_code,
        branch,
        n,
        new URL('/portal/qr/' + e.token, process.env.ASSET_QR_PORTAL_BASE_URL)
          .href,
      );
    }
    await asset.query('COMMIT');
  } finally {
    await Promise.all([org.end(), asset.end()]);
  }
}
seed().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
