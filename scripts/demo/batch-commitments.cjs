const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const catalog = require("./catalog.cjs");

const fixtures = [
  {
    assetCode: "SA-LO-001",
    batchCode: "MP-LO-01",
    modelId: catalog.id(1001),
    customerId: catalog.id(101),
    customerSiteId: catalog.id(401),
    locationId: catalog.id(553),
    branch: "HCM",
    months: 24,
    count: 2,
    cycle: 6,
  },
  {
    assetCode: "SA-LO-002",
    batchCode: "MP-LO-01",
    modelId: catalog.id(1001),
    customerId: catalog.id(101),
    customerSiteId: catalog.id(401),
    locationId: catalog.id(552),
    branch: "HCM",
    months: 24,
    count: 2,
    cycle: 6,
  },
  {
    assetCode: "SA-LO-003",
    batchCode: "MP-LO-02",
    modelId: catalog.id(1001),
    customerId: catalog.id(101),
    customerSiteId: catalog.id(402),
    locationId: catalog.id(503),
    branch: "DN",
    months: 24,
    count: 4,
    cycle: 3,
  },
  {
    assetCode: "MB-LO-001",
    batchCode: "MP-LO-03",
    modelId: catalog.id(1002),
    customerId: catalog.id(102),
    customerSiteId: catalog.id(403),
    locationId: null,
    branch: "DN",
    months: 24,
    count: null,
  },
];
function keyFor(value) {
  const h = createHash("sha256")
    .update("pbl6-batch-input-v1:" + value)
    .digest("hex")
    .slice(0, 32);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
}
function inputFor(row, date) {
  const delivered = catalog.dateOffset(date, -30);
  return {
    modelId: row.modelId,
    assetCode: row.assetCode,
    serialNumber: `MP-${row.assetCode}`,
    customerId: row.customerId,
    customerSiteId: row.customerSiteId,
    ...(row.locationId ? { locationId: row.locationId } : {}),
    purchaseDate: catalog.dateOffset(date, -35),
    handoverDate: delivered,
    installationDate: delivered,
    commissionedDate: delivered,
    deliveryMethod: "CUSTOMER_SITE",
    serviceCommitment: {
      source: "SELLER_WORKBOOK",
      batchCode: row.batchCode,
      sellerHandoverStatus: "DELIVERED",
      documentNo: `BB-${row.batchCode}`,
      documentDate: delivered,
      deliveryEvidence:
        "Biên bản bàn giao giả lập đã đối chiếu cho bộ dữ liệu minh họa.",
      policyCode: `CK-${row.batchCode}`,
      policyVersion: "1",
      warranty: row.months
        ? {
            status: "YES",
            snapshot: {
              startBasis: "HANDOVER",
              durationMonths: String(row.months),
              scope: "Lỗi kỹ thuật do nhà sản xuất",
              coveredCauses: "Lỗi linh kiện thuộc cam kết của lô",
              exclusions: "Sử dụng sai hướng dẫn và hao mòn vật tư",
              customerTerms: "Đối chiếu serial và chứng từ bàn giao.",
            },
          }
        : { status: "NO" },
      maintenance: row.count
        ? {
            status: "YES",
            snapshot: {
              countBasis: "PER_EQUIPMENT",
              packageCode: `BT-${catalog.models[0].modelCode}-${row.cycle}T`,
              packageRevision: "1",
              maintenanceCount: String(row.count),
              frequencyUnit: "MONTH",
              frequencyValue: String(row.cycle),
              scope: "Kiểm tra an toàn, vệ sinh và chạy thử",
              customerTerms: `${row.count} lần cho mỗi thiết bị theo cam kết của lô.`,
            },
          }
        : { status: "NO" },
    },
  };
}

