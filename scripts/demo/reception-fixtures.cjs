// A complete, explicit reception record for the six service-case devices.
// Never infer a selected package merely because the model offers one.
const { createHash } = require("node:crypto");
const catalog = require("./catalog.cjs");
const { packageBody } = require("./appliance-packages.cjs");
const appliances = require("./appliance-catalogue.json");
function fixtureId(key) {
  const h = createHash("sha256")
    .update(`demo-reception-v1:${key}`)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
function shiftMonths(date, months) {
  const [year, month, day] = date.split("-").map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  target.setUTCDate(
    Math.min(
      day,
      new Date(
        Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
      ).getUTCDate(),
    ),
  );
  return target.toISOString().slice(0, 10);
}
function selectedPackage(modelId) {
  const model = catalog.models.find((row) => row.id === modelId);
  const template = appliances.find((row) => row.modelCode === model.modelCode);
  const body = packageBody(template, 3);
  // One reusable work plan covers all four visits in the scheduler demo.
  body.name = `${template.categoryName} — gói demo lịch bảo trì 12 tháng`;
  body.plans = [
    {
      id: fixtureId(`${modelId}:plan`),
      name: "Bảo trì định kỳ",
      occurrences: [1, 2, 3, 4],
      checklist: body.plans.flatMap((row) => row.checklist),
    },
  ];
  return { code: `BT-${model.modelCode}-DEMO`, revision: "1", body };
}
function receptionFor(equipment, date) {
  const plan = catalog.plans.find((row) => row.equipmentId === equipment.id);
  const handoverDate = plan
    ? shiftMonths(date, -3)
    : catalog.dateOffset(date, equipment.warranty === "EXPIRED" ? -400 : -30);
  const endDate = catalog.dateOffset(shiftMonths(handoverDate, 12), -1);
  const batchCode = `MP-DV-${equipment.assetCode}`;
  const selected = plan ? selectedPackage(equipment.modelId) : null;
  const fixedDates = plan
    ? [1, 2, 3, 4].map((n) => shiftMonths(handoverDate, n * 3))
    : [];
  return {
    handoverDate,
    purchaseDate: catalog.dateOffset(handoverDate, -5),
    warrantyStart: handoverDate,
    warrantyEnd: endDate,
    fixedDates,
    selected,
    commitment: {
      source: "SELLER_WORKBOOK",
      batchCode,
      documentNo: `BB-${batchCode}`,
      documentDate: handoverDate,
      sellerHandoverStatus: "DELIVERED",
      deliveryEvidence:
        "Hồ sơ lô mẫu phục vụ các tình huống dịch vụ, không phải dữ liệu bán hàng thực.",
      policyCode: `CK-${batchCode}`,
      policyVersion: "1",
      warranty:
        equipment.warranty === "NONE"
          ? { status: "NO" }
          : {
              status: "YES",
              snapshot: {
                startBasis: "FIXED",
                effectiveDate: handoverDate,
                endDate,
                scope:
                  "Bảo hành lỗi kỹ thuật theo cam kết của lô thiết bị mẫu.",
                coveredCauses: "Lỗi linh kiện, lỗi sản xuất",
                exclusions: "Sử dụng sai hướng dẫn, vật tư tiêu hao",
              },
            },
      maintenance: selected
        ? {
            status: "YES",
            snapshot: {
              packageCode: selected.code,
              packageRevision: selected.revision,
              packageBody: JSON.stringify(selected.body),
              scope: selected.body.name,
              durationMonths: "12",
              maintenanceCount: "4",
              countBasis: "PER_EQUIPMENT",
              frequencyUnit: "MONTH",
              frequencyValue: "3",
              effectiveDate: handoverDate,
              endDate: fixedDates.at(-1),
              firstDueDate: fixedDates[0],
              fixedDates: fixedDates.join(","),
              price: selected.body.price,
              currency: "VND",
            },
          }
        : { status: "NO" },
    },
  };
}
function verifyReceptionEquipment(items) {
  const assert = require("node:assert/strict");
  const codes = [
    ...catalog.equipment.map((row) => row.assetCode),
    ...require("./batch-commitments.cjs").fixtures.map((row) => row.assetCode),
    catalog.administration.handoverAssetCode,
    catalog.administration.unallocatedAssetCode,
  ];
  for (const code of codes) {
    const row = items.find((row) => row.assetCode === code);
    assert.ok(row, `Missing seed equipment ${code}`);
    assert.ok(
      row.batchCode && row.handoverDate,
      `${code}: missing reception lot or delivery date`,
    );
    assert.ok(
      ["YES", "NO"].includes(row.sellerImport?.warrantyStatus),
      `${code}: warranty choice is not recorded`,
    );
    assert.ok(
      ["YES", "NO"].includes(row.maintenanceChoice?.status),
      `${code}: maintenance choice is not recorded`,
    );
    if (row.maintenanceChoice.status === "YES")
      assert.ok(
        row.maintenanceChoice.packageCode,
        `${code}: selected package is missing`,
      );
  }
}
module.exports = {
  fixtureId,
  shiftMonths,
  selectedPackage,
  receptionFor,
  verifyReceptionEquipment,
};
