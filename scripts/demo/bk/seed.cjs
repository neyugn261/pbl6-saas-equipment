const { DemoRuntime, req } = require("../runtime.cjs");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const data = require("./data.json");
const r = new DemoRuntime({});
r.stateFile += ".bk";
r.state = {};
const id = (k) => {
  const h = crypto
    .createHash("sha256")
    .update("servio-bk:" + k)
    .digest("hex");
  return [
    h.slice(0, 8),
    h.slice(8, 12),
    "4" + h.slice(13, 16),
    "8" + h.slice(17, 20),
    h.slice(20, 32),
  ].join("-");
};
const tenant_id = id("tenant"),
  accounts = data["Tài khoản"],
  sites = data["Cơ sở"],
  machines = data["Thiết bị"];
const staff = (role, scope) => {
  const u = accounts.find((a) => a[2] === role && (!scope || a[3] === scope));
  assert(u, role + " " + scope);
  return id(u[1]);
};
r.options.tenantId = tenant_id;
const admin = staff("TENANT_ADMIN");
const branch = (b) => id("branch" + b);
const customer = (s) => id(s.slice(0, 2));
const location = (s, n) => id(s + "/" + n);
const day = (n = 0, d = r.state.date) =>
  new Date(Date.parse(d) + 86400000 * n).toISOString().slice(0, 10);
