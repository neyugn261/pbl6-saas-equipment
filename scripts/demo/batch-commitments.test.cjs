const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  fixtures,
  inputFor,
  seedBatchCommitments,
} = require("./batch-commitments.cjs");
const catalog = require("./catalog.cjs");

test("batch seed covers independent rights on one model and optional location levels", () => {
  const rows = fixtures.map((row) => inputFor(row, "2026-12-10"));
  assert.equal(rows.length, 4);
  assert.equal(rows[0].modelId, rows[2].modelId);
  assert.notEqual(
    rows[0].serviceCommitment.batchCode,
    rows[2].serviceCommitment.batchCode,
  );
  assert.equal(
    rows[0].serviceCommitment.warranty.snapshot.durationMonths,
    "24",
  );
  assert.equal(
    rows[2].serviceCommitment.warranty.snapshot.durationMonths,
    "24",
  );
  assert.equal(
    rows[0].serviceCommitment.maintenance.snapshot.maintenanceCount,
    "2",
  );
  assert.equal(
    rows[2].serviceCommitment.maintenance.snapshot.maintenanceCount,
    "4",
  );
  assert.equal(rows[3].locationId, undefined);
  assert.equal(rows[3].serviceCommitment.warranty.status, "YES");
  const byId = new Map(catalog.locations.map((row) => [row.id, row]));
  assert.equal(byId.get(rows[0].locationId).type, "ROOM");
  assert.equal(byId.get(rows[1].locationId).type, "FLOOR");
  assert.equal(byId.get(rows[2].locationId).type, "AREA");
  assert.equal(byId.get(rows[2].locationId).parentId, null);
  for (const row of rows.filter((row) => row.locationId))
    assert.equal(byId.get(row.locationId).customerSiteId, row.customerSiteId);
});

function runtime({ missingQueue = false } = {}) {
  const imported = new Map(),
    plans = new Map(),
    calls = [],
    qr = new Set();
  const r = {
    state: { date: "2026-12-10", markers: {} },
    save() {},
    async api(method, path, actor, body, status, headers) {
      calls.push({ method, path, actor, body, status });
      if (path === "/api/assets/service-catalogue/import")
        return { valid: true };
      if (path.includes("/maintenance-packages/models/"))
        return method === "GET" ? { items: [] } : { id: "package" };
      if (method === "POST" && path === "/api/assets/bulk-handovers") {
        const key = headers["Idempotency-Key"];
        if (!imported.has(key))
          imported.set(key, {
            status: "IMPORTED",
            registrations: body.rows.map((row) => ({
              equipmentId: row.assetCode,
            })),
            rows: body.rows,
          });
        return imported.get(key);
      }
      if (method === "GET" && path.startsWith("/api/assets/equipment/")) {
        const id = path.split("/").at(-1);
        return { id, hasActiveQr: qr.has(id) };
      }
      if (method === "POST" && path.endsWith("/qr-codes")) {
        qr.add(path.split("/").at(-2));
        return {};
      }
      if (method === "GET" && path.includes("/planning-queue?")) {
        const batch = new URL("http://local" + path).searchParams.get(
          "batchCode",
        );
        const rows = [...imported.values()]
          .flatMap((value) => value.rows)
          .filter(
            (row) =>
              row.serviceCommitment.batchCode === batch &&
              !plans.has(row.assetCode),
          );
        return {
          groups:
            missingQueue || !rows.length
              ? []
              : [
                  {
                    key: "group-" + batch,
                    batchCode: batch,
                    items: rows.map((row) => ({
                      equipmentId: row.assetCode,
                      registrationId: "reg-" + row.assetCode,
                    })),
                  },
                ],
        };
      }
      if (method === "POST" && path.endsWith("/planning/preview"))
        return { valid: true };
      if (method === "POST" && path.endsWith("/planning/commit")) {
        for (const item of body.items) {
          const row = fixtures.find(
            (row) => row.assetCode === item.equipmentId,
          );
          plans.set(
            item.equipmentId,
            [0, 1].map((index) => ({
              maxOccurrences: row.count / 2,
              frequencyValue: 1,
              scheduleMode: "FIXED_DATES",
              fixedDates: Array.from(
                { length: row.count },
                (_, i) => `date-${i}`,
              ).filter((_, i) => i % 2 === index),
            })),
          );
        }
        return { committed: body.items.length };
      }
      if (method === "GET" && path.includes("/maintenance-plans?")) {
        const id = new URL("http://local" + path).searchParams.get(
          "equipmentId",
        );
        return { items: plans.get(id) ?? [] };
      }
      throw Error(`Unexpected ${method} ${path}`);
    },
  };
  return { r, imported, plans, calls, qr };
}
test("seed uses imported batch APIs and resumes without duplicating devices, QR or schedules", async () => {
  const { r, imported, plans, calls, qr } = runtime();
  await seedBatchCommitments(r, (branch) => "manager-" + branch);
  assert.equal(imported.size, 3);
  assert.equal(plans.size, 3);
  assert.equal(qr.size, 4);
  assert.ok(
    calls.every(
      (call) =>
        !call.path.includes("warranty-policies") &&
        !call.path.includes("maintenance-profiles"),
    ),
  );
  const count = calls.length;
  await seedBatchCommitments(r, (branch) => "manager-" + branch);
  assert.equal(calls.length, count);
  delete r.state.markers["batch-service-commitments-v1"];
  await seedBatchCommitments(r, (branch) => "manager-" + branch);
  assert.equal(imported.size, 3);
  assert.equal(plans.size, 3);
  assert.equal(qr.size, 4);
});
test("a missing planning projection cannot mark the seed complete", async () => {
  const { r } = runtime({ missingQueue: true });
  await assert.rejects(
    () => seedBatchCommitments(r, (branch) => branch),
    /Missing or duplicate maintenance plan/,
  );
  assert.equal(r.state.markers["batch-service-commitments-v1"], undefined);
});
