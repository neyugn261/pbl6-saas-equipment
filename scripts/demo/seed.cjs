const { repairDemoSnapshots, refreshCases } = require("./onsite-cutover.cjs");
const { seedTechnicianCalendar, visits, interval } = require('./technician-calendar.cjs');
const { seedBatchCommitments } = require('./batch-commitments.cjs');
const { seedInternalIssues } = require('./internal-issues.cjs');
const { seedApplianceCatalogue } = require('./appliance-packages.cjs');
const { seedPlatformSubscriptions } = require('./platform-subscriptions.cjs');
const { seedPublicOnboarding } = require('./public-onboarding.cjs');
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const path = require("node:path");
const { DemoRuntime, names, req, run, root } = require("./runtime.cjs");
const catalog = require("./catalog.cjs");
const { refreshOwnedLabels, logs: seedLogs } = require("./labels.cjs");
const { seedAdministrationCases, seedStaffInvitationBranches, verifyAdministrationCases } = require("./vendor-administration.cjs");
const loginAccounts = [
  ...catalog.users,
  ...catalog.administration.staffInvitations.filter((row) => row.status === "ACTIVE"),
];
const staffInvitationsKey = "administration:staff-invitations";
const A = "/api/assets",
  W = "/api/workorders",
  M = "/api/maintenance",
  I = "/api/inventory",
  S = "/api/service-requests";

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
async function seed(options = {}) {
  const r = new DemoRuntime(options);
  const sessions = new Map();
  const api = (...args) => r.api(...args);
  const token = (email) => {
    assert.ok(sessions.has(email), "Missing demo session: " + email);
    return sessions.get(email).accessToken;
  };
  const manager = (branch) =>
    token(
      branch === "HCM"
        ? "service.manager@demo.local"
        : "service.manager.dn@demo.local",
    );
  const inventory = (branch) =>
    token(
      branch === "HCM" ? "inventory@demo.local" : "inventory.dn@demo.local",
    );
  const customer = (eq) =>
    token(
      catalog.equipment.find((e) => e.id === eq).customerId ===
        catalog.customers[0].id
        ? "customer.admin@demo.local"
        : "factory.admin@demo.local",
    );
  const ownerSeed = (service, ...args) =>
    run(["--dir", "apps/" + service + "-service", ...args]);
  let successful = false;
  try {
    await r.preflight();
    for (const name of names)
      process.env[name.replaceAll("-", "_").toUpperCase() + "_DATABASE_URL"] =
        r.urls[name];
    await run(["db:migrate"]);
    if (options.reset) await r.reset();
    await ownerSeed("organization", "db:seed:plans");
    await r.start();
    await r.idle();
    for (const name of names) await refreshOwnedLabels(r.dbs[name], name);
    console.log("1/6 Identity and Organization");
    r.state.markers ||= {};
    const seedStaffInvitations = !r.state.markers[staffInvitationsKey];
    await ownerSeed("identity", "exec", "prisma", "db", "seed", "--", "--dev",
      ...(seedStaffInvitations ? ["--staff-invitations"] : []));
    await ownerSeed("organization", "exec", "prisma", "db", "seed");
    await ownerSeed("identity", "recipient:bootstrap", catalog.tenant.id);
    await r.idle();
    for (const u of options.strict ? loginAccounts : catalog.users) {
      // A previous demo may have replaced or revoked this assignment.
      if (u.role === 'CUSTOMER_SITE_MANAGER' && !options.strict) continue;
      const login = await api("POST", "/api/identity/auth/login", null, {
        ...(u.userType === "PLATFORM_STAFF"
          ? {}
          : { tenantCode: catalog.tenant.code }),
        email: u.email,
        password: process.env.SEED_DEMO_PASSWORD,
      });
      sessions.set(u.email, login);
    }
    const admin = token("tenant.admin@demo.local");
    if (seedStaffInvitations) {
      await seedStaffInvitationBranches(r, admin);
      r.state.markers[staffInvitationsKey] = true;
      r.save();
    }
    console.log("2/6 Equipment, QR and imported batch commitments");
    process.env.ASSET_SEED_ACTOR_ID = sessions.get('tenant.admin@demo.local').user.id;
    await ownerSeed("asset", "exec", "prisma", "db", "seed");
    await repairDemoSnapshots(r.dbs);
    await refreshCases(r.dbs, r.state.cases);
    for (const eq of catalog.equipment) {
      const mark = "qr:" + eq.id;
      if (!r.state.markers[mark]) {
        const row = await api("GET", A + "/equipment/" + eq.id, manager("HCM"));
        if (!row.hasActiveQr)
          await api(
            "POST",
            A + "/equipment/" + eq.id + "/qr-codes",
            manager("HCM"),
            {},
            201,
          );
        r.state.markers[mark] = true;
        r.save();
      }
    }
    await seedBatchCommitments(r, manager);
    await seedApplianceCatalogue(r, manager);
    console.log("3/6 Technicians, skills, warehouses and initial stock");
    await ownerSeed("workorder", "exec", "node", "scripts/seed-dev.cjs");
    await ownerSeed("inventory", "exec", "node", "dist/demo/seed-dev.js");
    const assigned = await api("GET", I + "/warehouse-assignments", admin);
    for (const warehouse of catalog.warehouses) {
      const user = sessions.get(warehouse.email)?.user;
      assert.ok(user, "Missing demo warehouse staff");
      const current = assigned.find((a) => a.userId === user.id);
      if (current) {
        assert.equal(current.warehouseId, warehouse.id,
          "Demo staff has been reassigned; preserve the assignment and reconcile demo stock manually");
        continue;
      }
      await api("PUT", `${I}/warehouse-assignments/${user.id}`, admin, {
        warehouseId: warehouse.id,
        reason: "Phân công ban đầu cho dữ liệu minh họa",
      });
    }
    for (const warehouse of catalog.warehouses)
      for (const part of catalog.parts) {
        const mark = "threshold:" + warehouse.id + ":" + part.id;
        if (r.state.markers[mark]) continue;
        await api(
          "PUT",
          `${I}/warehouses/${warehouse.id}/stocks/${part.id}`,
          token(warehouse.email),
          { minQuantity: part.minimum },
        );
        r.state.markers[mark] = true;
        r.save();
      }
    await r.idle();
    r.state.cases ||= {};
    const keyFor = (text) => {
      const bytes = createHash("sha256")
        .update("pbl6-demo-v2:" + text)
        .digest("hex")
        .slice(0, 32);
      return `${bytes.slice(0, 8)}-${bytes.slice(8, 12)}-4${bytes.slice(13, 16)}-8${bytes.slice(17, 20)}-${bytes.slice(20)}`;
    };
    const withKey = (text) => ({ "Idempotency-Key": keyFor(text) });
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
      const requestUpload = (key) => api(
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
        throw new Error(`MinIO demo file upload failed (HTTP ${response.status}, ${code || 'unknown'})`);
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
    async function prepareCase(fixture) {
      const actor = manager(fixture.branch),
        portal = customer(fixture.equipmentId);
      const matches = await api(
        "GET",
        `${S}?q=${encodeURIComponent(fixture.title)}&pageSize=100`,
        admin,
      );
      let sr = matches.items.find((row) => row.title === fixture.title);
      const journal = r.state.cases[fixture.key];
      if (journal?.id) sr = await api("GET", S + "/" + journal.id, admin);
      // The cutover returns the old portal quote to REVIEWING. Only resume
      // this exact journalled fixture, never an operator's own request.
      const retiredQuote = fixture.target === "ESTIMATE" && journal?.id &&
        !journal.workOrderId && sr?.onsite && sr.status === "REVIEWING" &&
        sr.equipmentId === fixture.equipmentId && sr.title === fixture.title;
      if (sr && journal?.done !== false && !retiredQuote) return sr;
      r.state.cases[fixture.key] = { id: sr?.id, done: false };
      r.save();
      if (!sr)
        sr = await api(
          "POST",
          S,
          portal,
          {
            equipmentId: fixture.equipmentId,
            type: "REPAIR",
            priority: fixture.target === "IN_PROGRESS" ? "HIGH" : "NORMAL",
            title: fixture.title,
            description: fixture.description,
          },
          201,
        );
      r.state.cases[fixture.key].id = sr.id;
      r.save();
      const srRoute = S + "/" + sr.id;
      if (fixture.target === "NEW") {
        r.state.cases[fixture.key] = { id: sr.id, done: true };
        r.save();
        return sr;
      }
      if (sr.status === "NEW")
        sr = await api("POST", srRoute + "/review", actor, {});
      const eq = catalog.equipment.find((e) => e.id === fixture.equipmentId);
      let orders = await api(
        "GET",
        `${W}/work-orders?serviceRequestId=${sr.id}`,
        actor,
      );
      let order =
        orders.items[0] ||
        (await api(
          "POST",
          W + "/work-orders",
          actor,
          { serviceRequestId: sr.id, type: "REPAIR" },
          201,
        ));
      const techEmail =
        fixture.branch === "HCM"
          ? fixture.target === "IN_PROGRESS"
            ? "technician@demo.local"
            : "technician.hcm02@demo.local"
          : "technician.dn02@demo.local";
      const techToken = token(techEmail);
      const tech = await api("GET", W + "/technicians/me", techToken);
      if (order.status === "CREATED")
        order = await api(
          "POST",
          `${W}/work-orders/${order.id}/assign`,
          actor,
          { technicianId: tech.id, ...interval(r.state.date, fixture.target === "CLOSED" ? 10 : 14) },
        );
      if (order.status === "ASSIGNED")
        order = await api(
          "POST",
          `${W}/work-orders/${order.id}/accept`,
          techToken,
          {},
        );
      if (order.status === "ACCEPTED")
        order = await api(
          "POST",
          `${W}/work-orders/${order.id}/start`,
          techToken,
          {},
        );
      const woRoute = `${W}/work-orders/${order.id}`;
      const logs = await api("GET", woRoute + "/logs", actor);
      for (const note of fixture.target === "ESTIMATE" ? seedLogs.slice(0, 1) : seedLogs)
        if (
          !(Array.isArray(logs) ? logs : logs.items).some(
            (log) => log.note === note,
          )
        )
          await api("POST", woRoute + "/logs", actor, { note }, 201);
      const stamp = (kind) => attachment(order, "WORK_ORDER", "signature-" + kind + "-demo.png",
        require("node:fs").readFileSync(path.join(__dirname, kind + ".png")), techToken, "INTERNAL");
      const dn = fixture.branch === "DN";
      const warehouseId = catalog.warehouses[dn ? 1 : 0].id;
      const partId = catalog.parts[dn ? 1 : 0].id;
      let visit = (await api("GET", woRoute, techToken)).onsite;
      const command = async (action, input = {}) => {
        visit = await api("POST", woRoute + "/onsite", techToken,
          { action, version: visit.version, ...input }, 201);
      };
      if (visit.step === "DIAGNOSIS") {
        const covered = eq.warranty === "CURRENT";
        await command("diagnose", {
          decision: covered ? "COVERED" : "CHARGE",
          cause: covered ? "MANUFACTURING_DEFECT" : "MISUSE",
          diagnosis: dn ? "Cầu chì bảo vệ hỏng do quá tải." : fixture.target === "CLOSED" ? "Đầu nối nguồn bị lỏng." : "Bộ lọc bị biến dạng.",
          plan: dn ? "Thay cầu chì và kiểm tra tải." : fixture.target === "CLOSED" ? "Cố định đầu nối và chạy thử." : "Thay bộ lọc và kiểm tra lưu lượng nước.",
          warehouseId, parts: !dn && fixture.target === "CLOSED" ? [] : [{ partId, quantity: fixture.target === "ESTIMATE" ? 1 : 2 }],
        });
      }
      if (fixture.target === "ESTIMATE") {
        assert.equal(visit.step, "QUOTE");
        r.state.cases[fixture.key] = { id: sr.id, workOrderId: order.id, done: true };
        r.save();
        return sr;
      }
      if (visit.step === "QUOTE") {
        await command("sign", { signatureId: (await stamp("quote")).id, consent: true,
          signer: "Khách hàng demo", title: "Đại diện", phone: "0900000000" });
      }
      if (visit.step === "SUBMITTING") await command("sync");
      if (visit.step === "WAITING") {
        const route = I + "/part-requests/" + visit.ticket.id;
        const staff = inventory(fixture.branch);
        const ticket = await api("GET", route, staff);
        if (ticket.fulfillmentStatus !== "FULLY_ISSUED")
          await api("POST", route + "/fulfillments", staff, {
            expectedVersion: ticket.version, lineId: ticket.lines[0].id, warehouseId,
            quantity: "2", custodianUserId: sessions.get(techEmail).user.id,
            handoverReference: fixture.key,
          }, 201, withKey(fixture.key + ":issue"));
        await command("sync");
      }
      if (visit.step === "READY") await command("start-repair");
      if (fixture.target === "IN_PROGRESS") {
        await attachment(
          order,
          "WORK_ORDER",
          "kiem-tra-ky-thuat.pdf",
          "HCM refrigerator inspection - internal technician notes.",
          actor,
          "INTERNAL",
        );
      } else {
        if (fixture.branch === "DN" && order.status !== "COMPLETED") {
          const usages = await api(
            "GET",
            `${I}/work-orders/${order.id}/parts`,
            inventory("DN"),
          );
          const usage = (Array.isArray(usages) ? usages : usages.items)[0];
          assert.ok(usage, "Issued demo part must have a usage");
          await api(
            "POST",
            `${I}/work-order-parts/${usage.id}/return`,
            inventory("DN"),
            {
              quantity: "1",
              condition: "GOOD",
              note: "Trả một cầu chì chưa sử dụng",
            },
            200,
            withKey(fixture.key + ":return"),
          );
        }
        if (order.status !== "COMPLETED")
          order = await api("POST", woRoute + "/complete", techToken, {
            signOff: { status: "SIGNED", signerName: "Khách hàng demo", signerTitle: "Đại diện", signatureAttachmentId: (await stamp("completion")).id },
            problemDescription:
              fixture.branch === "HCM"
                ? "Nguồn cấp điều hòa không ổn định."
                : "Cầu chì bảo vệ tủ lạnh bị đứt.",
            rootCause: visit.proposal.diagnosis,
            solution: visit.proposal.plan,
            result: "RESOLVED",
            customerSummary:
              "Thiết bị đã hoạt động ổn định sau sửa chữa và kiểm tra.",
          });
        if (fixture.branch === "DN") {
          const usages = await api(
            "GET",
            `${I}/work-orders/${order.id}/parts`,
            inventory("DN"),
          );
          const usage = (Array.isArray(usages) ? usages : usages.items)[0];
          const report = await api(
            "GET",
            woRoute + "/service-report",
            techToken,
          );
          await api(
            "POST",
            `${I}/work-order-parts/${usage.id}/confirm-use`,
            techToken,
            {
              quantity: "1",
              serviceReportId: report.id,
              customerReason: "Thay cầu chì bị đứt để khôi phục nguồn tủ lạnh.",
              removedPartDisposition: "RETURNED_TO_CUSTOMER",
              removedPartNote: "Đã bàn giao cầu chì hỏng cho khách hàng.",
            },
            [200, 201],
            withKey(fixture.key + ":use"),
          );
        }
        await r.wait(
          async () =>
            (await api("GET", srRoute, portal)).status === "CLOSED",
          "request resolution",
        );
        await attachment(
          order,
          "REPORT",
          `bien-ban-${fixture.branch.toLowerCase()}.pdf`,
          `${fixture.branch} service report - repaired, tested and accepted by customer.`,
          actor,
          "CUSTOMER",
        );
      }
      r.state.cases[fixture.key] = {
        id: sr.id,
        workOrderId: order.id,
        done: true,
      };
      r.save();
      return sr;
    }
    console.log("4/6 Six service requests, estimates and repair Work Orders");
    for (const fixture of catalog.cases) await prepareCase(fixture);
    console.log(
      "5/6 Maintenance plans, real scheduler and registration history",
    );
    await ownerSeed("maintenance", "exec", "node", "scripts/seed-dev.cjs");
    if (!r.state.markers.scheduler) {
      const { SchedulerService } = req("maintenance")(
        path.join(
          root,
          "apps/maintenance-service/dist/scheduler/scheduler.service.js",
        ),
      );
      await r.apps.maintenance
        .get(SchedulerService)
        .tick(r.state.date, catalog.tenant.id);
      await r.wait(
        async () =>
          (
            await api("GET", M + "/maintenance-tasks?pageSize=100", admin)
          ).items.filter(
            (t) =>
              catalog.plans.some((p) => p.id === t.maintenancePlanId) &&
              t.workOrderId,
          ).length === 2,
        "two scheduled maintenance Work Orders",
      );
      const tasks = await api(
        "GET",
        M + "/maintenance-tasks?planId=" + catalog.plans[1].id,
        admin,
      );
      const orderId = tasks.items[0].workOrderId;
      const order = await api("GET", W + "/work-orders/" + orderId, admin);
      if (order.status === "CREATED") {
        const tech = await api(
          "GET",
          W + "/technicians/me",
          token("technician.dn01@demo.local"),
        );
        await api("POST", `${W}/work-orders/${orderId}/assign`, manager("DN"), {
          technicianId: tech.id,
          ...interval(tasks.items[0].scheduledDate, 8),
        });
      }
      r.state.markers.scheduler = true;
      r.save();
    }
    await r.idle();
    console.log(
      "6/6 Verify tenant, branch, customer, inventory and notifications",
    );
    await seedAdministrationCases(r, admin, manager("DN"));
    const hospitalToken = token("customer.admin@demo.local");
    const [hospitalAssets, siteManagers] = await Promise.all([
      api("GET", A + "/equipment?pageSize=100", hospitalToken),
      api("GET", "/api/identity/site-managers", hospitalToken),
    ]);
    await seedInternalIssues(r.dbs["service-request"], {
      equipment: hospitalAssets.items, managers: siteManagers, cases: r.state.cases,
      admin: sessions.get("customer.admin@demo.local").user,
      member: sessions.get("customer.user@demo.local").user,
      strict: options.strict,
    });
    await seedTechnicianCalendar(r, admin, manager, token);
    await seedPlatformSubscriptions(r, token("platform.admin@pbl6.local"));
    await seedPublicOnboarding(r, token("platform.admin@pbl6.local"));
    await r.idle();
    for (const name of names) await refreshOwnedLabels(r.dbs[name], name);
    const result = await verify(r, sessions, options.strict);
    r.state.complete = true;
    r.state.summary = result;
    r.save();
    successful = true;
    console.log(
      JSON.stringify(
        {
          status: "READY",
          ...result,
          accounts: loginAccounts.map((u) => ({
            email: u.email,
            role: u.role,
            branch:
              catalog.branches.find((b) => b.id === u.branchId)?.code || null,
          })),
        },
        null,
        2,
      ),
    );
    return result;
  } finally {
    if (!successful)
      console.error(
        "Seed interrupted. Re-run demo:seed to resume recorded unfinished cases; completed cases are preserved.",
      );
    await r.close();
  }
}
async function verify(r, sessions, strict = false) {
  const api = (...args) => r.api(...args),
    get = (email) => sessions.get(email).accessToken;
  const admin = get("tenant.admin@demo.local");
  const [
    branches,
    customers,
    equipment,
    requests,
    orders,
    techs,
    parts,
    warehouses,
    stocks,
    plans,
    tasks,
  ] = await Promise.all([
    api("GET", "/api/organization/branches?pageSize=100", admin),
    api("GET", "/api/organization/customers?pageSize=100", admin),
    api("GET", A + "/equipment?pageSize=100", admin),
    api("GET", S + "?pageSize=100", admin),
    api("GET", W + "/work-orders?pageSize=100", admin),
    api("GET", W + "/technicians?pageSize=100", admin),
    api("GET", I + "/parts?pageSize=100", admin),
    api("GET", I + "/warehouses?pageSize=100", admin),
    api("GET", I + "/stocks?pageSize=100", admin),
    api("GET", M + "/maintenance-plans?pageSize=100", admin),
    api("GET", M + "/maintenance-tasks?pageSize=100", admin),
  ]);
  const counts = {
    branches: branches.total,
    customers: customers.total,
    equipment: equipment.total,
    requests: requests.total,
    workOrders: orders.total,
    technicians: techs.total,
    parts: parts.total,
    warehouses: warehouses.total,
    stocks: stocks.total,
    maintenancePlans: plans.total,
    maintenanceTasks: tasks.total,
  };
  require('./reception-fixtures.cjs').verifyReceptionEquipment(equipment.items);
  for (const fixture of catalog.plans) {
    const plan = plans.items.find(row => row.id === fixture.id);
    const source = catalog.equipment.find(row => row.id === fixture.equipmentId);
    const reception = require('./reception-fixtures.cjs').receptionFor(source, r.state.date);
    assert.ok(plan && plan.commitmentId, `${fixture.name}: missing lot-to-plan mapping`);
    assert.equal(plan.termMode, 'COMMITMENT');
    assert.equal(plan.maxOccurrences, reception.selected.body.occurrenceCount);
    assert.deepEqual(plan.fixedDates, reception.fixedDates);
    assert.equal(plan.endDate, reception.commitment.maintenance.snapshot.endDate);
  }
  const expected = {
    branches: 2,
    customers: 3,
    equipment: 12,
    requests: catalog.cases.length + visits.length,
    workOrders: 6 + visits.length,
    technicians: 4,
    parts: 3,
    warehouses: 2,
    stocks: 6,
    maintenancePlans: 8,
    maintenanceTasks: 2,
  };
  for (const [key, value] of Object.entries(expected)) {
    if (strict) assert.equal(counts[key], value, key);
    else assert.ok(counts[key] >= value, key);
  }
  for (const [i, email] of [
    "service.manager@demo.local",
    "service.manager.dn@demo.local",
  ].entries()) {
    const actor = get(email),
      branch = catalog.branches[i];
    assert.equal(
      (await api("GET", "/api/organization/staff/me/branch", actor)).branch?.id,
      branch.id,
    );
    for (const route of [S, W + "/work-orders", I + "/warehouses"])
      assert.ok(
        (await api("GET", route + "?pageSize=100", actor)).items.every(
          (row) => row.branchId === branch.id,
        ),
      );
    const foreign = requests.items.find((row) => row.branchId !== branch.id);
    if (foreign) await api("GET", S + "/" + foreign.id, actor, undefined, 404);
    assert.ok(
      (await api("GET", "/api/notifications", actor)).total > 0,
      "Manager inbox must contain real notifications",
    );
  }
  const hospital = get("customer.admin@demo.local"),
    factory = get("factory.admin@demo.local");
  for (const [actor, customerId] of [
    [hospital, catalog.customers[0].id],
    [factory, catalog.customers[1].id],
  ]) {
    assert.ok(
      (await api("GET", A + "/equipment?pageSize=100", actor)).items.every(
        (eq) => eq.customerId === customerId,
      ),
    );
    const foreign = equipment.items.find((eq) => eq.customerId !== customerId);
    await api("GET", A + "/equipment/" + foreign.id, actor, undefined, 404);
  }
  if (strict) {
    await verifyAdministrationCases(r, get("platform.admin@pbl6.local"), admin);
    const branchIds = new Set(branches.items.filter(b => b.status === "ACTIVE").map(b => b.id));
    for (const item of [...requests.items, ...orders.items])
      assert.ok(branchIds.has(item.branchId), "Demo request or order without an active branch: " + item.id);
    const factoryUnit = equipment.items.find(row => row.assetCode === catalog.administration.factoryAssetCode);
    assert.ok(factoryUnit);
    assert.ok(!requests.items.some(row => row.equipmentId === factoryUnit.id), "Factory handover must not create a request");
    const routing = await api("GET", A + "/equipment/" + factoryUnit.id + "/responsibility", admin);
    assert.equal(routing.soldBranchId, catalog.administration.factorySoldBranchId);
    assert.equal(routing.effectiveBranchId, catalog.administration.factorySite.defaultServicingBranchId);
    for (const visit of visits) {
      const tech = catalog.technicians.find(t => t.employeeCode === visit.code);
      const entry = r.state.calendar.visits[visit.code];
      const order = orders.items.find(o => o.id === entry.workOrderId);
      assert.equal(order?.currentTechnicianId, tech.id, visit.code);
      assert.equal(order.branchId, tech.branchId);
      assert.equal(order.serviceRequestId, entry.requestId);
      assert.equal(order.status, 'ASSIGNED');
      assert.ok(Date.parse(order.scheduledEnd) > Date.parse(order.scheduledStart));
      assert.equal(requests.items.find(s => s.id === entry.requestId)?.status, 'PROCESSING');
    }
    const balances = [
      ["12.00", "20.00", "0.00"],
      ["8.00", "2.00", "6.00"],
    ];
    for (const [wi, warehouse] of catalog.warehouses.entries())
      for (const [pi, part] of catalog.parts.entries()) {
        const stock = stocks.items.find(
          (s) => s.warehouseId === warehouse.id && s.partId === part.id,
        );
        assert.equal(Number(stock.quantity).toFixed(2), balances[wi][pi]);
      }
    for (const fixture of catalog.cases) {
      const row = requests.items.find((s) => s.title === fixture.title);
      assert.equal(
        row.status,
        {
          NEW: "NEW",
          IN_PROGRESS: "PROCESSING",
          CLOSED: "CLOSED",
          ESTIMATE: "PROCESSING",
        }[fixture.target],
      );
    }
  }
  return { tenant: catalog.tenant.code, counts, date: r.state.date };
}
module.exports = { seed, verify, pdf };
if (require.main === module)
  seed({
    reset: process.argv.includes("--reset"),
    test: process.argv.includes("--test"),
    strict: process.argv.includes("--strict"),
  }).catch((error) => {
    console.error("Demo seed failed: " + error.message);
    process.exitCode = 1;
  });
