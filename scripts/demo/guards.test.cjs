const { test } = require("node:test");
const assert = require("node:assert/strict");
const { names, targets } = require("./runtime.cjs");
const catalog = require("./catalog.cjs");
function env() {
  return Object.fromEntries([
    ["NODE_ENV", "development"],
    ...names.flatMap((name) => {
      const key = name.replaceAll("-", "_").toUpperCase(),
        db = key.toLowerCase();
      return [
        [
          key + "_DATABASE_URL",
          `postgresql://user:password@localhost/${db}_db`,
        ],
        [
          key + "_TEST_DATABASE_URL",
          `postgresql://user:password@localhost/${db}_test_db`,
        ],
      ];
    }),
  ]);
}
test("selects exactly eight development targets or eight dedicated test targets", () => {
  assert.equal(Object.keys(targets(env())).length, 8);
  assert.ok(
    Object.values(targets(env(), true)).every((u) =>
      new URL(u).pathname.endsWith("_test_db"),
    ),
  );
});
test("rejects production and staging before any database access", () => {
  for (const NODE_ENV of ["production", "staging"])
    assert.throws(() => targets({ ...env(), NODE_ENV }));
});
test("rejects remote database hosts and unexpected local database names", () => {
  for (const url of [
    "postgresql://user:password@remote.example/identity_db",
    "postgresql://user:password@localhost/other_db",
  ])
    assert.throws(() => targets({ ...env(), IDENTITY_DATABASE_URL: url }));
});
test("test reset refuses a development database even when it is localhost", () => {
  assert.throws(() =>
    targets(
      { ...env(), IDENTITY_TEST_DATABASE_URL: env().IDENTITY_DATABASE_URL },
      true,
    ),
  );
});
test("a missing target prevents the full operation", () => {
  assert.throws(() => targets({ ...env(), NOTIFICATION_DATABASE_URL: "" }));
});
test("business labels have practical codes and fault titles; account emails remain compatible", () => {
  const labels = [
    catalog.tenant,
    ...catalog.users,
    ...catalog.branches,
    ...catalog.customers,
    ...catalog.sites,
    ...catalog.locations,
    ...catalog.contacts,
    ...catalog.models,
    ...catalog.equipment,
    ...catalog.skills,
    ...catalog.technicians,
    ...catalog.parts,
    ...catalog.warehouses,
    ...catalog.plans,
    ...catalog.cases,
  ];
  for (const row of labels)
    for (const field of [
      "code",
      "name",
      "fullName",
      "manufacturer",
      "modelCode",
      "assetCode",
      "employeeCode",
      "sku",
      "title",
      "description",
    ]) {
      if (row[field])
        assert.doesNotMatch(
          row[field],
          /demo|\b(?:NEW|INPROGRESS|CLOSED|ESTIMATE)\b/i,
          field,
        );
    }
  assert.equal(catalog.tenant.code, "MP");
  assert.equal(catalog.users.length, 18);
  assert.ok(
    catalog.users
      .filter((u) => u.userType !== "PLATFORM_STAFF")
      .every((u) => u.email.endsWith("@demo.local")),
  );
  assert.equal(new Set(catalog.equipment.map((e) => e.assetCode)).size, 6);
  assert.equal(new Set(catalog.technicians.map((t) => t.employeeCode)).size, 4);
});

test("operational staff and invitations use a current role and a primary demo branch", () => {
  const employees = catalog.users.filter(u => u.userType === "TENANT_STAFF" && u.role !== "TENANT_ADMIN");
  for (const user of [...employees, ...catalog.administration.staffInvitations]) {
    assert.ok(["SERVICE_MANAGER", "INVENTORY_STAFF", "TECHNICIAN"].includes(user.role), user.email);
    assert.ok(catalog.branches.some(branch => branch.id === user.branchId), user.email);
  }
  assert.ok(!catalog.administration.staff, "Standalone employees bypass the primary branch seed");
});

test("each sample site has valid location paths and stable equipment links", () => {
  const sites = [...catalog.sites, catalog.administration.handoverSite, catalog.administration.factorySite];
  const byId = new Map(catalog.locations.map(location => [location.id, location]));
  assert.equal(byId.size, catalog.locations.length);
  for (const site of sites) {
    const locations = catalog.locations.filter(location => location.customerSiteId === site.id);
    assert.deepEqual([...new Set(locations.map(location => location.type))].sort(), ["AREA", "BUILDING", "FLOOR", "ROOM"]);
    assert.ok(locations.some(location => location.type === "ROOM" && byId.get(location.parentId)?.type === "AREA"));
    for (const location of locations.filter(row => row.parentId))
      assert.equal(byId.get(location.parentId)?.customerSiteId, site.id);
  }
  for (const device of catalog.equipment)
    assert.equal(byId.get(device.locationId)?.customerSiteId, device.customerSiteId);
});

test("inter-warehouse demo staff belong to one warehouse in their branch", () => {
  const staff = catalog.users.filter(user => user.role === "INVENTORY_STAFF");
  assert.equal(staff.length, 2);
  assert.equal(new Set(catalog.warehouses.map(w => w.id)).size, 2);
  for (const user of staff) {
    const warehouses = catalog.warehouses.filter(w => w.email === user.email);
    assert.equal(warehouses.length, 1);
    assert.equal(warehouses[0].branchId, user.branchId);
  }
});

test('Customer Admin represents each customer and only AP-HCM and AP-DN have demo managers', () => {
  const managers = catalog.users.filter(u => u.role === 'CUSTOMER_SITE_MANAGER');
  for (const customer of [...catalog.customers, catalog.administration.customer]) {
    const owners = catalog.users.filter(u => u.customerId === customer.id && u.role === 'CUSTOMER_ADMIN');
    assert.equal(owners.length, 1);
    assert.equal(owners[0].customerSiteId, null);
  }
  for (const [code, branch, email] of [
    ['AP-HCM', 'HCM', 'customer.user@demo.local'],
    ['AP-DN', 'DN', 'member.ap@demo.local'],
  ]) {
    const site = catalog.sites.find(s => s.code === code);
    assert.equal(site.defaultServicingBranchId, catalog.branches.find(b => b.code === branch).id);
    const user = catalog.users.find(u => u.email === email);
    assert.equal(user.customerId, site.customerId);
    assert.equal(user.customerSiteId, site.id);
    assert.equal(user.role, 'CUSTOMER_USER');
  }
  assert.equal(managers.length, 2);
  for (const [code, email] of [['AP-HCM', 'manager.hcm@demo.local'], ['AP-DN', 'manager.dn@demo.local']]) {
    const site = catalog.sites.find(s => s.code === code);
    const manager = managers.find(u => u.email === email);
    assert.equal(manager.customerSiteId, site.id);
    assert.equal(manager.customerId, site.customerId);
    assert.equal(manager.userType, 'CUSTOMER');
    assert.equal(catalog.users.filter(u => u.membershipId === manager.membershipId).length, 1);
  }
});
