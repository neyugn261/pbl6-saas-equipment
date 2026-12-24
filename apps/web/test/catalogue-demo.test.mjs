import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import appliances from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import scenario from "../../../scripts/demo/catalogue-walkthrough.json" with { type: "json" };
import { webTab, hooks, nodes } from "./helpers/web-tab.mjs";
import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
const require = createRequire(import.meta.url),
  seed = require("../../../scripts/demo/catalog.cjs");
const tab = webTab(async () => {
    throw Error("Unexpected fetch");
  }),
  demo = loadCatalogueDemo(tab);

test("demo package creation skips existing codes, retries missing models and guards double clicks", async () => {
  const h = hooks();
  const [tv, fridge, washer] = demo.demoPackages;
  const saved = new Map([[tv.code, "ACTIVE"], [fridge.code, "RETIRED"]]);
  const posts = [];
  let missing = true;
  const api = {
    async assetM2(path) {
      const modelCode = new URL(path, "http://localhost").searchParams.get("q");
      const model = { modelCode, id: modelCode, status: "ACTIVE" };
      return { items: missing && modelCode === washer.modelCode ? [] : [model] };
    },
    async maintenance(path, options) {
      const item = demo.demoPackages.find((p) => path.endsWith("/" + p.modelCode));
      if (!options) return { items: saved.has(item.code)
        ? [{ code: item.code, status: saved.get(item.code), revision: 1 }] : [] };
      posts.push(options.body);
      saved.set(item.code, "ACTIVE");
    },
  };
  const { DemoPackageButton } = tab.load("routes/DemoPackageButton.tsx", {
    react: h.react, "react/jsx-runtime": h.jsx,
    "../api/client": { api }, "../auth/session": tab.session,
    "../features/equipment/catalogue-demo": demo,
    "./administration-ui": { AdminDialog: "dialog" },
    "./registration-data": { errorText: (error) => error.message },
  });
  const render = () => h.render(DemoPackageButton, { onCreated() {} });
  const click = (label) => nodes(render(), (n) => n.props.children === label)[0].props.onClick;
  click("Tạo gói bảo trì demo")();
  const run = click("Tạo các gói còn thiếu");
  await run();
  assert.equal(posts.length, 0);
  assert.equal(nodes(render(), (n) => n.props.className === "m1-error").length, 2);
  missing = false;
  saved.delete(fridge.code);
  await Promise.all([run(), run()]);
  assert.deepEqual(posts.map((p) => p.code), ["BT-DD-FR-TOS-01-6T", "BT-DD-WM-ELE-01-6T"]);
  assert.ok(posts.every((p) => p.expectedRevision === 0 && p.body.price === "600000"));
  assert.equal(nodes(render(), (n) => n.props.role === "status").length, 1);
  for (const item of demo.demoPackages) {
    const body = demo.demoPackageBody(item);
    assert.equal(body.occurrenceCount, item === tv ? 4 : 2);
    assert.equal(body.plans[0].occurrences.length, body.occurrenceCount);
    assert.equal(body.plans[0].checklist.length, 3);
  }
});

test("file 1 demonstrates new taxonomy/models separately from the seeded catalogue and includes one unchanged replay", () => {
  const rows = demo.catalogueDemoWorkbook()[0].rows;
  const fresh = (field) =>
    [...new Set(rows.map((row) => row[field]))].filter(
      (code) => !appliances.some((row) => row[field] === code),
    );
  assert.equal(rows.length, 4);
  assert.equal(fresh("manufacturerCode").length, 2);
  assert.equal(fresh("categoryCode").length, 1);
  assert.equal(fresh("modelCode").length, 3);
  assert.equal(
    rows.filter((row) =>
      appliances.some((old) => old.modelCode === row.modelCode),
    ).length,
    1,
  );
  assert.ok(
    rows.every(
      (row) => !("serialNumber" in row) && !("maintenancePackageCode" in row),
    ),
  );
});
test("file 2 references configured model/package keys and uses only existing sites and includes one pending receipt", () => {
  const book = demo.handoverDemoWorkbook(),
    customers = book[0].rows,
    devices = book[1].rows;
  const models = [...appliances, ...scenario.newModels],
    plans = book.find((sheet) => sheet.name === "Gói cần tạo trước").rows;
  assert.equal(devices.length, 6);
  assert.equal(new Set(devices.map((row) => row.serialNumber)).size, 6);
  assert.ok(
    devices.every(
      (row) =>
        /^\d{12}$/.test(row.serialNumber) &&
        models.some(
          (m) =>
            m.modelCode === row.modelCode &&
            m.manufacturerCode === row.manufacturerCode &&
            m.categoryCode === row.categoryCode,
        ),
    ),
  );
  assert.equal(devices.filter((row) => row.maintenancePackageCode).length, 5);
  assert.ok(
    devices
      .filter((row) => !row.maintenancePackageCode)
      .every(
        (row) =>
          !row.maintenancePackageRevision && row.maintenanceStatus === "NO",
      ),
  );
  assert.equal(plans.length, 3);
  for (const row of devices.filter((row) => row.maintenancePackageCode)) {
    assert.ok(
      plans.some((plan) => plan["Mã gói"] === row.maintenancePackageCode) ||
        row.modelCode === "DD-TV-SAM-01",
    );
  }
  assert.equal(customers.length, 2);
  for (const ref of customers) {
    const customer = seed.customers.find(c => c.code === ref.customerCode);
    const site = seed.sites.find(s => s.customerId === customer.id && s.code === ref.siteCode);
    assert.equal(ref.customerName, customer.name);
    assert.equal(ref.siteName, site.name);
    assert.equal(ref.siteAddress, site.address);
    const assigned = devices.filter(d => d.customerCode === customer.code && d.siteCode === site.code);
    assert.equal(assigned.length, 3);
    for (const device of assigned) {
      let parentId = null;
      for (const node of device.locationPath.split('>')) {
        const [type, code, name] = node.split('|');
        const match = seed.locations.find(l => l.customerSiteId === site.id && l.code === code);
        assert.equal(match.parentId, parentId);
        assert.equal(match.type, type);
        assert.equal(match.name, name);
        parentId = match.id;
      }
      assert.equal(seed.locations.find(l => l.id === parentId).code, device.locationCode);
    }
  }
    const waiting = devices.filter(d => d.sellerHandoverStatus === 'PENDING');
    assert.equal(waiting.length, 1);
    assert.equal(waiting[0].actualHandoverDate, '');
  const xml = new TextDecoder().decode(
    tab.load("features/equipment/spreadsheet.ts").makeXlsxWorkbook(book),
  );
  assert.ok(xml.includes(">000009260001</t>"));
  assert.ok(!xml.includes("customerAdminEmail"));
});
test("every seeded customer/contact email has its corresponding login and customer membership fixture", () => {
  const customers = [...seed.customers, seed.administration.customer];
  for (const customer of customers)
    assert.ok(
      seed.users.some(
        (user) =>
          user.email === customer.email &&
          user.customerId === customer.id &&
          user.role === "CUSTOMER_ADMIN",
      ),
      customer.code,
    );
  for (const contact of [...seed.contacts, seed.administration.contact])
    assert.ok(
      seed.users.some(
        (user) =>
          user.email === contact.email &&
          user.customerId === contact.customerId,
      ),
      contact.email,
    );
});
