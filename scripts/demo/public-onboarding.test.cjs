const assert = require("node:assert/strict");
const { test } = require("node:test");
const { seedPublicOnboarding } = require("./public-onboarding.cjs");

test("onboarding seed preserves existing requests and submits valid tax codes and active plan limits", async () => {
  const plan = { id: "standard-plan", code: "STANDARD", equipmentLimit: 3000, userLimit: 50, branchLimit: 5 };
  const rows = [{
    id: "old", contactEmail: "servio-contact-1@example.invalid", taxCode: "DEMOPOSTV31", status: "APPROVED",
  }];
  const submitted = [];
  const runtime = {
    async api(method, path, actor, body) {
      if (path.startsWith("/api/organization/platform/plans")) return { items: [plan] };
      if (method === "GET") {
        const email = new URL(path, "http://local").searchParams.get("q");
        return { items: rows.filter((row) => row.contactEmail === email) };
      }
      if (path === "/api/organization/public/subscription-requests") {
        assert.equal(actor, null);
        assert.match(body.taxCode, /^\d{10}$/);
        assert.equal(body.estimatedEquipment, plan.equipmentLimit);
        assert.equal(body.estimatedUsers, plan.userLimit);
        assert.equal(body.estimatedBranches, plan.branchLimit);
        submitted.push(body.taxCode);
        rows.push({ id: body.taxCode, contactEmail: body.email, taxCode: body.taxCode, status: "PENDING", version: 1 });
        return {};
      }
      const row = rows.find((entry) => path.includes(entry.id));
      assert.ok(row);
      assert.equal(actor, "platform-admin-token");
      assert.equal(body.version, 1);
      row.status = method === "PATCH" ? "PROCESSING" : "REJECTED";
      return {};
    },
  };

  await seedPublicOnboarding(runtime, "platform-admin-token");
  await seedPublicOnboarding(runtime, "platform-admin-token");
  assert.deepEqual(submitted, ["0000004202", "0000004203"]);
  assert.deepEqual(rows.map((row) => row.status), ["APPROVED", "PROCESSING", "REJECTED"]);
});
