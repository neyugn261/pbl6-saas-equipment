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
  const strict = process.argv.includes("--strict");
  const advanced = [];
  const { receipts, forward, direct } = data["Quản lý cơ sở"];
  const sites = new Map(),
    usersByEmail = new Map(),
    equipment = new Map();
  function actor(role, scope) {
    const account = data["Tài khoản"].find(
      (x) => x[2] === role && x[3] === scope,
    );
    return usersByEmail.get(account[1]);
  }
  await check("organization", async (query) => {
    const [bk] = await query(
      "select id from tenants where code='BK' and name='Điện lạnh Bảo Khương'",
    );
    tenant = bk.id;
    for (const row of await query(
      "select id,code,default_servicing_branch_id as branch from customer_sites where tenant_id=$1",
      tenant,
    ))
      sites.set(row.code, row);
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
      "select u.id,u.email,r.code,u.tenant_id from users u join user_roles ur on ur.user_id=u.id join roles r on r.id=ur.role_id where u.status=$1 and u.email=any($2)",
      "ACTIVE",
      data["Tài khoản"].map((x) => x[1]),
    );
    for (const row of users) usersByEmail.set(row.email, row.id);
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
      "select e.id,e.sold_branch_id,e.service_branch_id,e.customer_site_id,e.asset_code,e.serial_number,e.model_id,r.status,q.id as qr,w.id as warranty from equipments e join equipment_registrations r on r.equipment_id=e.id left join equipment_qr_codes q on q.equipment_id=e.id and q.revoked_at is null left join warranties w on w.equipment_id=e.id where e.tenant_id=$1",
      tenant,
    );
    assert.equal(machines.length, 40);
    for (const [code, serial, site, model, , , status] of data["Thiết bị"]) {
      const m = machines.find((x) => x.asset_code === code);
      assert.ok(m.sold_branch_id, code);
      if (data["Điều phối"].directService.includes(code))
        assert.ok(m.service_branch_id, code);
      assert.equal(m.serial_number, serial);
      assert.equal(m.model_id, models.get(model));
      const received = receipts.includes(code);
      const completed = received || status === "DELIVERED";
      assert.equal(m.status, completed ? "COMPLETED" : "DRAFT", code);
      // Excel imports now issue QR codes even before receipt. Legacy drafts may lack one.
      if (strict || completed) assert.ok(m.qr, code);
      assert.equal(Boolean(m.warranty), completed, code);
      assert.equal(m.customer_site_id, sites.get(site).id, code);
      equipment.set(code, { id: m.id, site });
      if (received) {
        const history = await query(
          "select created_by from equipment_history where tenant_id=$1 and equipment_id=$2 and event_type='CUSTOMER_RECEIPT_CONFIRMED'",
          tenant,
          m.id,
        );
        assert.deepEqual(
          history,
          [{ created_by: actor("CUSTOMER_SITE_MANAGER", site) }],
          code,
        );
      }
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
    const rated = await query(
      "select distinct f.request_id from service_feedback f join service_cost_revisions c using(tenant_id,request_id) where f.tenant_id=$1 and f.rating between 1 and 5 and c.total_amount>0",
      tenant,
    );
    assert.ok(
      rated.length >= data["Chất lượng dịch vụ"].length,
      "Thiếu đánh giá hoặc chi phí",
    );
    const photos = await query(
      "select p.id from service_requests s join request_attachments p on p.tenant_id=s.tenant_id and p.request_id=s.id and p.visibility='CUSTOMER' and p.mime_type like 'image/%' and p.id::text=s.info_request->'items'->0->'photoIds'->>0 where s.tenant_id=$1",
      tenant,
    );
    assert.ok(photos.length, "Thiếu ảnh phản hồi");
    const issues = await query(
      "select i.report_code,i.title,i.equipment_id,i.service_request_id,i.status,i.site_review,i.reviewed_by,s.status as request,s.requester_id,s.branch_id from customer_issue_reports i left join service_requests s on s.id=i.service_request_id and s.tenant_id=i.tenant_id and s.equipment_id=i.equipment_id where i.tenant_id=$1",
      tenant,
    );
    assert.equal(issues.length, 24);
    // The periodic-only migration unlinks the old one-off request without deleting its report.
    const retired =
      !strict &&
      issues.find(
        (x) =>
          x.report_code === "BL-0015" &&
          x.title === "Vệ sinh tủ lạnh ngoài lịch" &&
          x.status === "PENDING" &&
          !x.service_request_id &&
          !x.reviewed_by,
      );
    if (retired) {
      const migrations = await query(
        "select migration_name from _prisma_migrations where migration_name='20261228000100_periodic_maintenance_only' and finished_at is not null and rolled_back_at is null",
      );
      assert.equal(migrations.length, 1);
      console.log("BL-0015 chờ xử lý sau migration bảo trì định kỳ");
    }
    assert.equal(issues.filter((x) => x.request).length, retired ? 11 : 12);
    for (const [code, device, site, expected] of data["Báo lỗi"]) {
      const x = issues.find((row) => row.report_code === code);
      assert.equal(x.equipment_id, equipment.get(device).id, code);
      if (x === retired) continue;
      if (code === forward) {
        assert.equal(x.reviewed_by, actor("CUSTOMER_SITE_MANAGER", site));
        assert.equal(x.requester_id, x.reviewed_by);
        assert.equal(x.branch_id, sites.get(site).branch);
      }
      const actual = x.request
        ? ["REJECTED", "CLOSED"].includes(x.request)
          ? x.request + "_SR"
          : x.request
        : (x.site_review ??
          (x.status === "CLOSED_INTERNAL" ? "INTERNAL" : x.status));
      if (!strict && expected === "REVIEWING" && actual === "PROCESSING") {
        advanced.push(x.service_request_id);
        console.log(code, "REVIEWING → PROCESSING");
      } else assert.equal(actual, expected, code);
    }
    const { id, site } = equipment.get(direct.code);
    const requests = await query(
      "select s.requester_id,s.branch_id,s.status,i.report_code from service_requests s left join customer_issue_reports i on i.service_request_id=s.id and i.tenant_id=s.tenant_id where s.tenant_id=$1 and s.equipment_id=$2 and s.title=$3",
      tenant,
      id,
      direct.title,
    );
    assert.deepEqual(requests, [
      {
        requester_id: actor("CUSTOMER_SITE_MANAGER", site),
        branch_id: sites.get(site).branch,
        status: "NEW",
        report_code: null,
      },
    ]);
    assert.equal(
      (
        await query(
          "select count(*)::int as n from service_requests where tenant_id=$1",
          tenant,
        )
      )[0].n,
      retired ? 29 : 30,
    );
  });
  await check("workorder", async (query) => {
    const orders = await query(
      "select work_order_no,service_request_id,status,type,maintenance_task_id,scheduled_start,scheduled_end,checklist_results from work_orders where tenant_id=$1",
      tenant,
    );
    const maintenance = orders.filter((o) => o.type === "MAINTENANCE");
    assert.equal(orders.length - maintenance.length, 22 + advanced.length);
    assert.ok(maintenance.length >= 14);
    if (strict) assert.equal(maintenance.length, 14);
    assert.equal(
      new Set(maintenance.map((o) => o.maintenance_task_id).filter(Boolean))
        .size,
      maintenance.length,
    );
    assert.ok(
      maintenance.some(
        (o) =>
          o.checklist_results?.some(
            (x) => x.status === "FAILED" && x.note?.trim(),
          ) && o.checklist_results.some((x) => x.status === "PASSED"),
      ),
      "Thiếu checklist mẫu",
    );
    for (const o of orders.filter(
      (o) => !["CANCELLED", "COMPLETED"].includes(o.status),
    ))
      assert.ok(
        o.scheduled_start && o.scheduled_end > o.scheduled_start,
        o.work_order_no,
      );
    const calendar = await query(
      `select a.technician_id,w.work_order_no,w.scheduled_start,
      max(w.scheduled_end) over(partition by a.technician_id order by w.scheduled_start,w.id rows between unbounded preceding and 1 preceding) as previous_end
      from work_orders w join work_order_assignments a on w.id=a.work_order_id and w.tenant_id=a.tenant_id
      where w.tenant_id=$1 and w.status not in ('CANCELLED','COMPLETED') and a.status in ('ASSIGNED','ACCEPTED')`,
      tenant,
    );
    assert.equal(new Set(calendar.map((x) => x.technician_id)).size, 4);
    for (const x of calendar)
      assert.ok(
        !x.previous_end || x.previous_end <= x.scheduled_start,
        x.work_order_no,
      );
    for (const request of advanced) {
      const active = orders.filter(
        (order) =>
          order.service_request_id === request &&
          !["COMPLETED", "CANCELLED"].includes(order.status),
      );
      assert.equal(
        active.length,
        1,
        "Expected one active work order for " + request,
      );
      console.log(active[0].work_order_no, active[0].status);
    }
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
    for (const code of receipts) {
      const { id, site } = equipment.get(code);
      const notices = await query(
        "select user_id from notifications where tenant_id=$1 and customer_site_id=$2 and type='EquipmentReceiptConfirmed' and payload->>'resourceId'=$3",
        tenant,
        sites.get(site).id,
        id,
      );
      assert.deepEqual(
        notices,
        [{ user_id: actor("CUSTOMER_ADMIN", site.slice(0, 2)) }],
        code,
      );
    }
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
