const { fixtureId } = require("./reception-fixtures.cjs");
const catalog = require("./catalog.cjs");

// Require the saved demo id and original text before changing a label.
async function refreshCases(dbs, cases) {
  const labels = [
    [
      "DEMO-HCM-NEW",
      "Hình ảnh siêu âm bị nhiễu",
      "Hình ảnh xuất hiện sọc khi kiểm tra đầu dò. Đề nghị kiểm tra tín hiệu và nguồn cấp.",
    ],
    [
      "DEMO-HCM-INPROGRESS",
      "Áp suất bơm không ổn định",
      "Áp suất đầu ra dao động khi máy vận hành liên tục, lưu lượng giảm so với bình thường.",
    ],
    [
      "DEMO-DN-ESTIMATE",
      "Điều hòa khởi động chậm",
      "Máy mất nhiều thời gian khởi động và tự khởi động lại khi chuyển chế độ đo.",
    ],
  ];
  for (const [key, title, description] of labels) {
    const entry = cases?.[key];
    if (!entry?.id) continue;
    const current = catalog.cases.find((c) => c.key === key);
    const where = {
      tenantId: catalog.tenant.id,
      equipmentId: current.equipmentId,
      title,
    };
    await dbs["service-request"].serviceRequest.updateMany({
      where: { ...where, id: entry.id, description },
      data: { title: current.title, description: current.description },
    });
    if (title !== current.title && entry.workOrderId) {
      await dbs.workorder.workOrder.updateMany({
        where: { ...where, id: entry.workOrderId, serviceRequestId: entry.id },
        data: { title: current.title },
      });
    }
  }
}

// The original demo seller snapshots omitted two fields present on real imports.
// Repair only the seeded equipment, preserving the recorded terms and dates.
async function repairDemoSnapshots(dbs) {
  for (const equipment of catalog.equipment) {
    if (equipment.warranty === "NONE") continue;
    const where = { tenantId: catalog.tenant.id, equipmentId: equipment.id };
    const registrationId = fixtureId("registration:" + equipment.id);
    const repair = async (model, field, filter) => {
      const rows = await model.findMany({
        where: { ...where, ...filter },
        select: { id: true, [field]: true },
      });
      for (const row of rows) {
        const snapshot = row[field];
        if (
          snapshot?.schema !== "seller-warranty.v1" ||
          snapshot.status != null ||
          !snapshot.batchCode?.startsWith("MP-DV-") ||
          !snapshot.terms
        )
          continue;
        await model.updateMany({
          where: {
            ...where,
            ...filter,
            id: row.id,
            [field]: { equals: snapshot },
          },
          data: { [field]: { ...snapshot, status: "YES", registrationId } },
        });
      }
    };
    await repair(dbs.asset.warranty, "policySnapshot", {});
    await repair(
      dbs["service-request"].serviceRequest,
      "warrantyPolicySnapshot",
      {
        onsite: true,
        status: { in: ["REVIEWING", "PROCESSING"] },
      },
    );
  }
}
module.exports = { repairDemoSnapshots, refreshCases };
