const assert = require("node:assert/strict");
const { administration: fixtures, models } = require("./catalog.cjs");

const A = "/api/assets";
const O = "/api/organization";
const I = "/api/identity";
const S = "/api/service-requests";

async function seedStaffInvitationBranches(runtime, admin) {
  for (const fixture of fixtures.staffInvitations) {
    const { items } = await runtime.api("GET", `${I}/users?q=${encodeURIComponent(fixture.email)}`, admin);
    const employee = items.find((row) => row.email === fixture.email);
    assert.ok(employee, `Missing demo employee: ${fixture.email}`);
    const { branch } = await runtime.api("GET", `${O}/staff/${employee.id}/branch`, admin);
    if (!branch) await runtime.api("POST", `${O}/branches/${fixture.branchId}/users`, admin, {
      userId: employee.id,
      isPrimary: true,
    }, 201);
  }
}

async function seedAdministrationCases(runtime, admin, customer) {
  const api = (...args) => runtime.api(...args);
  const model = models.find((row) => row.modelCode === models[1].modelCode);
  async function equipment(assetCode, site, handoverRequired) {
    const matches = await api("GET", `${A}/equipment?q=${assetCode}`, admin);
    const existing = matches.items.find((row) => row.assetCode === assetCode);
    if (existing) {
      assert.equal(existing.customerSiteId, site.id, `${assetCode} belongs to another site`);
      return existing;
    }
      const catalogueModel = models.find(row => row.modelCode === models[1].modelCode);
      await api('POST', `${A}/service-catalogue/import`, admin, { rows: [{
        manufacturerCode: catalogueModel.manufacturerCode, manufacturerName: catalogueModel.manufacturer,
        categoryCode: catalogueModel.categoryCode, categoryName: catalogueModel.category,
        modelCode: catalogueModel.modelCode, modelName: catalogueModel.name,
        policyCode: `BH-${models[1].modelCode}`, policyVersion: '1', warranty: (() => {
          const source = require('./appliance-catalogue.json').find(item => item.modelCode === models[1].modelCode);
          return Object.fromEntries(['startBasis','durationMonths','scope','coveredCauses','exclusions','customerTerms'].map(key=>[key,source[key]]).concat([['status',source.warrantyStatus]]));
        })(),
      }] }, 201);
    return api("POST", `${A}/equipment`, admin, {
      assetCode,
      serialNumber: `SN-${assetCode}`,
      displayName: `Tủ lạnh ${assetCode}`,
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

  const staffInvitations = await api("GET", `${I}/users/staff-invitations?pageSize=100`, admin);
  for (const fixture of fixtures.staffInvitations) {
    const employee = staffInvitations.items.find((row) => row.email === fixture.email);
    assert.equal(employee?.status, fixture.status);
    assert.equal(employee.invitation.activationDelivery.status, fixture.deliveryStatus);
    assert.equal(Boolean(employee.activatedAt), fixture.status === "ACTIVE");
    const { branch } = await api("GET", `${O}/staff/${employee.id}/branch`, admin);
    assert.equal(branch?.id, fixture.branchId);
  }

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

module.exports = { seedAdministrationCases, seedStaffInvitationBranches, verifyAdministrationCases };
