const assert = require("node:assert/strict");
const { administration: fixtures, models } = require("./catalog.cjs");

const A = "/api/assets";
const O = "/api/organization";
const I = "/api/identity";
const S = "/api/service-requests";

async function seedAdministrationCases(runtime, admin, customer) {
  const api = (...args) => runtime.api(...args);
  const model = models.find((row) => row.modelCode === "PUMP-200");
  async function equipment(assetCode, site, handoverRequired) {
    const matches = await api("GET", `${A}/equipment?q=${assetCode}`, admin);
    const existing = matches.items.find((row) => row.assetCode === assetCode);
    if (existing) {
      assert.equal(existing.customerSiteId, site.id, `${assetCode} belongs to another site`);
      return existing;
    }
    return api("POST", `${A}/equipment`, admin, {
      assetCode,
      serialNumber: `SN-${assetCode}`,
      displayName: `Máy bơm ${assetCode}`,
      modelId: model.id,
      customerId: site.customerId,
      customerSiteId: site.id,
      handoverRequired,
    }, 201);
  }

  const handoverKey = "administration:customer-handover";
  if (!runtime.state.markers[handoverKey]) {
    const unit = await equipment(fixtures.handoverAssetCode, fixtures.handoverSite, true);
    const route = `${A}/equipment-handovers`;
    const note = "Bàn giao máy bơm cho xưởng Bình Minh. Đại diện cần kích hoạt tài khoản để xác nhận.";
    const listed = await api("GET", `${route}?equipmentId=${unit.id}`, admin);
    const handover = listed.items[0] || await api("POST", route, admin, {
      equipmentId: unit.id,
      deliveryAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 21 * 86_400_000).toISOString(),
      condition: "Đã kiểm tra ngoại quan và chạy thử.",
      notes: note,
    }, 201);
    if (handover.status === "DRAFT" && handover.snapshot?.notes === note &&
      Date.parse(handover.expiresAt) > Date.now())
      await api("POST", `${route}/${handover.id}/submit`, admin, {});
    runtime.state.markers[handoverKey] = true;
    runtime.save();
  }

  const requestKey = "administration:unallocated-request";
  if (!runtime.state.markers[requestKey]) {
    const unit = await equipment(fixtures.unallocatedAssetCode, fixtures.unallocatedSite, false);
    const matches = await api("GET", `${S}?q=${encodeURIComponent(fixtures.unallocatedTitle)}`, admin);
    if (!matches.items.some((row) => row.equipmentId === unit.id && row.title === fixtures.unallocatedTitle))
      await api("POST", S, customer, {
        equipmentId: unit.id,
        type: "REPAIR",
        priority: "NORMAL",
        title: fixtures.unallocatedTitle,
        description: "Máy bơm rung khi vận hành. Xưởng chưa được phân bổ chi nhánh phục vụ.",
      }, 201);
    runtime.state.markers[requestKey] = true;
    runtime.save();
  }
}

async function verifyAdministrationCases(runtime, platform, admin) {
  const api = (...args) => runtime.api(...args);
  const vendorPath = `${O}/tenants/${fixtures.vendor.id}`;
  const profile = await api("GET", vendorPath, platform);
  assert.equal(profile.taxCode, fixtures.vendor.taxCode);

  const routes = { "TD-001": "EXPIRING", "TD-002": "UPCOMING", "TD-003": "EXPIRED", "TD-004": "TERMINATED" };
  for (const [number, status] of Object.entries(routes)) {
    const list = await api("GET", `${vendorPath}/contracts?status=${status}`, platform);
    assert.ok(list.items.some((row) => row.number === number), `${number} is missing from ${status}`);
  }
  const { items: [contract] } = await api("GET", `${vendorPath}/contracts?status=EXPIRING`, platform);
  const history = await api("GET", `${vendorPath}/contracts/${contract.id}/history`, platform);
  assert.deepEqual(history.map((row) => row.revision), [2, 1]);
  assert.equal(history[0].attachment?.name, "mau-hop-dong-pbl6.pdf");
  await api("GET", `${vendorPath}/contracts/${contract.id}/attachment`, admin, undefined, 403);

  const pending = await api("GET", `${I}/platform/provisioning/awaiting-activation`, platform);
  assert.ok(pending.items.some((row) => row.tenantId === fixtures.vendor.id));
  const invitations = await api("GET", `${I}/platform/provisioning/invitations`, platform);
  const invitation = invitations.items.find((row) => row.email === fixtures.invitation.email);
  assert.equal(invitation?.status, "INVITED");
  assert.equal(invitation.invitation.activationDelivery, null);

  const handovers = await api("GET", `${A}/equipment-handovers?status=PENDING_CUSTOMER_CONFIRMATION`, admin);
  assert.ok(handovers.items.some((row) => row.customerId === fixtures.customer.id && row.snapshot.assetCode === fixtures.handoverAssetCode));
  const readiness = await api("GET", `${O}/customers/${fixtures.customer.id}/representatives`, admin);
  assert.equal(readiness.ready, false);
  assert.deepEqual(readiness.representatives, []);
  const contacts = await api("GET", `${O}/customers/${fixtures.customer.id}/contacts`, admin);
  assert.ok(contacts.some((row) => row.email === fixtures.contact.email));

  const staff = await api("GET", `${I}/users?q=${encodeURIComponent(fixtures.staff.email)}`, admin);
  const member = staff.items.find((row) => row.email === fixtures.staff.email);
  assert.equal(member?.status, "ACTIVE");
  const branch = await api("GET", `${O}/staff/${member.id}/branch`, admin);
  assert.equal(branch.branch, null);
  const unallocated = await api("GET", `${S}?unallocated=true`, admin);
  assert.ok(unallocated.items.some((row) => row.title === fixtures.unallocatedTitle));
}

module.exports = { seedAdministrationCases, verifyAdministrationCases };
