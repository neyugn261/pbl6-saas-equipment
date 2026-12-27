const assert = require("node:assert/strict");
const { test } = require("node:test");
const { administration: fixture } = require("./catalog.cjs");
const { seedAdministrationCases } = require("./vendor-administration.cjs");

test("only the unallocated case uses a branchless importer and the customer submits it once", async () => {
  const imports = [];
  let requests = 0;
  const runtime = {
    state: { date: "2026-12-14", markers: {} },
    save() {},
    async api(method, path, actor, body, status, headers) {
      if (method === "GET" && path.includes("?q=")) return { items: [] };
      if (method === "POST" && path === "/api/assets/service-catalogue/import") return {};
      if (method === "POST" && path === "/api/assets/bulk-handovers") {
        assert.equal(status, 201);
        assert.ok(headers["Idempotency-Key"]);
        const assetCode = body.rows[0].assetCode;
        imports.push({ assetCode, siteId: body.customerSiteId, actor });
        if (assetCode === fixture.unallocatedAssetCode) {
          assert.equal(fixture.unallocatedSite.defaultServicingBranchId, null);
          assert.equal(body.rows[0].soldBranchId ?? body.defaultSoldBranchId, undefined);
          assert.equal(body.rows[0].serviceBranchId ?? body.defaultServiceBranchId, undefined);
        }
        return { status: "IMPORTED", registrations: [{ equipmentId: assetCode }] };
      }
      if (method === "GET" && path.startsWith("/api/assets/equipment/")) {
        return { id: path.split("/").at(-1), sellerImport: { handoverStatus: "DELIVERED" } };
      }
      if (method === "POST" && path === "/api/service-requests") {
        assert.equal(actor, "customer-token");
        assert.equal(body.equipmentId, fixture.unallocatedAssetCode);
        requests++;
        return {};
      }
      assert.fail(`Unexpected demo request ${method} ${path}`);
    },
  };

  const actors = ["tenant-admin-token", "customer-token", "service-manager-token"];
  await assert.rejects(seedAdministrationCases(runtime, ...actors.slice(0, 2)), /Missing Service Manager session/);
  await seedAdministrationCases(runtime, ...actors);
  assert.deepEqual(imports, [
    { assetCode: fixture.handoverAssetCode, siteId: fixture.handoverSite.id, actor: "service-manager-token" },
    { assetCode: fixture.unallocatedAssetCode, siteId: fixture.unallocatedSite.id, actor: "tenant-admin-token" },
  ]);
  await seedAdministrationCases(runtime, ...actors);
  assert.equal(imports.length, 2);
  assert.equal(requests, 1);
});
