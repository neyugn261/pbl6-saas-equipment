const catalog = require("./catalog.cjs");
const { fixtures } = require("./batch-commitments.cjs");

const samples = [
  { id: 8301, code: "SA-003", request: "DEMO-HCM-CLOSED" },
  { id: 8302, code: "SA-002", request: "DEMO-DN-ESTIMATE" },
  { id: 8303, code: "SA-001", request: "DEMO-HCM-NEW" },
  {
    id: 8304, code: "SA-LO-001", hours: 120, review: "REJECTED",
    title: "Điều hòa tự tắt vào buổi trưa",
    description: "Máy ngừng hoạt động vào 12 giờ trong hai ngày liên tiếp.",
    note: "Đã kiểm tra tại chỗ. Máy tắt đúng lịch hẹn giờ của phòng.",
  },
  {
    id: 8305, code: "SA-LO-002", hours: 72, verified: true,
    title: "Điều khiển không phản hồi",
    description: "Không thể thay đổi nhiệt độ bằng điều khiển từ xa.",
    closed: "Đã thay pin và kiểm tra lại. Điều khiển hoạt động bình thường.",
  },
  {
    id: 8306, code: "SA-LO-003", hours: 26,
    title: "Dàn lạnh phát tiếng rung",
    description: "Tiếng rung xuất hiện sau khoảng 15 phút chạy ở tốc độ cao.",
  },
  {
    id: 8307, code: "SA-LO-002", hours: 4, verified: true,
    title: "Nước nhỏ từ dàn lạnh",
    description: "Nước nhỏ xuống sàn khi máy chạy liên tục trong giờ khám.",
  },
  {
    id: 8308, code: "SA-LO-001", hours: 1, review: "WAITING",
    title: "Luồng gió yếu dù đã tăng tốc độ quạt",
    description: "Máy vẫn chạy nhưng gió ra yếu, phòng không đạt nhiệt độ cài đặt.",
  },
];

async function seedInternalIssues(db, { equipment, managers, cases, admin, strict }) {
  const tenantId = catalog.tenant.id;
  const now = Date.now();
  await db.$transaction(async (tx) => {
    for (const sample of samples) {
      const id = catalog.id(sample.id);
      if (await tx.customerIssueReport.findUnique({ where: { id } })) continue;
      const expected = [...catalog.equipment, ...fixtures].find(e => e.assetCode === sample.code);
      const site = catalog.sites.find(s => s.id === expected.customerSiteId);
      const asset = equipment.find(e => e.assetCode === sample.code &&
        e.customerId === site.customerId && e.customerSiteId === site.id);
      const manager = managers.find(m => m.status === "ACTIVE" &&
        m.customerLink?.status === "ACTIVE" && m.customerLink.customerSiteId === site.id);
      // A later demo can reassign a manager or move an asset. Never undo those changes.
      if (!asset || !manager) {
        if (strict) throw new Error("Missing equipment or manager for " + sample.code);
        continue;
      }
      // Public QR reports are anonymous. Use the Customer Admin as the demo
      // reporter for reports that were verified or reviewed, so the seed no
      // longer depends on the retired CUSTOMER_USER account.
      const reporter = sample.review || sample.verified ? admin : manager;
      const request = sample.request ? await tx.serviceRequest.findFirstOrThrow({
        where: { id: cases[sample.request].id, tenantId, customerId: site.customerId, equipmentId: asset.id },
      }) : null;
      const rejected = sample.review === "REJECTED";
      const reviewed = request || rejected || sample.closed;
      const createdAt = new Date(request ? request.createdAt.getTime() - 3600000 : now - sample.hours * 3600000);
      const reviewedAt = reviewed ? request?.createdAt ?? new Date(createdAt.getTime() + 1800000) : null;
      const number = await tx.documentSequence.upsert({
        where: { tenantId_sequenceKey: { tenantId, sequenceKey: "BL" } },
        create: { tenantId, sequenceKey: "BL", lastValue: 1n },
        update: { lastValue: { increment: 1n } },
      });
      await tx.customerIssueReport.create({ data: {
        id, tenantId, customerId: site.customerId, customerSiteId: site.id, siteName: site.name,
        reportCode: "BL-" + String(number.lastValue).padStart(4, "0"),
        equipmentId: asset.id, equipmentName: asset.displayName || asset.model?.name || asset.assetCode,
        reportedBy: reporter.id, reporterName: reporter.fullName,
        title: request?.title ?? sample.title, description: request?.description ?? sample.description,
        status: request ? "FORWARDED" : reviewed ? "CLOSED_INTERNAL" : "PENDING",
        siteReview: sample.review ?? null,
        siteReviewedBy: rejected || sample.verified ? manager.id : null,
        reviewedBy: reviewed ? (rejected ? manager.id : admin.id) : null,
        reviewNote: rejected ? sample.note : sample.closed ?? null,
        serviceRequestId: request?.id ?? null,
        createdAt, reviewedAt, updatedAt: reviewedAt ?? createdAt,
      } });
    }
  }, { timeout: 30000 });
}

module.exports = { seedInternalIssues };
