const { test } = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("./catalog.cjs");
const {
  receptionFor,
  selectedPackage,
  shiftMonths,
  verifyReceptionEquipment,
} = require("./reception-fixtures.cjs");
const {
  validMaintenancePackage,
} = require("../../apps/asset-service/node_modules/@pbl6/event-contracts");
test("six historical lots have an explicit selling branch matching the demo cases", () => {
  for (const unit of catalog.equipment) {
    const seller = catalog.branches.find(branch => branch.id === unit.soldBranchId);
    const request = catalog.cases.find(row => row.equipmentId === unit.id);
    assert.ok(seller && request, unit.assetCode);
    assert.equal(seller.code, request.branch, unit.assetCode);
  }
});

test("all six service-case devices have explicit lot, dates, warranty and package choices while preserving warranty demo cases", () => {
  const rows = catalog.equipment.map((row) => receptionFor(row, "2026-12-12"));
  assert.equal(new Set(rows.map((row) => row.commitment.batchCode)).size, 6);
  assert.equal(
    rows.filter((row) => row.commitment.warranty.status === "YES").length,
    5,
  );
  assert.equal(
    rows.filter((row) => row.commitment.maintenance.status === "YES").length,
    2,
  );
  assert.equal(
    rows.filter((row) => row.commitment.maintenance.status === "NO").length,
    4,
  );
  for (const [index, row] of rows.entries()) {
    assert.ok(
      row.handoverDate && row.purchaseDate && row.commitment.documentNo,
    );
    if (catalog.equipment[index].warranty === "EXPIRED")
      assert.ok(row.warrantyEnd < "2026-12-12");
    if (catalog.equipment[index].warranty === "CURRENT")
      assert.ok(row.warrantyEnd > "2026-12-12");
    if (row.selected) {
      assert.equal(validMaintenancePackage(row.selected.body), true);
      assert.deepEqual(row.selected.body.plans[0].occurrences, [1, 2, 3, 4]);
      assert.equal(new Set(row.fixedDates).size, 4);
      assert.equal(row.fixedDates[0], "2026-12-12");
      assert.ok(row.fixedDates.every(date => date <= row.commitment.maintenance.snapshot.endDate));
      assert.equal(
        row.commitment.maintenance.snapshot.packageCode,
        selectedPackage(catalog.equipment[index].modelId).code,
      );
    }
  }
  assert.equal(shiftMonths("2026-01-31", 1), "2026-02-28");
});
test("READY verification rejects an old device lacking a lot instead of hiding missing seed data", () => {
  assert.throws(
    () =>
      verifyReceptionEquipment([{ assetCode: catalog.equipment[0].assetCode }]),
    /missing reception lot/,
  );
});