async function seedBatchCommitments(r, manager) {
  const catalogueMarker = "model-package-catalogue-v2";
  if (!r.state.markers[catalogueMarker]) {
    const rows = [...new Map(fixtures.map(row => [row.modelId, row])).values()].map((row) => {
      const model = catalog.models.find((model) => model.id === row.modelId);
      return {
        manufacturerCode: model.manufacturerCode,
        manufacturerName: model.manufacturer,
        categoryCode: model.categoryCode,
        categoryName: model.category,
        modelCode: model.modelCode,
        modelName: model.name,
        policyCode: `BH-${model.modelCode}`,
        policyVersion: '1',
        warranty: (() => {
          const source = require('./appliance-catalogue.json').find(item => item.modelCode === model.modelCode);
          return Object.fromEntries(['startBasis','durationMonths','scope','coveredCauses','exclusions','customerTerms'].map(key=>[key,source[key]]).concat([['status',source.warrantyStatus]]));
        })(),
      };
    });
    await r.api(
      "POST",
      "/api/assets/service-catalogue/import",
      manager("HCM"),
      { rows },
      201,
    );
    for (const fixture of [fixtures[0], fixtures[2]]) {
      const code = `BT-${catalog.models[0].modelCode}-${fixture.cycle}T`;
      const route = `/api/maintenance/maintenance-packages/models/${fixture.modelId}`;
      const existing = await r.api("GET", route, manager("HCM"));
      if (!existing.items.some((item) => item.code === code))
        await r.api(
          "POST",
          route,
          manager("HCM"),
          {
            code,
            expectedRevision: 0,
            body: require('./appliance-packages.cjs').packageBody(
              require('./appliance-catalogue.json').find(model => model.modelCode === catalog.models[0].modelCode), fixture.cycle),
          },
          201,
        );
    }
    r.state.markers[catalogueMarker] = true;
    r.save();
  }
  const marker = "batch-service-commitments-v1";
  if (r.state.markers[marker]) return;
  for (const batchCode of [...new Set(fixtures.map((row) => row.batchCode))]) {
    const members = fixtures.filter((row) => row.batchCode === batchCode),
      first = members[0],
      actor = manager(first.branch);
    const body = {
      customerId: first.customerId,
      customerSiteId: first.customerSiteId,
      deliveryMethod: "CUSTOMER_SITE",
      rows: members.map((row) => inputFor(row, r.state.date)),
    };
    const result = await r.api(
      "POST",
      "/api/assets/bulk-handovers",
      actor,
      body,
      201,
      { "Idempotency-Key": keyFor(batchCode) },
    );
    assert.equal(
      result.status,
      "IMPORTED",
      `Batch ${batchCode} must import without errors`,
    );
    assert.equal(result.registrations.length, members.length);
    for (const registration of result.registrations) {
      const equipment = await r.api(
        "GET",
        `/api/assets/equipment/${registration.equipmentId}`,
        actor,
      );
      if (!equipment.hasActiveQr)
        await r.api(
          "POST",
          `/api/assets/equipment/${equipment.id}/qr-codes`,
          actor,
          {},
          201,
        );
    }
    if (!first.count) continue;
    const queue = await r.api(
      "GET",
      `/api/maintenance/planning-queue?batchCode=${encodeURIComponent(batchCode)}&planningState=WAITING_PLANNING&pageSize=100`,
      actor,
    );
    for (const group of queue.groups ?? []) {
      const schedule = {
        items: group.items.map((row) => ({
          equipmentId: row.equipmentId,
          registrationId: row.registrationId,
        })),
        branchId: catalog.branches.find(
          (branch) => branch.code === first.branch,
        ).id,
        batchGroupKey: group.key,
        useImportedSchedule: true,
        sourceMode: "CUSTOM_COMMITMENT",
        scheduleMode: "RECURRING",
        name: `Bảo trì theo cam kết lô ${batchCode}`,
        checklist: [
          "Kiểm tra nguồn điện và an toàn",
          "Vệ sinh và kiểm tra bộ lọc",
          "Chạy thử và ghi nhận kết quả",
        ].map((title, i) => ({
          id: catalog.id(7401 + i),
          title,
          action: "INSPECT",
          instructions: title,
          required: true,
          allowNotApplicable: false,
        })),
      };
      const preview = await r.api(
        "POST",
        "/api/maintenance/planning/preview",
        actor,
        schedule,
        201,
      );
      assert.equal(preview.valid, true, `Invalid schedule in ${batchCode}`);
      await r.api(
        "POST",
        "/api/maintenance/planning/commit",
        actor,
        schedule,
        201,
      );
    }
    for (const registration of result.registrations) {
      const plans = await r.api(
        "GET",
        `/api/maintenance/maintenance-plans?equipmentId=${registration.equipmentId}&pageSize=100`,
        actor,
      );
      assert.equal(
        plans.items.length,
        2,
        `Missing or duplicate maintenance plan in ${batchCode}`,
      );
      assert.equal(
        plans.items.reduce((sum, plan) => sum + plan.maxOccurrences, 0),
        first.count,
        `Wrong maintenance entitlement in ${batchCode}`,
      );
      assert.ok(
        plans.items.every((plan) => plan.scheduleMode === "FIXED_DATES"),
        `Package work plans must map exact visit dates in ${batchCode}`,
      );
      const dates = plans.items.flatMap((plan) => plan.fixedDates);
      assert.equal(
        dates.length,
        first.count,
        `Wrong number of package visits in ${batchCode}`,
      );
      assert.equal(
        new Set(dates).size,
        first.count,
        `Overlapping package work plans in ${batchCode}`,
      );
    }
  }
  r.state.markers[marker] = true;
  r.save();
}
module.exports = { fixtures, inputFor, seedBatchCommitments };
