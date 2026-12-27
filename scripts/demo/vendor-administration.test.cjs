const assert = require("node:assert/strict");
const { test } = require("node:test");
const { administration: fixture } = require("./catalog.cjs");
const { seedAdministrationCases } = require("./vendor-administration.cjs");

test("tenant admin handover sets the factory selling branch without creating a request or an order", async () => {
  const imports = [];
  const runtime = {
    state: { date: "2026-12-14", markers: {} },
    save() {},
    async api(method, path, actor, body, status, headers) {
      if (path.endsWith("/sites/" + fixture.factorySite.id)) return fixture.factorySite;
      if (method === "GET" && path.startsWith("/api/assets/equipment?q=")) return { items: [] };
      if (method === "POST" && path === "/api/assets/service-catalogue/import") return {};
      if (method === "POST" && path === "/api/assets/bulk-handovers") {
        assert.equal(status, 201);
        assert.ok(headers["Idempotency-Key"]);
        const assetCode = body.rows[0].assetCode;
        imports.push({ assetCode, siteId: body.customerSiteId, actor });
        if (assetCode === fixture.factoryAssetCode) {
          assert.ok(fixture.factorySoldBranchId);
          assert.equal(body.defaultSoldBranchId, fixture.factorySoldBranchId);
          assert.equal(body.rows[0].serviceBranchId ?? body.defaultServiceBranchId, undefined);
        }
        return { status: "IMPORTED", registrations: [{ equipmentId: assetCode }] };
      }
      if (method === "GET" && path.startsWith("/api/assets/equipment/")) {
        return { id: path.split("/").at(-1), sellerImport: { handoverStatus: "DELIVERED" } };
      }
      assert.fail(`Unexpected demo request ${method} ${path}`);
    },
  };

  const actors = ["tenant-admin-token", "service-manager-token"];
  await assert.rejects(seedAdministrationCases(runtime, actors[0]), /Missing Service Manager session/);
  await seedAdministrationCases(runtime, ...actors);
  assert.deepEqual(imports, [
    { assetCode: fixture.handoverAssetCode, siteId: fixture.handoverSite.id, actor: "service-manager-token" },
    { assetCode: fixture.factoryAssetCode, siteId: fixture.factorySite.id, actor: "tenant-admin-token" },
  ]);
  await seedAdministrationCases(runtime, ...actors);
  assert.equal(imports.length, 2);
});

test("rerunning a factory handover preserves existing records and fills only missing site routing", async () => {
  for (const defaultServicingBranchId of [null, "assigned"]) {
    const writes = [];
    const runtime = {
      state: { markers: { "administration:delivered-reception-v2": true } },
      save() {},
      async api(method, path, actor, body) {
        if (method === "PATCH") return writes.push([path, body]);
        assert.equal(method, "GET");
        if (path.endsWith("/sites/" + fixture.factorySite.id)) return { defaultServicingBranchId };
        if (path.startsWith("/api/assets/equipment?")) return { items: [{
          assetCode: fixture.factoryAssetCode, customerSiteId: fixture.factorySite.id,
          sellerImport: { handoverStatus: "DELIVERED" },
        }] };
        assert.fail(path);
      },
    };
    for (let i = 0; i < 2; i++) await seedAdministrationCases(runtime, "admin", "manager");
    assert.deepEqual(writes, defaultServicingBranchId ? [] : [[
      "/api/organization/sites/" + fixture.factorySite.id,
      { defaultServicingBranchId: fixture.factorySite.defaultServicingBranchId },
    ]]);
  }
});

test("MP gets one commercial term only when the original demo has none", async () => {
  const { seedTenantSubscription } = require("./platform-subscriptions.cjs");
  let state = "MISSING_TERMS";
  const writes = [];
  const runtime = { async api(method, path, actor, body) {
    if (path.endsWith("/subscription")) return {state};
    if (method === "GET") return {items:[{id:"old",number:"PBL6-DEMO-MP",plan:"BASIC",revision:1,endsOn:"2026-01-01"}]};
    assert.ok(path.endsWith("/contracts/old/renew"));
    writes.push(body);
    state = "ACTIVE";
  }};
  for (let i = 0; i < 2; i++) await seedTenantSubscription(runtime, "platform", {id:"basic",code:"BASIC"});
  assert.equal(writes.length, 1);
  assert.equal(writes[0].months, 12);
  assert.equal(writes[0].planId, "basic");
});
