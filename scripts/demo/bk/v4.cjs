const assert = require("node:assert/strict");
const fs = require("node:fs");

module.exports = function scenarios({
  r,
  api,
  data,
  tokens,
  tenantId,
  admin,
  context,
  id,
  branch,
  machines,
  S,
  W,
  day,
}) {
  const plan = data["Điều phối"];
  const today = () =>
    new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(
      new Date(),
    );

  // Keep existing assignments and let Work Order validate every proposed interval.
  async function slot(technicianId, date) {
    const occupied = await r.dbs.workorder.workOrder.findMany({
      where: {
        tenantId,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
        assignments: {
          some: {
            tenantId,
            technicianId,
            status: { in: ["ASSIGNED", "ACCEPTED"] },
          },
        },
      },
      select: { scheduledStart: true, scheduledEnd: true },
    });
    for (let offset = 0; offset < 14; offset++)
      for (const hour of plan.slots) {
        const start = new Date(day(offset, date) + "T" + hour + ":00+07:00");
        const end = new Date(start.getTime() + plan.minutes * 60000);
        if (
          !occupied.some(
            (o) =>
              o.scheduledStart &&
              o.scheduledEnd &&
              o.scheduledStart < end &&
              o.scheduledEnd > start,
          )
        )
          return {
            scheduledStart: start.toISOString(),
            scheduledEnd: end.toISOString(),
          };
      }
    throw Error("Không còn khung giờ trống cho kỹ thuật viên");
  }

  async function calendar(equipment) {
    const orders = await r.dbs.workorder.workOrder.findMany({
      where: {
        tenantId,
        equipmentId: { in: [...equipment.keys()] },
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
      include: {
        assignments: { where: { status: { in: ["ASSIGNED", "ACCEPTED"] } } },
      },
      orderBy: [{ type: "desc" }, { workOrderNo: "asc" }],
    });
    const booked = new Set();
    const visits = [];
    for (const order of orders) {
      const { tech, manager, b } = context(equipment.get(order.equipmentId));
      if (order.branchId !== branch(b)) continue;
      const path = W + "/work-orders/" + order.id;
      const technicianId =
        order.assignments[0]?.technicianId ?? id("tech" + tech);
      const maintenance = order.type === "MAINTENANCE";
      if (order.scheduledStart && order.scheduledEnd) {
        if (maintenance && order.assignments.length) booked.add(technicianId);
        continue;
      }
      const times = await slot(
        technicianId,
        day(maintenance && booked.has(technicianId) ? 2 : 0, today()),
      );
      if (
        maintenance &&
        order.status === "CREATED" &&
        !booked.has(technicianId)
      ) {
        await api("POST", path + "/assign", tokens[manager], {
          technicianId,
          ...times,
        });
        booked.add(technicianId);
        visits.push({ path, tech, order });
      } else {
        await api("PATCH", path, tokens[manager], times);
      }
    }
    const visit =
      visits.find(
        (v) => v.order.checklist?.[1]?.title === "Kiểm tra đường nước ngưng",
      ) ??
      visits.find(
        (v) => v.order.checklist?.[1]?.title === "Kiểm tra độ kín hai ngăn",
      );
    if (visit) {
      const { path, tech, order } = visit;
      const token = tokens[id(tech)];
      await api("POST", path + "/accept", token, {});
      await api("POST", path + "/start", token, {});
      const [first, second] = order.checklist;
      await api(
        "POST",
        path + "/checklist",
        token,
        {
          expectedVersion: order.checklistVersion,
          results: [
            {
              itemId: first.id,
              status: "PASSED",
              note: "Đã vệ sinh, lau khô và lắp lại đúng vị trí.",
            },
            {
              itemId: second.id,
              status: "FAILED",
              note: second.title.includes("nước ngưng")
                ? "Nước thoát chậm, cần thông đường ống và thử lại."
                : "Gioăng ngăn mát còn hở ở góc dưới, cần chỉnh lại.",
            },
          ],
        },
        [200, 201],
      );
    }
  }

  async function quality() {
    for (const [n, rating, hours, travel, comment] of data[
      "Chất lượng dịch vụ"
    ]) {
      const code = machines[n - 1][0],
        token = tokens[context(code).portal];
      const path = S + "/" + id("archiveSR" + code);
      const feedback = await api("GET", path + "/feedback", token);
      if (feedback.canSubmit)
        await api("POST", path + "/feedback", token, { rating, comment }, 201);
      const costs = await api("GET", path + "/internal-costs", tokens[admin]);
      if (!costs.current)
        await api(
          "POST",
          path + "/internal-costs",
          tokens[admin],
          {
            version: 0,
            reason: "Đối chiếu thời gian và chi phí đi lại sau nghiệm thu",
            items: [
              {
                type: "LABOR",
                description: "Công kỹ thuật tại cơ sở",
                quantity: hours,
                unitCost: "120000",
              },
              {
                type: "TRAVEL",
                description: "Di chuyển tới cơ sở khách hàng",
                quantity: 1,
                unitCost: String(travel),
              },
            ],
          },
          201,
        );
    }
  }

  async function photoReply(equipmentId) {
    const row = await r.dbs["service-request"].serviceRequest.findFirstOrThrow({
      where: {
        tenantId,
        equipmentId,
        title: "Nhiệt độ ngăn mát thay đổi bất thường",
      },
    });
    if (row.status !== "AWAITING_INFO") return;
    const { manager, portal } = context("BK-DN-0005");
    const path = S + "/" + row.id;
    let info = row.infoRequest;
    // Respect questions or answers already entered during an interactive demo.
    if (
      !info?.items?.[0]?.prompt?.startsWith(
        "Vui lòng gửi ảnh mức điều chỉnh nhiệt độ",
      ) ||
      info.items.some((item) => item.answer || item.photoIds?.length)
    )
      return;
    if (info.items.length === 1) {
      await api("POST", path + "/request-info", tokens[manager], {
        reason: "Cửa tủ có đóng kín và gioăng có dấu hiệu hở không?",
      });
      info = (await api("GET", path, tokens[portal])).infoRequest;
    }
    if (info.items[0].answer || info.items[0].photoIds?.length) return;
    const form = new FormData();
    form.set("equipmentId", row.equipmentId);
    form.set(
      "file",
      new Blob([fs.readFileSync(require.resolve("./temperature.png"))], {
        type: "image/png",
      }),
      "nhiet-do-ngan-mat.png",
    );
    const uploaded = await fetch(r.base + S + "/issue-reports/attachments", {
      method: "POST",
      headers: { authorization: "Bearer " + tokens[portal] },
      body: form,
    });
    assert.equal(uploaded.status, 201, "Tải ảnh phản hồi");
    const photo = await uploaded.json();
    await api("POST", path + "/info-response", tokens[portal], {
      revision: info.revision,
      answers: [
        {
          itemId: info.items[0].id,
          answer: "Đặt 4 °C, sau hai giờ đo được 8,4 °C ở ngăn giữa.",
          photoIds: [photo.id],
        },
      ],
    });
    const response = await fetch(r.base + path + "/info-photos/" + photo.id, {
      headers: { authorization: "Bearer " + tokens[manager] },
    });
    assert.equal(response.status, 200);
    assert((await response.arrayBuffer()).byteLength > 0);
  }

  async function enrichDemo() {
    const assets = await r.dbs.asset.equipment.findMany({
      where: { tenantId, assetCode: { in: machines.map((x) => x[0]) } },
    });
    const equipment = new Map(assets.map((eq) => [eq.id, eq.assetCode]));
    for (const eq of assets) {
      const sold = branch(context(eq.assetCode).b);
      const designated = plan.directService.includes(eq.assetCode);
      if (eq.soldBranchId && (!designated || eq.serviceBranchId)) continue;
      await api(
        "PUT",
        "/api/assets/equipment/" + eq.id + "/responsibility",
        tokens[admin],
        {
          updatedAt: eq.updatedAt.toISOString(),
          soldBranchId: eq.soldBranchId ?? sold,
          ...(designated && !eq.serviceBranchId
            ? { serviceBranchId: sold }
            : {}),
          reason:
            "Đối chiếu chi nhánh bàn giao theo lô Bảo Khương " + eq.assetCode,
        },
      );
    }
    console.log("Branch responsibility OK");
    await calendar(equipment);
    console.log("Calendar OK");
    await quality();
    console.log("Quality OK");
    await photoReply(assets.find((eq) => eq.assetCode === "BK-DN-0005").id);
    console.log("Photo OK");
  }
  return { slot, enrichDemo };
};
