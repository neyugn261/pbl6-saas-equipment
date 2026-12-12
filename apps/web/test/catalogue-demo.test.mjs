import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import appliances from "../../../scripts/demo/appliance-catalogue.json" with { type: "json" };
import scenario from "../../../scripts/demo/catalogue-walkthrough.json" with { type: "json" };
import { webTab } from "./helpers/web-tab.mjs";
import { loadCatalogueDemo } from "./helpers/catalogue-demo.mjs";
const require = createRequire(import.meta.url),
  seed = require("../../../scripts/demo/catalog.cjs");
const tab = webTab(async () => {
    throw Error("Unexpected fetch");
  }),
  demo = loadCatalogueDemo(tab);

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
test("file 2 references configured model/package keys and keeps the new customer out of seeded login accounts", () => {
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
  assert.equal(
    customers.filter((row) =>
      seed.customers.some((c) => c.code === row.customerCode),
    ).length,
    1,
  );
  const fresh = customers.find((row) => row.customerCode === "DEMO-KH-NEW-01");
  assert.equal(fresh.contactEmail, fresh.customerAdminEmail);
  assert.equal(
    seed.users.some((user) => user.email === fresh.customerAdminEmail),
    false,
  );
  const xml = new TextDecoder().decode(
    tab.load("features/equipment/spreadsheet.ts").makeXlsxWorkbook(book),
  );
  assert.ok(xml.includes(">000009120001</t>"));
  assert.ok(xml.includes(">0900000061</t>"));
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