const months = (n, d = r.state.date) => {
  const t = new Date(d),
    v = t.getUTCDate();
  t.setUTCDate(1);
  t.setUTCMonth(t.getUTCMonth() + n);
  t.setUTCDate(
    Math.min(
      v,
      new Date(
        Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  return t.toISOString().slice(0, 10);
};
// One transaction per owning database. Only fixed fixture table/column names are interpolated.
async function owner(name, fn) {
  const db = new (req("identity")("pg").Client)({
    connectionString: r.urls[name],
  });
  await db.connect();
  const read = async (sql, ...args) => (await db.query(sql, args)).rows;
  async function put(table, row, key = "id") {
    const cols = Object.keys(row);
    await read(
      "insert into " +
        table +
        " (" +
        cols.join(",") +
        ") values (" +
        cols.map((_, i) => "$" + (i + 1)).join(",") +
        ") on conflict (" +
        key +
        ") do nothing",
      ...Object.values(row),
    );
  }
  try {
    await read("begin");
    await fn(put, read);
    await read("commit");
  } finally {
    await db.end();
  }
}
async function organization() {
  await owner("organization", async (put, read) => {
    const name = "Điện lạnh Bảo Khương";
    const [existing] = await read(
      "select id,created_at from tenants where code='BK'",
    );
    if (existing) assert.equal(existing.id, tenant_id);
    await put("tenants", {
      id: tenant_id,
      code: "BK",
      name,
      plan: "STANDARD",
      legal_name: name,
      email: accounts[1][1],
      contact_name: accounts[1][0],
      address: "86 Nguyễn Văn Linh, Đà Nẵng",
      phone: "02363860866",
    });
    r.state.date = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(existing?.created_at || new Date());
    const [plan] = await read(
      "select * from subscription_plans where code='STANDARD' and active",
    );
    assert(plan, "Cần gói STANDARD đang hoạt động trong Organization");
    const starts_on = day(-30),
      ends_exclusive = months(12, starts_on),
      number = "BK-STD-01";
    await put("tenant_contracts", {
      id: id(number),
      tenant_id,
      number,
      platform_representative: accounts[0][0],
      vendor_representative: accounts[1][0],
      signed_on: starts_on,
      starts_on,
      ends_on: day(-1, ends_exclusive),
      plan: plan.code,
      scope: "Quản lý thiết bị, kho và dịch vụ điện lạnh",
      recorded_by: staff("PLATFORM_ADMIN"),
    });
    await put("subscription_periods", {
      id: id("standard"),
      tenant_id,
      contract_number: number,
      source_revision_id: id(number),
      plan_id: plan.id,
      plan_code: plan.code,
      plan_name: plan.name,
      list_price: plan.monthly_price,
      monthly_price: plan.monthly_price,
      months: 12,
      discount_bps: 0,
      total: 12 * plan.monthly_price,
      mrr: plan.monthly_price,
      equipment_limit: plan.equipment_limit,
      user_limit: plan.user_limit,
      branch_limit: plan.branch_limit,
      starts_on,
      ends_exclusive,
      is_primary: true,
    });
    for (const code of ["DN", "HCM"])
      await put("branches", {
        id: branch(code),
        tenant_id,
        code,
        name: "Bảo Khương " + (code === "DN" ? "Đà Nẵng" : "TP.HCM"),
        address:
          code === "DN"
            ? "86 Nguyễn Văn Linh, Đà Nẵng"
            : "128 Cộng Hòa, TP.HCM",
        email: "service." + code.toLowerCase() + "@bk.vn",
      });
    for (const [i, [s, c, name, b, place, path, city]] of sites.entries()) {
      const customer_id = customer(c),
        customer_site_id = id(s),
        address =
          15 +
          i * 8 +
          " " +
          [
            "Bạch Đằng",
            "Ngô Quyền",
            "Hà Huy Tập",
            "Ngũ Hành Sơn",
            "Võ Văn Ngân",
            "Điện Biên Phủ",
            "Cộng Hòa",
            "Phan Xích Long",
          ][i] +
          ", " +
          city;
      await put("customers", {
        id: customer_id,
        tenant_id,
        code: c,
        name,
        address,
        email: "admin@" + c.toLowerCase() + ".example",
        phone: "090386200" + i,
      });
      await put("customer_sites", {
        id: customer_site_id,
        tenant_id,
        customer_id,
        code: s,
        name: place,
        address,
        default_servicing_branch_id: branch(b),
      });
      const [floor, rooms] = path.split(" / ");
      for (const [j, n] of [floor, ...rooms.split(", ")].entries())
        await put("locations", {
          id: location(s, n),
          tenant_id,
          customer_site_id,
          code: s + "-" + (j + 1),
          name: n,
          parent_id: j ? location(s, floor) : null,
          type: j ? "ROOM" : i % 2 ? "AREA" : "FLOOR",
        });
      const [person, email] = accounts.find(
        (a) => a[2] === "CUSTOMER_SITE_MANAGER" && a[3] === s,
      );
      await put("customer_contacts", {
        id: id("contact" + s),
        tenant_id,
        customer_id,
        customer_site_id,
        name: person,
        email,
        position: "Quản lý cơ sở",
        is_primary: i % 2 === 0,
        phone: "090486200" + i,
        code: "LH-" + s,
      });
    }
    for (const [full_name, email, role, s] of accounts) {
      const user_id = id(email);
      if (["DN", "HCM"].includes(s))
        await put("branch_user_assignments", {
          id: id("assignment" + email),
          tenant_id,
          branch_id: branch(s),
          user_id,
          is_primary: true,
        });
      if (!role.startsWith("CUSTOMER")) continue;
      const customer_id = customer(s),
        membership_id = id("member" + email);
      await put("customer_user_memberships", {
        id: membership_id,
        tenant_id,
        user_id,
        customer_id,
        customer_site_id: s.length === 3 ? id(s) : null,
        membership_kind:
          role === "CUSTOMER_SITE_MANAGER" ? "SITE_MANAGER" : "MEMBER",
      });
      if (role === "CUSTOMER_USER")
        for (const code of [
          s,
          ...(s === "AV2" ? ["AV1"] : s === "GL1" ? ["GL2"] : []),
        ])
          await put("customer_site_members", {
            id: id(email + code),
            membership_id,
            customer_id,
            customer_site_id: id(code),
            full_name,
            status: code === "GL2" && s === "GL1" ? "REVOKED" : "ACTIVE",
            reviewed_by: staff("CUSTOMER_ADMIN", s.slice(0, 2)),
          });
    }
  });
  await owner("identity", async (put, read) => {
    await put(
      "tenant_directory",
      { tenant_id, code: "BK", status: "ACTIVE" },
      "tenant_id",
    );
    const roles = await read("select * from roles");
    for (const [i, [full_name, email, role, s]] of accounts.entries()) {
      const user_id = id(email),
        { id: role_id, user_type } = roles.find((a) => a.code === role);
      const [prior] = await read(
        "select id,tenant_id from users where lower(email)=$1",
        email,
      );
      if (prior) {
        assert.equal(prior.id, user_id);
        assert.equal(prior.tenant_id, i ? tenant_id : null);
        continue;
      }
      await put("users", {
        id: user_id,
        tenant_id: i ? tenant_id : null,
        full_name,
        email,
        user_type,
        password_hash: await req("identity")("bcryptjs").hash(
          process.env.SEED_DEMO_PASSWORD,
          10,
        ),
        status: "ACTIVE",
        phone: "09058620" + String(i).padStart(2, "0"),
      });
      await put("user_roles", { user_id, role_id }, "user_id,role_id");
      if (role.startsWith("CUSTOMER"))
        await put(
          "user_customer_links",
          {
            user_id,
            tenant_id,
            customer_id: customer(s),
            membership_id: id("member" + email),
            customer_site_id: s.length === 3 ? id(s) : null,
            membership_kind:
              role === "CUSTOMER_SITE_MANAGER" ? "SITE_MANAGER" : "MEMBER",
            status: "ACTIVE",
            source_changed_at: new Date(),
            revision: 1,
          },
          "user_id",
        );
    }
  });
}
const api = r.api.bind(r);
const tokens = {},
  sessions = [];
async function main() {
  await r.preflight();
  const fs = require("node:fs");
  let upgrading = false;
  if (fs.existsSync(r.stateFile)) {
    const saved = JSON.parse(fs.readFileSync(r.stateFile, "utf8"));
    if (saved.ready && [2, 3, 4].includes(saved.version)) {
      let same = false;
      await owner("organization", async (_, read) => {
        const [tenant] = await read(
          "select created_at from tenants where id=$1 and code=$2",
          tenant_id,
          "BK",
        );
        same = tenant?.created_at.toISOString() === saved.created;
      });
      if (same && saved.version === 4) {
        console.log("BK already seeded. Preserving current user data.");
        return;
      }
      if (same) {
        upgrading = true;
        r.state = saved;
      }
    }
  }
  if (!upgrading) await organization();
  console.log("Organization ready");
  await r.start();
  if (
    !(await r.dbs.notification.recipientSnapshot.count({
      where: { tenantId: tenant_id },
    }))
  ) {
    await require("../runtime.cjs").run([
      "--filter",
      "identity-service",
      "exec",
      "tsx",
      "scripts/recipient-bootstrap.ts",
      tenant_id,
    ]);
    await r.idle();
  }
  for (const [, email, role] of accounts) {
    const login = await api("POST", "/api/identity/auth/login", null, {
      email,
      password: process.env.SEED_DEMO_PASSWORD,
      ...(role === "PLATFORM_ADMIN" ? {} : { tenantCode: "BK" }),
    });
    assert.equal(login.user.id, id(email));
    tokens[id(email)] = login.accessToken;
    sessions.push(login.refreshToken);
  }
  console.log("30 logins OK");
  if (!upgrading) {
    await assets();
    await extra();
  }
  if (!upgrading || r.state.version < 3) await siteExamples();
  await enrichDemo();
  await r.idle();
  await verify(upgrading);
  r.state.created = (
    await r.dbs.organization.tenant.findUniqueOrThrow({
      where: { id: tenant_id },
    })
  ).createdAt.toISOString();
  r.state.ready = true;
  r.state.version = 4;
  r.save();
}
async function assets() {
  const manager = (b) => tokens[staff("SERVICE_MANAGER", b)];
  const actor = manager("DN");
  const rows = data["Model và BH"].map(
    ([
      modelCode,
      manufacturerName,
      categoryName,
      title,
      policyCode,
      ,
      startBasis,
      duration,
      scope,
      coveredCauses,
      exclusions,
    ]) => ({
      manufacturerCode: "MFG-" + manufacturerName.toUpperCase(),
      manufacturerName,
      categoryCode: "CAT-" + policyCode.split("-")[1],
      categoryName,
      modelCode,
      modelName: title + " " + manufacturerName + " " + modelCode,
      policyCode,
      policyVersion: "1",
      warranty: {
        status: "YES",
        startBasis,
        durationMonths: String(duration),
        scope,
        coveredCauses,
        exclusions,
        customerTerms:
          "Cam kết toàn máy của Điện lạnh Bảo Khương theo từng số máy.",
      },
    }),
  );
  const catalogue = "/api/assets/service-catalogue";
  let items = (await api("GET", catalogue, actor)).items;
  if (!items.length) {
    await api("POST", catalogue + "/import", actor, { rows }, 201);
    items = (await api("GET", catalogue, actor)).items;
  }
  const models = {};
  for (const [
    m,
    code,
    ,
    ,
    frequencyValue,
    occurrenceCount,
    price,
    ,
    ,
    type,
  ] of data["Gói bảo trì"]) {
    const modelId = (models[m] = items.find(
      (x) => x.model.modelCode === m,
    )?.modelId);
    assert(modelId, m);
    const route = "/api/maintenance/maintenance-packages/models/" + modelId;
    if ((await api("GET", route, actor)).items.some((x) => x.code === code))
      continue;
    const plans = ["Cơ bản", "Chuyên sâu"].map((name, i) => ({
      id: id(code + name),
      name,
      occurrences: Array.from(
        { length: occurrenceCount / 2 },
        (_, j) => j * 2 + i + 1,
      ),
      checklist: data.Checklist.filter(
        (x) => x[0] === type && (i || x[1] <= 3),
      ).map(([, n, , title, action, instructions, , na]) => ({
        id: id(code + name + n),
        title,
        action,
        instructions,
        required: true,
        allowNotApplicable: na === "Có",
      })),
    }));
    await api(
      "POST",
      route,
      actor,
      {
        code,
        expectedRevision: 0,
        body: {
          name: type + " " + m + " • " + frequencyValue + " tháng/lần",
          durationMonths: 12,
          frequencyUnit: "MONTH",
          frequencyValue,
          occurrenceCount,
          price: String(price),
          currency: "VND",
          plans,
        },
      },
      201,
    );
  }
  console.log("Catalogue ready");
  const equipment = {};
  for (const [s, c, , b] of sites) {
    const token = manager(b),
      customerId = customer(c),
      customerSiteId = id(s),
      deliveryMethod = "CUSTOMER_SITE";
    const existing = (
      await api("GET", "/api/assets/equipment?pageSize=100", token)
    ).items;
    const batchCode = "LO-" + s;
    const inputs = [];
    for (const [
      assetCode,
      serialNumber,
      site,
      m,
      room,
      ,
      status,
      ,
      offset,
      packageCode,
    ] of machines.filter((x) => x[2] === s)) {
      const prior = existing.find((x) => x.assetCode === assetCode);
      if (prior) {
        equipment[assetCode] = prior.id;
        continue;
      }
      const n = Number(assetCode.slice(-4));
      const delivered = status === "DELIVERED";
      const date =
        { 3: months(-9), 16: day(5, months(-12)), 39: day(3, months(-6)) }[n] ||
        day(-Number(offset.slice(2)));
      const purchaseDate = delivered ? day(-2, date) : day(-5);
      const {
        policyCode,
        warranty: { status: yes, ...snapshot },
      } = rows.find((x) => x.modelCode === m);
      inputs.push({
        assetCode,
        serialNumber,
        modelId: models[m],
        customerId,
        customerSiteId,
        deliveryMethod,
        locationId: location(site, room),
        purchaseDate,
        ...(delivered
          ? {
              handoverDate: date,
              installationDate: date,
              commissionedDate: date,
            }
          : {}),
        serviceCommitment: {
          source: "SELLER_WORKBOOK",
          batchCode,
          sellerHandoverStatus: status,
          documentNo: "BK-" + serialNumber,
          documentDate: purchaseDate,
          deliveryEvidence: "Hồ sơ lắp đặt và giao nhận tại " + s,
          policyCode,
          policyVersion: "1",
          warranty: { status: yes, snapshot },
          maintenance: packageCode
            ? { status: "YES", snapshot: { packageCode, packageRevision: "1" } }
            : { status: "NO" },
        },
      });
    }
    if (inputs.length) {
      const result = await api(
        "POST",
        "/api/assets/bulk-handovers",
        token,
        { customerId, customerSiteId, deliveryMethod, rows: inputs },
        201,
        { "Idempotency-Key": id(batchCode + JSON.stringify(inputs)) },
      );
      if (result.status !== "IMPORTED")
        throw Error(JSON.stringify(result).slice(0, 1050));
      for (const reg of result.registrations) {
        const eq = await api(
          "GET",
          "/api/assets/equipment/" + reg.equipmentId,
          token,
        );
        equipment[eq.assetCode] = eq.id;
      }
    }
    for (const [code, , , , , , status] of machines.filter((x) => x[2] === s)) {
      assert(equipment[code], code);
      if (status !== "DELIVERED") continue;
      const path = "/api/assets/equipment/" + equipment[code];
      if (!(await api("GET", path, token)).hasActiveQr)
        await api("POST", path + "/qr-codes", token, {}, 201);
    }
    console.log("Imported", s);
  }
  await r.idle();
  for (const [s, , , b] of sites) {
    const token = manager(b);
    const queue = await api(
      "GET",
      "/api/maintenance/planning-queue?batchCode=LO-" +
        s +
        "&planningState=WAITING_PLANNING&pageSize=100",
      token,
    );
    for (const group of queue.groups) {
      const schedule = {
        items: group.items.map(({ equipmentId, registrationId }) => ({
          equipmentId,
          registrationId,
        })),
        branchId: branch(b),
        batchGroupKey: group.key,
        useImportedSchedule: true,
        sourceMode: "CUSTOM_COMMITMENT",
        scheduleMode: "RECURRING",
        name: "Bảo trì định kỳ " + s,
        checklist: [
          {
            id: id("check" + s),
            title: "Kiểm tra vận hành",
            action: "INSPECT",
            instructions: "Ghi nhận tình trạng thiết bị",
            required: true,
            allowNotApplicable: false,
          },
        ],
      };
      const preview = await api(
        "POST",
        "/api/maintenance/planning/preview",
        token,
        schedule,
        201,
      );
      if (!preview.valid) throw Error(JSON.stringify(preview).slice(0, 500));
      await api(
        "POST",
        "/api/maintenance/planning/commit",
        token,
        schedule,
        201,
      );
    }
  }
  await operations(models, equipment);
}
const I = "/api/inventory",
  W = "/api/workorders",
  S = "/api/service-requests";
const withKey = (k) => ({ "Idempotency-Key": id(k) });
async function operations(models, equipment) {
  const parts = data["Kho linh kiện"];
  await owner("workorder", async (put) => {
    for (const [i, [, email, , b, skill]] of accounts.slice(6, 10).entries()) {
      const technician_id = id("tech" + email);
      await put("technicians", {
        id: technician_id,
        tenant_id,
        user_id: id(email),
        branch_id: branch(b),
        employee_code: "BK-KT0" + (i + 1),
        status: "AVAILABLE",
      });
      for (const name of skill.split(", ")) {
        const skill_id = id(name);
        await put("skills", {
          id: skill_id,
          tenant_id,
          code: "KT-" + skill_id.slice(0, 6),
          name,
        });
        await put(
          "technician_skills",
          { tenant_id, technician_id, skill_id, level: 3 },
          "technician_id,skill_id",
        );
      }
    }
    for (const [s, , , b] of sites)
      await put(
        "site_branch_snapshots",
        { tenant_id, site_id: id(s), branch_id: branch(b), revision: 1 },
        "tenant_id,site_id",
      );
  });
  await owner("inventory", async (put) => {
    for (const b of ["DN", "HCM"])
      await put("warehouses", {
        id: id("warehouse" + b),
        tenant_id,
        branch_id: branch(b),
        code: "BK-" + b,
        name: "Kho linh kiện " + (b === "DN" ? "Đà Nẵng" : "TP.HCM"),
        address:
          b === "DN" ? "86 Nguyễn Văn Linh, Đà Nẵng" : "128 Cộng Hòa, TP.HCM",
      });
    for (const [
      sku,
      name,
      group_name,
      manufacturer,
      m,
      specifications,
      unit,
      tracking_mode,
      cost_price,
      standard_price,
    ] of parts) {
      assert(models[m]);
      await put("parts", {
        id: id(sku),
        tenant_id,
        sku,
        name,
        group_name,
        manufacturer,
        specifications,
        unit,
        tracking_mode,
        cost_price,
        standard_price,
        compatible_models: [models[m]],
        description: name + " • " + specifications,
        allow_fractional: false,
      });
    }
  });
  const assigned = await api(
    "GET",
    I + "/warehouse-assignments",
    tokens[admin],
  );
  for (const b of ["DN", "HCM"]) {
    const warehouseId = id("warehouse" + b),
      user = staff("INVENTORY_STAFF", b),
      actor = tokens[user];
    if (!assigned.some((x) => x.userId === user))
      await api("PUT", I + "/warehouse-assignments/" + user, tokens[admin], {
        warehouseId,
        reason: "Phụ trách kho chi nhánh " + b,
      });
    const stocked = await r.dbs.inventory.stock.findMany({
      where: { tenantId: tenant_id, warehouseId },
    });
    for (const row of parts) {
      const [sku, , , , , , , mode, , , dn, hcm, minQuantity, shelfCode] = row;
      const [shelf, level, bin] = shelfCode.split(" / "),
        partId = id(sku);
      const quantity =
        (b === "DN" ? dn : hcm) +
        (b === "DN" && sku === "BK-MG-FV1412S3PA-2" ? 1 : 0) +
        (b === "DN" && sku === "BK-MG-FV1410S4P-3" ? 1 : 0);
      const previous = stocked.find((x) => x.partId === partId);
      if (quantity && !previous)
        await api(
          "POST",
          I + "/warehouses/" + warehouseId + "/receipts",
          actor,
          {
            lines: [
              {
                sku,
                quantity: String(quantity),
                shelf,
                level,
                bin,
                ...(mode === "LOT"
                  ? { lotNumber: b + "-" + sku + "-" + day(-20).slice(0, 7) }
                  : {}),
              },
            ],
            receivedOn: day(-20),
            documentReference: "PN-" + b + "-" + sku,
            note: "Nhập linh kiện bảo hành và sửa chữa",
          },
          [200, 201],
          withKey("receive" + sku + b),
        );
      if (!previous || Number(previous.minQuantity) === 0)
        await api(
          "PUT",
          I + "/warehouses/" + warehouseId + "/stocks/" + partId,
          actor,
          { minQuantity: String(minQuantity) },
        );
    }
  }
  console.log("Stock ready");
  const {
    SchedulerService,
  } = require("../../../apps/maintenance-service/dist/scheduler/scheduler.service.js");
  if (
    !(await r.dbs.maintenance.maintenanceTask.count({
      where: { tenantId: tenant_id },
    }))
  )
    await r.apps.maintenance.get(SchedulerService).tick(day(), tenant_id);
  await r.idle();
  await scenarios(equipment);
}
function context(code) {
  const [, , s, m, room] = machines.find((x) => x[0] === code);
  const b = code.split("-")[1],
    c = s.slice(0, 2),
    n = Number(code.slice(-4));
  const tech =
    accounts[(b === "DN" ? 6 : 8) + (room === "Phòng giặt" ? 1 : 0)][1];
  return {
    n,
    s,
    c,
    b,
    m,
    room,
    tech,
    manager: staff("SERVICE_MANAGER", b),
    portal: staff("CUSTOMER_ADMIN", c),
    siteManager: staff("CUSTOMER_SITE_MANAGER", s),
  };
}
// Historical records predate onsite sign-off. Retain customer confirmation for legacy repairs.
async function history(equipment) {
  const rows = [
    [1, 79, "Dàn lạnh rung", "Đệm cao su lệch", "Căn lại đệm và siết chân đế"],
    [
      3,
      63,
      "Phòng lạnh chậm",
      "Lọc gió bám bụi",
      "Vệ sinh bộ lọc và kiểm tra nhiệt độ",
    ],
    [7, 52, "Lồng giặt rung", "Chân máy không cân", "Cân chỉnh bốn chân máy"],
    [
      11,
      42,
      "Điều hòa ngắt sớm",
      "Hẹn giờ tắt",
      "Đặt lại chương trình hẹn giờ",
    ],
    [
      16,
      31,
      "Ngăn mát có nước",
      "Tắc lỗ thoát",
      "Thông đường thoát và thử nước",
    ],
    [
      18,
      16,
      "Máy giặt không vắt",
      "Quần áo dồn lệch",
      "Cân tải và kiểm tra chu trình vắt",
    ],
    [
      21,
      84,
      "Điều hòa phát tiếng ồn",
      "Ốp nhựa lắp lệch",
      "Cố định lại mặt nạ",
    ],
    [
      26,
      70,
      "Đọng sương ngăn đông",
      "Gioăng bị kênh",
      "Căn chỉnh gioăng và thử độ kín",
    ],
    [27, 54, "Nước vào yếu", "Lưới lọc van bẩn", "Vệ sinh lưới lọc đầu vào"],
    [
      31,
      44,
      "Điều hòa nhỏ nước",
      "Đường thoát bị gập",
      "Đi lại ống thoát, thử nước",
    ],
    [34, 35, "Luồng gió yếu", "Lưới lọc bám bụi", "Vệ sinh và đo lưu lượng"],
    [
      39,
      21,
      "Thời gian sấy kéo dài",
      "Lọc xơ vải bẩn",
      "Vệ sinh đường gió và chạy thử",
    ],
    [
      36,
      3,
      "Tủ lạnh không kín cửa",
      "Bản lề bị lệch",
      "Chỉnh bản lề, thử độ kín",
    ],
    [
      2,
      2,
      "Điều khiển không phản hồi",
      "Tiếp điểm pin bẩn",
      "Vệ sinh tiếp điểm và kiểm tra tín hiệu",
    ],
  ];
  for (const [n, age, title, root_cause, solution] of rows) {
    const code = machines[n - 1][0],
      { s, c, b, room, tech, manager, portal } = context(code);
    const equipment_id = equipment[code],
      customer_id = customer(c),
      branch_id = branch(b),
      technician_id = id("tech" + tech);
    const request_id = id("archiveSR" + code),
      work_order_id = id("archiveWO" + code),
      work_order_no = "WO-BK-" + code.slice(-4),
      request_no = "SR-BK-" + code.slice(-4);
    const time = (i) => new Date(day(-age) + "T0" + i + ":00:00Z"),
      closed = age > 3;
    const description =
      title + " tại " + room + ". Đề nghị kiểm tra và chạy thử tại chỗ.";
    await owner("service-request", async (put) => {
      await put("service_requests", {
        id: request_id,
        tenant_id,
        customer_id,
        equipment_id,
        request_no,
        branch_id,
        requester_id: portal,
        type: "REPAIR",
        title,
        description,
        status: closed ? "CLOSED" : "RESOLVED",
        onsite: false,
        created_at: time(1),
        review_started_at: time(2),
        resolved_at: time(6),
        resolution_completed_at: time(6),
        resolution_result: "RESOLVED",
        resolution_summary: solution,
        resolved_work_order_no: work_order_no,
        updated_at: time(closed ? 7 : 6),
        ...(closed
          ? { closed_at: time(7), confirmed_at: time(7), confirmed_by: portal }
          : {}),
      });
      let old_status = null;
      for (const [i, new_status] of [
        "NEW",
        "REVIEWING",
        "ACCEPTED",
        "PROCESSING",
        "RESOLVED",
        ...(closed ? ["CLOSED"] : []),
      ].entries()) {
        await put("request_status_history", {
          id: id(request_id + new_status),
          tenant_id,
          request_id,
          old_status,
          new_status,
          changed_by: i === 0 || i === 5 ? portal : manager,
          changed_at: time([1, 2, 3, 4, 6, 7][i]),
        });
        old_status = new_status;
      }
    });
    await owner("workorder", async (put) => {
      await put("work_orders", {
        id: work_order_id,
        tenant_id,
        work_order_no,
        service_request_id: request_id,
        customer_id,
        equipment_id,
        branch_id,
        customer_site_id: id(s),
        location_id: location(s, room),
        type: "REPAIR",
        title,
        description,
        status: "COMPLETED",
        created_by: manager,
        created_at: time(3),
        started_at: time(5),
        completed_at: time(6),
        updated_at: time(6),
      });
      await put("work_order_assignments", {
        id: id("as" + code),
        tenant_id,
        work_order_id,
        technician_id,
        assigned_by: manager,
        status: "COMPLETED",
        assigned_at: time(3),
        accepted_at: time(4),
      });
      let old_status = null;
      for (const [i, new_status] of [
        "CREATED",
        "ASSIGNED",
        "ACCEPTED",
        "IN_PROGRESS",
        "COMPLETED",
      ].entries()) {
        await put("work_order_status_history", {
          id: id(work_order_id + new_status),
          tenant_id,
          work_order_id,
          old_status,
          new_status,
          changed_by: i < 2 ? manager : id(tech),
          changed_at: time([3, 3, 4, 5, 6][i]),
        });
        old_status = new_status;
      }
      await put("service_reports", {
        id: id("report" + code),
        tenant_id,
        work_order_id,
        technician_id,
        problem_description: title,
        root_cause,
        solution,
        result: "RESOLVED",
        submitted_at: time(6),
        customer_note: solution,
        sign_off_status: "NOT_APPLICABLE",
      });
    });
  }
}
async function scenarios(equipment) {
  await history(equipment);
  const db = r.dbs["service-request"],
    route = S + "/issue-reports";
  const notes = [
    "Nước nhỏ xuống bàn sau khoảng 20 phút chạy.",
    "Phòng họp không đạt nhiệt độ cài đặt vào giờ cao điểm.",
    "Tiếng rung xuất hiện mỗi lần máy nén khởi động.",
    "Máy dịch chuyển khi chuyển sang chế độ vắt.",
    "Cửa phòng mở liên tục khi giao hàng.",
    "Đã kiểm tra lại thời gian cài đặt của chương trình sấy.",
    "Khóa cửa chưa gài hết hành trình.",
    "Xơ vải tích tụ sau nhiều mẻ sấy.",
    "Thực phẩm ở ngăn giữa không đủ lạnh từ sáng nay.",
    "Có tiếng cọ khi quay lồng bằng tay.",
    "Đèn báo trên dàn lạnh nhấp nháy liên tục.",
    "Hộp đựng nhô ra khỏi khay giữa.",
    "Máy dừng sau mười phút và báo đầy nước.",
    "Máy ngừng hoạt động khi chuyển chế độ làm lạnh.",
    "Đề nghị vệ sinh và kiểm tra gioăng ngăn đông.",
    "Nhiệt độ hiển thị sai và máy tự ngừng.",
    "Cánh đảo không di chuyển khi nhấn nút đảo gió.",
    "Cánh đảo bị vướng sau khi di chuyển tủ hồ sơ.",
    "Gioăng không áp sát khung cửa.",
    "Đã thay pin nhưng dàn lạnh vẫn không nhận tín hiệu.",
    "Nguồn cấp nước bình thường nhưng máy báo thiếu nước.",
    "Nước còn lại trong lồng sau khi vắt.",
    "Mặt ngoài bị xước khi vận chuyển nội bộ.",
    "Tiếng ồn chỉ xuất hiện khi khởi động.",
  ];
  for (const [i, [report_code, code, s, state, title]] of data[
    "Báo lỗi"
  ].entries()) {
    const { n, c, portal, siteManager, manager } = context(code),
      equipmentId = equipment[code];
    const description = notes[i],
      body = { equipmentId, title, description };
    let issue = await db.customerIssueReport.findFirst({
      where: { tenantId: tenant_id, reportCode: report_code },
    });
    if (issue) {
      assert.equal(issue.equipmentId, equipmentId);
      continue;
    }
    console.log(report_code, state);
    if (state === "RESOLVED") {
      const request = await db.serviceRequest.findUniqueOrThrow({
        where: { id: id("archiveSR" + code) },
      });
      await db.$transaction(async (tx) => {
        const seq = await tx.documentSequence.update({
          where: {
            tenantId_sequenceKey: { tenantId: tenant_id, sequenceKey: "BL" },
          },
          data: { lastValue: { increment: 1n } },
        });
        assert.equal(Number(seq.lastValue), i + 1);
        await tx.customerIssueReport.create({
          data: {
            id: id(report_code),
            tenantId: tenant_id,
            customerId: customer(c),
            customerSiteId: id(s),
            equipmentId,
            reportCode: report_code,
            equipmentName: data["Model và BH"].find(
              (x) => x[0] === context(code).m,
            )[3],
            siteName: sites.find((x) => x[0] === s)[4],
            reportedBy: siteManager,
            reporterName: accounts.find((a) => id(a[1]) === siteManager)[0],
            title,
            description,
            status: "FORWARDED",
            reviewedBy: portal,
            reviewedAt: request.createdAt,
            serviceRequestId: request.id,
            createdAt: new Date(request.createdAt.getTime() - 3600000),
            updatedAt: request.createdAt,
          },
        });
      });
      continue;
    }
    const member =
      ["WAITING", "REJECTED", "CLOSED"].includes(state) ||
      report_code === data["Quản lý cơ sở"].forward;
    const qr = member
      ? await r.dbs.asset.equipmentQrCode.findFirstOrThrow({
          where: { equipmentId, revokedAt: null, tenantId: tenant_id },
        })
      : null;
    issue = await api(
      "POST",
      route,
      tokens[member ? staff("CUSTOMER_USER", s) : siteManager],
      { ...body, ...(qr ? { qrToken: qr.token } : {}) },
      201,
    );
    assert.equal(issue.reportCode, report_code);
    const path = route + "/" + issue.id;
    // Forward BL-0009 after the original orders to preserve document numbers.
    if (
      state === "PENDING" ||
      state === "WAITING" ||
      report_code === data["Quản lý cơ sở"].forward
    )
      continue;
    if (member) {
      await api(
        "POST",
        path + "/triage",
        tokens[siteManager],
        {
          decision: state,
          reviewNote:
            description + " Đã kiểm tra lại, thiết bị hoạt động bình thường.",
        },
        201,
      );
    } else if (state === "INTERNAL") {
      await api(
        "POST",
        path + "/close",
        tokens[portal],
        {
          reviewNote:
            n === 15
              ? "Đã sắp lại khay, cửa tủ đóng kín."
              : "Đã đổ nước và hướng dẫn nhân viên vệ sinh khay.",
        },
        201,
      );
    } else {
      await api(
        "POST",
        path + "/forward",
        tokens[portal],
        {
          title,
          description,
          type: "REPAIR",
          priority: n === 22 ? "HIGH" : "NORMAL",
        },
        [200, 201],
      );
    }
  }
  await advance(equipment);
}
const { createHash } = crypto;
function pdf(text) {
  const stream = `BT /F1 12 Tf 45 750 Td (${text.replace(/[()\\]/g, "")}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`,
  ];
  let output = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, i) => {
    offsets.push(Buffer.byteLength(output));
    output += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(output);
  output += `xref\n0 6\n0000000000 65535 f \n${offsets
    .slice(1)
    .map((n) => String(n).padStart(10, "0") + " 00000 n \n")
    .join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(output);
}
async function attachment(order, kind, name, text, actor, visibility) {
  const listed = await api(
    "GET",
    `${W}/work-orders/${order.id}/${kind === "REPORT" ? "service-report/" : ""}attachments`,
    actor,
  );
  const existing = listed.items.find((a) => a.fileName === name);
  if (existing) return existing;
  const bytes = Buffer.isBuffer(text) ? text : pdf(text);
  const fileKey = "file:" + order.id + ":" + name;
  const requestUpload = (key) =>
    api(
      "POST",
      `${W}/work-orders/${order.id}/${kind === "REPORT" ? "service-report/" : ""}attachment-uploads`,
      actor,
      {
        fileName: name,
        mimeType: Buffer.isBuffer(text) ? "image/png" : "application/pdf",
        sizeBytes: bytes.length,
        checksumSha256: createHash("sha256").update(bytes).digest("hex"),
        visibility,
      },
      201,
      key,
    );
  let key = withKey(fileKey);
  const upload = await requestUpload(key).catch((error) => {
    if (!error.message.includes("409 UPLOAD_EXPIRED")) throw error;
    key = withKey(fileKey + ":retry:" + Date.now());
    return requestUpload(key);
  });
  const response = await fetch(upload.uploadUrl, {
    method: "PUT",
    headers: upload.headers,
    body: bytes,
    signal: AbortSignal.timeout(20000),
  }).catch((error) => {
    throw new Error(
      `MinIO upload to ${new URL(upload.uploadUrl).origin} failed (${error.cause?.code || error.name})`,
    );
  });
  if (!response.ok) {
    const code = (await response.text()).match(/<Code>([A-Za-z0-9]+)</)?.[1];
    throw new Error(
      `MinIO demo file upload failed (HTTP ${response.status}, ${code || "unknown"})`,
    );
  }
  return api(
    "POST",
    `${W}/attachment-uploads/${upload.uploadId}/complete`,
    actor,
    {},
    200,
    key,
  );
}
async function advance(equipment) {
  const db = r.dbs["service-request"];
  const WO = W + "/work-orders";
  const orders = await r.dbs.workorder.workOrder.findMany({
    where: { tenantId: tenant_id, type: "MAINTENANCE" },
  });
  for (const o of orders) {
    const code = Object.keys(equipment).find(
      (x) => equipment[x] === o.equipmentId,
    );
    const { tech, n, manager } = context(code);
    const task = await r.dbs.maintenance.maintenanceTask.findUniqueOrThrow({
      where: { id: o.maintenanceTaskId },
    });
    if (
      o.status === "COMPLETED" ||
      ![3, 16, 33].includes(n) ||
      task.scheduledDate.toISOString().slice(0, 10) >= day()
    )
      continue;
    console.log("Maintenance", code);
    const techToken = tokens[id(tech)],
      path = WO + "/" + o.id;
    let order = o;
    if (order.status === "CREATED")
      order = await api("POST", path + "/assign", tokens[manager], {
        technicianId: id("tech" + tech),
        ...(await slot(
          id("tech" + tech),
          day(0, task.scheduledDate.toISOString().slice(0, 10)),
        )),
      });
    if (order.status === "ASSIGNED")
      order = await api("POST", path + "/accept", techToken, {});
    if (order.status === "ACCEPTED")
      order = await api("POST", path + "/start", techToken, {});
    if (!o.checklistVersion)
      await api(
        "POST",
        path + "/checklist",
        techToken,
        {
          expectedVersion: 0,
          results: o.checklist.map((x) => ({
            itemId: x.id,
            status: "PASSED",
            note:
              x.action === "MEASURE"
                ? n === 16
                  ? "Ngăn mát 4 °C, ngăn đông -18 °C"
                  : "Gió vào 27 °C, gió ra 16 °C"
                : "Đạt yêu cầu",
          })),
        },
        [200, 201],
      );
    await api("POST", path + "/complete", techToken, {
      problemDescription: task.instructionTitle,
      solution: "Đã vệ sinh, kiểm tra theo danh mục và chạy thử.",
      result: "RESOLVED",
      customerSummary: "Máy hoạt động ổn định sau bảo trì.",
    });
  }
  for (const n of [34, 19, 11, 7, 38, 29, 13, 22, 18, 27, 32]) {
    const [code] = machines[n - 1],
      { tech, s, b, portal, manager, m, siteManager } = context(code);
    const equipmentId = equipment[code],
      actor = tokens[manager],
      techToken = tokens[id(tech)];
    const title =
      data["Báo lỗi"].find((x) => x[1] === code)?.[4] ||
      data["Kịch bản"].find((x) => x[0] === code)[1];
    console.log("Service", code, title);
    let sr = await db.serviceRequest.findFirst({
      where: { tenantId: tenant_id, equipmentId, title },
    });
    if (!sr)
      sr = await api(
        "POST",
        S,
        tokens[portal],
        {
          equipmentId,
          type: "REPAIR",
          priority: "NORMAL",
          title,
          description: {
            18: "Máy còn nước trong lồng sau khi kết thúc chương trình.",
            27: "Nước thấm qua gioăng cửa khi giặt.",
            29: "Quần áo còn ẩm sau hai chu kỳ sấy.",
            32: "Đã kiểm tra pin nhưng máy không nhận lệnh.",
          }[n],
        },
        201,
      );
    if (["CANCELLED", "REJECTED", "CLOSED", "RESOLVED"].includes(sr.status))
      continue;
    const path = S + "/" + sr.id;
    if (n === 34) {
      await api("POST", path + "/cancel", tokens[portal], {
        reason: "Đã xác định tiếng ồn từ quạt thông gió bên cạnh.",
      });
      continue;
    }
    if (sr.status === "NEW")
      sr = await api("POST", path + "/review", actor, {});
    if (n === 19) {
      await api("POST", path + "/reject", actor, {
        reason:
          "Không cung cấp dịch vụ sơn vỏ máy. Đã tư vấn phương án bảo vệ bề mặt.",
      });
      continue;
    }
    if (n === 11) continue;
    let order =
      (await api("GET", WO + "?serviceRequestId=" + sr.id, actor)).items[0] ||
      (await api(
        "POST",
        WO,
        actor,
        { serviceRequestId: sr.id, type: "REPAIR" },
        201,
      ));
    const route = WO + "/" + order.id;
    if (order.status === "CREATED")
      order = await api("POST", route + "/assign", actor, {
        technicianId: id("tech" + tech),
        ...(await slot(id("tech" + tech), day(n === 32 ? 1 : 0))),
      });
    if (n === 32) continue;
    if (order.status === "ASSIGNED")
      order = await api("POST", route + "/accept", techToken, {});
    if (order.status === "ACCEPTED")
      order = await api("POST", route + "/start", techToken, {});
    if (n === 29) {
      if (order.status === "IN_PROGRESS") {
        await attachment(
          order,
          "WORK_ORDER",
          "kiem-tra-may-say.pdf",
          "Dryer inspection: waiting for site access.",
          techToken,
          "INTERNAL",
        );
        await api("POST", route + "/hold", techToken, {
          reason:
            "Chờ đại diện khách hàng mở phòng kỹ thuật để kiểm tra đường gió.",
        });
      }
      continue;
    }
    const stamp = (kind) =>
      attachment(
        order,
        "WORK_ORDER",
        "signature-" + kind + "-bk.png",
        require("node:fs").readFileSync(require.resolve("../" + kind + ".png")),
        techToken,
        "INTERNAL",
      );
    const signer = accounts.find((a) => id(a[1]) === siteManager)[0];
    const warehouseId = id("warehouse" + b),
      inventory = tokens[staff("INVENTORY_STAFF", b)];
    const [diagnosis, plan, index] = {
      7: [
        "Van cấp nước không mở",
        "Thay van cấp nước và thử chu trình giặt",
        3,
      ],
      38: [
        "Lưới lọc bơm xả bị tắc",
        "Vệ sinh lưới lọc và kiểm tra tốc độ thoát nước",
        0,
      ],
      13: [
        "Mô tơ đảo gió hỏng sau thời gian dài sử dụng",
        "Thay mô tơ và kiểm tra hành trình cánh gió",
        3,
      ],
      22: ["Mô tơ bị kẹt sau va đập", "Thay mô tơ đảo gió và kiểm tra trục", 3],
      18: ["Cuộn dây bơm xả bị đứt", "Thay bơm xả, kiểm tra độ kín", 2],
      27: ["Gioăng cửa bị rách", "Thay gioăng cửa và chạy thử với tải nhẹ", 1],
    }[n];
    const sku = data["Kho linh kiện"].filter((x) => x[4] === m)[index - 1]?.[0];
    let v = (await api("GET", route, techToken)).onsite;
    const command = async (action, input = {}) => {
      v = await api(
        "POST",
        route + "/onsite",
        techToken,
        { action, version: v.version, ...input },
        201,
      );
    };
    if (v.step === "DIAGNOSIS")
      await command("diagnose", {
        decision: n === 18 ? "COVERED" : "CHARGE",
        cause:
          n === 18
            ? "MANUFACTURING_DEFECT"
            : n === 22
              ? "ACCIDENTAL_DAMAGE"
              : "WEAR_AND_TEAR",
        diagnosis,
        plan,
        warehouseId,
        parts: sku ? [{ partId: id(sku), quantity: 1 }] : [],
      });
    if (n === 13) continue;
    if (n === 27) {
      if (v.step === "QUOTE")
        await command("reject", {
          reason: "Khách hàng cần xin duyệt chi phí thay gioăng trước khi sửa.",
        });
      continue;
    }
    if (v.step === "QUOTE")
      await command("sign", {
        signatureId: (await stamp("quote")).id,
        consent: true,
        signer,
        title: "Quản lý cơ sở",
        phone: "090486200" + sites.findIndex((x) => x[0] === s),
      });
    if (v.step === "SUBMITTING") await command("sync");
    if (n === 22) continue;
    if (v.step === "WAITING") {
      const ticketPath = I + "/part-requests/" + v.ticket.id;
      const ticket = await api("GET", ticketPath, inventory);
      if (ticket.fulfillmentStatus !== "FULLY_ISSUED")
        await api(
          "POST",
          ticketPath + "/fulfillments",
          inventory,
          {
            expectedVersion: ticket.version,
            lineId: ticket.lines[0].id,
            warehouseId,
            lotNumber: b + "-" + sku + "-" + day(-20).slice(0, 7),
            quantity: "1",
            custodianUserId: id(tech),
            handoverReference: code,
          },
          201,
          withKey("issueLot" + code),
        );
      await command("sync");
    }
    if (v.step === "READY") await command("start-repair");
    if (n === 18) continue;
    if (order.status !== "COMPLETED")
      await api("POST", route + "/complete", techToken, {
        signOff: {
          status: "SIGNED",
          signerName: signer,
          signerTitle: "Quản lý cơ sở",
          signatureAttachmentId: (await stamp("completion")).id,
        },
        problemDescription: title,
        rootCause: diagnosis,
        solution: plan,
        result: "RESOLVED",
        customerSummary: "Đã chạy thử và xác nhận máy hoạt động ổn định.",
      });
    if (n === 7) {
      const usages = await api(
        "GET",
        I + "/work-orders/" + order.id + "/parts",
        inventory,
      );
      const report = await api("GET", route + "/service-report", techToken);
      await api(
        "POST",
        I +
          "/work-order-parts/" +
          (usages.items || usages)[0].id +
          "/confirm-use",
        techToken,
        {
          quantity: "1",
          serviceReportId: report.id,
          customerReason: plan,
          removedPartDisposition: "RETURNED_TO_CUSTOMER",
          removedPartNote: "Đã trả van hỏng cho đại diện cơ sở.",
        },
        [200, 201],
        withKey("use" + code),
      );
    }
    await attachment(
      order,
      "REPORT",
      "bien-ban-" + code + ".pdf",
      "BK service report " + code + " - washing machine tested and accepted.",
      actor,
      "CUSTOMER",
    );
  }
}
async function extra() {
  const sku = "BK-DH-FTKB50ZVMV-3";
  const { inventory } = r.dbs;
  const order = await r.dbs.workorder.workOrder.findFirstOrThrow({
    where: { tenantId: tenant_id, title: "Kẹt cánh đảo sau va đập" },
  });
  const ticket = await inventory.partRequest.findFirstOrThrow({
    where: { tenantId: tenant_id, workOrderId: order.id },
  });
  if (
    !(await inventory.warehouseTransfer.count({
      where: { tenantId: tenant_id, partRequestId: ticket.id },
    }))
  )
    await api(
      "POST",
      I + "/warehouse-support",
      tokens[staff("INVENTORY_STAFF", "HCM")],
      {
        sourceWarehouseId: id("warehouseDN"),
        destinationWarehouseId: id("warehouseHCM"),
        partId: id(sku),
        partRequestId: ticket.id,
        quantity: "1",
        deliveryMode: "WAREHOUSE",
        lotNumber: "DN-" + sku + "-" + day(-20).slice(0, 7),
        urgent: true,
        reason: "Kho HCM thiếu mô tơ đảo gió cho máy BK-HCM-0022.",
      },
      201,
      withKey("support22"),
    );
  const A = "/api/assets";
  const lookup = async (n) =>
    r.dbs.asset.equipment.findFirstOrThrow({
      where: { tenantId: tenant_id, assetCode: machines[n - 1][0] },
    });
  const eq = await lookup(34),
    actor = tokens[staff("SERVICE_MANAGER", "HCM")];
  if (
    !(await r.dbs.asset.publicQrInquiry.count({
      where: { equipmentId: eq.id, tenantId: tenant_id },
    }))
  ) {
    const route = A + "/equipment/" + eq.id + "/qr-codes/public";
    if (!(await api("GET", route, actor)).enabled)
      await api("PUT", route, actor, { enabled: true });
    const qr = await r.dbs.asset.equipmentQrCode.findFirstOrThrow({
      where: { tenantId: tenant_id, equipmentId: eq.id, revokedAt: null },
    });
    const publicRoute = A + "/public/equipment-by-qr/" + qr.token;
    const { formToken } = await api("GET", publicRoute, null);
    await api(
      "POST",
      publicRoute + "/inquiries",
      null,
      {
        formToken,
        contactName: "Lâm Khánh Hà",
        contactPhone: "0904862068",
        description:
          "Xin tư vấn lịch vệ sinh điều hòa tại phòng làm việc tầng hai.",
        consent: true,
      },
      201,
    );
  }
  const pending = await lookup(5);
  const title = "Nhiệt độ ngăn mát thay đổi bất thường";
  let request = await r.dbs["service-request"].serviceRequest.findFirst({
    where: { tenantId: tenant_id, equipmentId: pending.id, title },
  });
  if (!request)
    request = await api(
      "POST",
      S,
      tokens[staff("CUSTOMER_ADMIN", "AV")],
      {
        equipmentId: pending.id,
        type: "REPAIR",
        priority: "NORMAL",
        title,
        description:
          "Sau giờ nghỉ trưa phát hiện nước uống không đủ lạnh. Chưa kiểm tra nhiệt độ thực tế.",
      },
      201,
    );
  const service = tokens[staff("SERVICE_MANAGER", "DN")];
  if (request.status === "NEW")
    request = await api("POST", S + "/" + request.id + "/review", service, {});
  if (request.status === "REVIEWING")
    await api("POST", S + "/" + request.id + "/request-info", service, {
      reason:
        "Vui lòng gửi ảnh mức điều chỉnh nhiệt độ và ghi nhận nhiệt độ trong ngăn mát sau hai giờ.",
    });
  const keeper = tokens[staff("INVENTORY_STAFF", "DN")];
  const correction = {
    warehouseId: id("warehouseDN"),
    partId: id(data["Kho linh kiện"][0][0]),
    quantity: "1",
  };
  await api(
    "POST",
    I + "/stock-transactions/adjust",
    keeper,
    {
      ...correction,
      direction: "ADJUST_OUT",
      reasonCode: "COUNT_VARIANCE",
      note: "Kiểm kê ca sáng thiếu một bộ lọc tại ô A-1-1.",
    },
    [200, 201],
    withKey("count-dn"),
  );
  const original = await inventory.stockTransaction.findFirstOrThrow({
    where: {
      tenantId: tenant_id,
      partId: correction.partId,
      warehouseId: correction.warehouseId,
      type: "ADJUST_OUT",
    },
  });
  await api(
    "POST",
    I + "/stock-transactions/adjust",
    keeper,
    {
      ...correction,
      direction: "ADJUST_IN",
      reasonCode: "CORRECTION",
      relatedTransactionId: original.id,
      note: "Kiểm đếm lại, đã tìm thấy bộ lọc để nhầm tại bàn đóng gói.",
    },
    [200, 201],
    withKey("correct-dn"),
  );
  const moved = await lookup(12);
  if (moved.locationId === location("MP1", "Phòng họp"))
    await api(
      "PATCH",
      A + "/equipment/" + moved.id + "/location",
      tokens[staff("CUSTOMER_SITE_MANAGER", "MP1")],
      { locationId: location("MP1", "Phòng làm việc") },
    );
  const report = await r.dbs.workorder.workOrder.findFirstOrThrow({
    where: { tenantId: tenant_id, workOrderNo: "WO-BK-0036" },
  });
  for (const visibility of ["CUSTOMER", "INTERNAL"])
    await attachment(
      report,
      "REPORT",
      "BK-0036-" + visibility + ".pdf",
      visibility === "CUSTOMER"
        ? "Service report BK-0036: Door hinges aligned. Seal verified."
        : "BK-0036 inspection: check upper hinge again during next visit.",
      actor,
      visibility,
    );
  const platform = tokens[staff("PLATFORM_ADMIN")],
    base = "/api/organization/platform/subscription-requests";
  for (const [i, legalName] of [
    "Điện máy Hải Châu",
    "Kỹ thuật Nam Phương",
  ].entries()) {
    const domain = i ? "namphuong.example" : "haichau.example";
    const email = "lienhe@" + domain;
    const find = async () =>
      (
        await api("GET", base + "?q=" + encodeURIComponent(email), platform)
      ).items.find((x) => x.contactEmail === email);
    if (await find()) continue;
    const contactName = i ? "Đỗ Minh Tiến" : "Trần Hương Giang";
    await api(
      "POST",
      "/api/organization/public/subscription-requests",
      null,
      {
        legalName,
        email,
        contactName,
        taxCode: "000086520" + i,
        phone: "090386208" + i,
        address: i ? "28 Lê Văn Sỹ, TP.HCM" : "65 Trần Phú, Đà Nẵng",
        adminName: contactName,
        adminEmail: "quantri@" + domain,
        needs:
          "Quản lý lịch bảo trì thiết bị điện lạnh cho các khách hàng doanh nghiệp.",
        estimatedEquipment: 450,
        estimatedUsers: 14,
        estimatedBranches: 2,
        consent: true,
      },
      201,
      withKey(domain),
    );
    if (i) {
      const record = await find();
      await api(
        "POST",
        base + "/" + record.id + "/reject",
        platform,
        {
          version: record.version,
          reason:
            "Doanh nghiệp xác nhận tạm hoãn triển khai đến kỳ ngân sách sau.",
        },
        201,
      );
    }
  }
}
// Shared by a new installation and the in-place v2 upgrade.
async function siteExamples() {
  const { receipts, forward, direct } = data["Quản lý cơ sở"];
  const db = r.dbs["service-request"];
  const devices = new Map();
  for (const code of receipts) {
    const { manager, siteManager } = context(code);
    const eq = await r.dbs.asset.equipment.findFirstOrThrow({
      where: { tenantId: tenant_id, assetCode: code },
    });
    devices.set(code, eq.id);
    const path = "/api/assets/equipment/" + eq.id;
    const actor = tokens[siteManager];
    await api("GET", path, actor);
    const receipt = await r.dbs.asset.equipmentHistory.findFirst({
      where: {
        tenantId: tenant_id,
        equipmentId: eq.id,
        eventType: "CUSTOMER_RECEIPT_CONFIRMED",
      },
    });
    if (!receipt && eq.status === "OUT_OF_SERVICE")
      await api("POST", path + "/confirm-receipt", actor, {}, [200, 201]);
    if (!(await api("GET", path, tokens[manager])).hasActiveQr)
      await api("POST", path + "/qr-codes", tokens[manager], {}, 201);
    console.log("Received", code);
  }
  const [, code] = data["Báo lỗi"].find(([key]) => key === forward);
  const issue = await db.customerIssueReport.findFirstOrThrow({
    where: { tenantId: tenant_id, reportCode: forward },
  });
  assert.equal(issue.customerSiteId, id(context(code).s));
  if (issue.status === "PENDING") {
    await api(
      "POST",
      S + "/issue-reports/" + issue.id + "/forward",
      tokens[context(code).siteManager],
      {
        title: issue.title,
        description: issue.description,
        type: "REPAIR",
        priority: "HIGH",
      },
      201,
    );
  }
  const equipmentId = devices.get(direct.code);
  assert(equipmentId);
  const requesterId = context(direct.code).siteManager;
  const existing = await db.serviceRequest.findFirst({
    where: {
      tenantId: tenant_id,
      equipmentId,
      requesterId,
      title: direct.title,
    },
  });
  if (!existing)
    await api(
      "POST",
      S,
      tokens[requesterId],
      {
        equipmentId,
        title: direct.title,
        description: direct.description,
        type: "REPAIR",
      },
      201,
    );
  console.log("Site requests ready");
}
const { slot, enrichDemo } = require("./v4.cjs")({
  r,
  api,
  data,
  tokens,
  tenantId: tenant_id,
  admin,
  context,
  id,
  branch,
  machines,
  S,
  W,
  day,
});

async function verify(upgrading) {
  for (const c of ["AV", "MP", "GL", "HL"]) {
    const token = tokens[staff("CUSTOMER_ADMIN", c)];
    const issues = await api("GET", S + "/issue-reports?pageSize=100", token);
    assert(issues.items.length >= 6);
    const assets = await api(
      "GET",
      "/api/assets/equipment?pageSize=100",
      token,
    );
    assert.equal(assets.items.length, 10);
    assert(assets.items.every((x) => x.customerId === customer(c)));
  }
  for (const b of ["DN", "HCM"]) {
    const actor = tokens[staff("SERVICE_MANAGER", b)];
    const notices = await api("GET", "/api/notifications", actor);
    if (!upgrading && notices.items[0] && !notices.items[0].readAt)
      await api(
        "PATCH",
        "/api/notifications/" + notices.items[0].id + "/read",
        actor,
        {},
        [200, 204],
      );
  }
  console.log("Customer scopes OK");
}

async function runSeed() {
  try {
    await main();
  } finally {
    try {
      if (r.base) {
        await r.idle();
        for (const refreshToken of sessions)
          await api(
            "POST",
            "/api/identity/auth/logout",
            null,
            { refreshToken },
            204,
          );
      }
    } finally {
      await r.close();
    }
  }
}
runSeed()
  .then(() => {
    console.log("BK ready");
    process.exit(0);
  })
  .catch((e) => {
    console.error(
      e.message.replace(
        /equipment-by-qr\/[^/ ]+/g,
        "equipment-by-qr/[redacted]",
      ),
    );
    process.exit(1);
  });
