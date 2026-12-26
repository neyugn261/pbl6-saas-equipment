// Read-only acceptance checks for the initial BK dataset, before interactive use.
const assert = require("node:assert/strict");
const { req, targets } = require("../runtime.cjs");
const data = require("./data.json");
req("identity")("dotenv").config({ quiet: true });
const urls = targets(process.env);
async function check(service, verify) {
  const db = new (req("identity")("pg").Client)({
    connectionString: urls[service],
  });
  await db.connect();
  try {
    await db.query("begin read only");
    const query = async (sql, ...args) => (await db.query(sql, args)).rows;
    await verify(query);
    console.log(service, "OK");
  } finally {
    await db.end();
  }
}
async function verify() {
  let tenant, models;
  await check("organization", async (query) => {
    const [bk] = await query(
      "select id from tenants where code='BK' and name='Điện lạnh Bảo Khương'",
    );
    tenant = bk.id;
    for (const [table, count] of Object.entries({
      branches: 2,
      customers: 4,
      customer_sites: 8,
      customer_user_memberships: 20,
      branch_user_assignments: 8,
    })) {
      assert.equal(
        (await query("select id from " + table + " where tenant_id=$1", tenant))
          .length,
        count,
        table,
      );
    }
  });
  await check("identity", async (query) => {
    const users = await query(
      "select u.email,r.code,u.tenant_id from users u join user_roles ur on ur.user_id=u.id join roles r on r.id=ur.role_id where u.status=$1 and u.email=any($2)",
      "ACTIVE",
      data["Tài khoản"].map((x) => x[1]),
    );
    for (const [, email, role] of data["Tài khoản"])
      assert(
        users.some(
          (x) =>
            x.email === email &&
            x.code === role &&
            x.tenant_id === (role === "PLATFORM_ADMIN" ? null : tenant),
        ),
        email,
      );
  });
  await check("asset", async (query) => {
    models = new Map(
      (
        await query(
          "select m.model_code,m.id from equipment_models m join catalogue_warranties w on w.model_id=m.id where m.tenant_id=$1 and w.is_current",
          tenant,
        )
      ).map((x) => [x.model_code, x.id]),
    );
    assert.equal(models.size, 10);
    const machines = await query(
      "select e.asset_code,e.serial_number,e.model_id,r.status,q.id as qr,w.id as warranty from equipments e join equipment_registrations r on r.equipment_id=e.id left join equipment_qr_codes q on q.equipment_id=e.id and q.revoked_at is null left join warranties w on w.equipment_id=e.id where e.tenant_id=$1",
      tenant,
    );
    assert.equal(machines.length, 40);
    for (const [code, serial, , model, , , status] of data["Thiết bị"]) {
      const m = machines.find((x) => x.asset_code === code);
      assert.equal(m.serial_number, serial);
      assert.equal(m.model_id, models.get(model));
      assert.equal(m.status, status === "DELIVERED" ? "COMPLETED" : "DRAFT");
      assert.equal(Boolean(m.qr), status === "DELIVERED");
      assert.equal(Boolean(m.warranty), status === "DELIVERED");
    }
  });
  await check("inventory", async (query) => {
    const stocks = await query(
      "select p.sku,p.compatible_models,w.code,s.quantity from stocks s join parts p on p.id=s.part_id join warehouses w on w.id=s.warehouse_id where s.tenant_id=$1",
      tenant,
    );
    assert.equal(stocks.length, 60);
    for (const row of data["Kho linh kiện"])
      for (const [i, code] of ["BK-DN", "BK-HCM"].entries()) {
        const item = stocks.find((x) => x.sku === row[0] && x.code === code);
        assert.deepEqual(item.compatible_models, [models.get(row[4])]);
        assert.equal(Number(item.quantity), row[10 + i], row[0]);
      }
  });
  await check("maintenance", async (query) => {
    const plans = await query(
      "select equipment_id,jsonb_array_length(checklist) as steps from maintenance_plans where tenant_id=$1",
      tenant,
    );
    assert.equal(plans.length, 44);
    for (const equipment of new Set(plans.map((x) => x.equipment_id)))
      assert.deepEqual(
        plans
          .filter((x) => x.equipment_id === equipment)
          .map((x) => x.steps)
          .sort(),
        [3, 6],
      );
  });
  await check("service-request", async (query) => {
    const issues = await query(
      "select i.report_code,i.status,i.site_review,s.status as request from customer_issue_reports i left join service_requests s on s.id=i.service_request_id and s.tenant_id=i.tenant_id and s.equipment_id=i.equipment_id where i.tenant_id=$1",
      tenant,
    );
    assert.equal(issues.length, 24);
    for (const [code, , , expected] of data["Báo lỗi"]) {
      const x = issues.find((row) => row.report_code === code);
      const actual = x.request
        ? ["REJECTED", "CLOSED"].includes(x.request)
          ? x.request + "_SR"
          : x.request
        : x.status === "CLOSED_INTERNAL" && x.site_review === "ESCALATED"
          ? "INTERNAL"
          : x.site_review;
      assert.equal(actual, expected, code);
    }
  });
  await check("workorder", async (query) => {
    assert.equal(
      (await query("select id from technicians where tenant_id=$1", tenant))
        .length,
      4,
    );
    assert.equal(
      (await query("select id from service_reports where tenant_id=$1", tenant))
        .length,
      22,
    );
  });
  await check("notification", async (query) => {
    assert.equal(
      (
        await query(
          "select user_id from recipient_snapshots where tenant_id=$1",
          tenant,
        )
      ).length,
      29,
    );
    assert.equal(
      (
        await query(
          "select status from pending_notification_events where tenant_id=$1 and status<>'RESOLVED'",
          tenant,
        )
      ).length,
      0,
    );
  });
}
verify().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
