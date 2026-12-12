/** Real local PostgreSQL, two connections; Identity transport is deliberately stubbed. */
const { createRequire } = require("node:module");
const { resolve } = require("node:path");
const { execFileSync } = require("node:child_process");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");
const root = resolve(__dirname, ".."),
  service = resolve(root, "apps/organization-service"),
  req = createRequire(resolve(service, "package.json"));
const target = process.env.PLATFORM_ORGANIZATION_TEST_DATABASE_URL;
if (
  !target ||
  !new URL(target).pathname.endsWith("_test") ||
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(target).hostname) ||
  process.env.NODE_ENV === "production"
)
  throw new Error("Requires local dedicated *_test database");
execFileSync(
  process.execPath,
  [req.resolve("prisma/build/index.js"), "migrate", "deploy"],
  {
    cwd: service,
    env: { ...process.env, ORGANIZATION_DATABASE_URL: target },
    stdio: "inherit",
  },
);
req("tsx/cjs");
req("reflect-metadata");
const { PrismaClient } = req("./src/generated/prisma/client.ts"),
  { createPrismaAdapter } = req("@pbl6/service-kit/prisma");
const { TenantsRepository } = req("./src/tenants/tenants.repository.ts"),
  { SubscriptionsService } = req("./src/tenants/subscriptions.service.ts"),
  { TenantContractsService } = req("./src/tenants/tenant-contracts.service.ts"),
  { OnboardingService } = req("./src/onboarding/onboarding.service.ts");
const db = new PrismaClient({ adapter: createPrismaAdapter(target) }),
  db2 = new PrismaClient({ adapter: createPrismaAdapter(target) });
const suffix = randomUUID().slice(0, 8),
  actor = { userId: randomUUID(), accessToken: "isolated-forwarded-token" },
  users = new Map();
let identityDown = false,
  lostResponse = false,
  invites = 0;
const identity = {
  get: async (path) => {
    if (identityDown) throw new Error("Identity offline");
    return {
      items: [...users.values()].filter((u) => path.includes(u.tenantId)),
    };
  },
  post: async (path, body) => {
    if (identityDown) throw new Error("Identity offline");
    if (path.endsWith("/email-check"))
      return {
        available: ![...users.values()].some((u) => u.email === body.email),
      };
    const tenantId = path.split("/")[3],
      key = tenantId + ":" + body.email;
    assert.ok(!users.has(key), "retry must reconcile before inviting twice");
    const user = { id: randomUUID(), tenantId, email: body.email };
    users.set(key, user);
    invites++;
    if (lostResponse) {
      lostResponse = false;
      throw new Error("Lost response after commit");
    }
    return { user };
  },
};
function make(client) {
  const repo = new TenantsRepository(client),
    subs = new SubscriptionsService(client),
    contracts = new TenantContractsService(
      client,
      { get: (id) => client.tenant.findUniqueOrThrow({ where: { id } }) },
      subs,
    );
  const s = new OnboardingService(client, {}, repo, contracts);
  s.identity = () => identity;
  return s;
}
const onboarding = make(db),
  competing = make(db2);
const applicant = () => ({
  legalName: "Onboarding isolated " + suffix,
  taxCode: "TAX" + randomUUID().replaceAll("-", "").slice(0, 16),
  address: "Demo address",
  contactName: "Demo Contact",
  email: `contact-${randomUUID()}@example.invalid`,
  phone: "0900000000",
  adminName: "Demo Admin",
  adminEmail: `admin-${randomUUID()}@example.invalid`,
});
async function submit(profile, extra = {}) {
  const response = await onboarding.submit(
    { ...profile, consent: true, ...extra },
    randomUUID(),
  );
  return db.subscriptionRequest.findUniqueOrThrow({
    where: { reference: response.reference },
  });
}
let plan;
const approve = (row, profile, extra = {}) => ({
  version: row.version,
  verified: profile,
  tenantCode: `TEST-${randomUUID().slice(0, 10).toUpperCase()}`,
  informationVerified: true,
  agreementConfirmed: true,
  planVersion: plan.version,
  contract: {
    number: "ONBOARD-" + randomUUID(),
    platformRepresentative: "Servio",
    vendorRepresentative: "Demo Vendor",
    signedOn: "2026-12-11",
    startsOn: "2027-01-01",
    endsOn: "2027-12-31",
    plan: plan.code,
    planId: plan.id,
    months: 12,
    discountBps: 1000,
    primary: true,
    scope: "Core service",
  },
  ...extra,
});
async function main() {
  plan = await new SubscriptionsService(db).savePlan(
    {
      code: "ON-" + suffix,
      name: "Onboarding test",
      monthlyPrice: 1499000,
      equipmentLimit: 3000,
      userLimit: 50,
      branchLimit: 5,
      active: true,
    },
    actor.userId,
  );
  const before = await db.tenant.count(),
    profile = applicant(),
    key = randomUUID(),
    body = { ...profile, consent: true, interestedPlanId: plan.id };
  const submitted = await Promise.all([
    onboarding.submit(body, key),
    competing.submit(body, key),
  ]);
  assert.equal(submitted[0].reference, submitted[1].reference);
  assert.deepEqual(Object.keys(submitted[0]).sort(), ["accepted", "reference"]);
  assert.equal(
    await db.subscriptionRequest.count({ where: { idempotencyKey: key } }),
    1,
  );
  assert.equal(
    await db.tenant.count(),
    before,
    "public submit creates no tenant",
  );
  assert.equal(invites, 0);
  await assert.rejects(
    onboarding.submit({ ...body, legalName: "Changed" }, key),
    (e) => e.getStatus() === 409,
  );
  await assert.rejects(
    onboarding.submit({ ...body, legalName: "<script>" }, randomUUID()),
  );
  const row = await db.subscriptionRequest.findUniqueOrThrow({
      where: { reference: submitted[0].reference },
    }),
    terms = approve(row, profile);
  const raced = await Promise.allSettled([
    onboarding.approve(row.id, terms, actor),
    competing.approve(row.id, terms, actor),
  ]);
  assert.ok(raced.some((r) => r.status === "fulfilled"));
  const approved = await onboarding.detail(row.id);
  assert.equal(approved.status, "APPROVED");
  assert.ok(approved.tenantId && approved.contractId);
  assert.equal(await db.tenant.count({ where: { code: terms.tenantCode } }), 1);
  assert.equal(
    await db.tenantContract.count({ where: { tenantId: approved.tenantId } }),
    1,
  );
  assert.equal(
    await db.subscriptionPeriod.count({
      where: { tenantId: approved.tenantId },
    }),
    1,
  );
  assert.equal(
    await db.outboxEvent.count({
      where: { tenantId: approved.tenantId, eventType: "TenantCreated" },
    }),
    1,
  );
  assert.equal(invites, 1);
  assert.equal(approved.invitationState, "QUEUED");
  await onboarding.approve(row.id, terms, actor);
  assert.equal(invites, 1, "replayed approval never re-invites");
  await assert.rejects(
    onboarding.approve(row.id, { ...terms, tenantCode: "OTHER" }, actor),
  );
  await assert.rejects(
    onboarding.reject(
      row.id,
      { version: approved.version, reason: "Cannot reject" },
      actor,
    ),
  );
  const wrongProfile = applicant(),
    bad = await submit(wrongProfile),
    badTerms = approve(bad, wrongProfile);
  badTerms.contract.endsOn = "2027-12-30";
  const auditBefore = await db.platformAudit.count({
    where: { action: "TENANT_CREATED" },
  });
  await assert.rejects(onboarding.approve(bad.id, badTerms, actor));
  assert.equal(
    await db.tenant.count({ where: { code: badTerms.tenantCode } }),
    0,
    "bad contract rolls back tenant",
  );
  assert.equal(
    await db.platformAudit.count({ where: { action: "TENANT_CREATED" } }),
    auditBefore,
    "rollback includes audit",
  );
  assert.equal((await onboarding.detail(bad.id)).status, "PENDING");
  await assert.rejects(
    onboarding.approve(
      bad.id,
      approve(bad, wrongProfile, { planVersion: plan.version + 1 }),
      actor,
    ),
  );
  await db.subscriptionPlan.update({
    where: { id: plan.id },
    data: { active: false },
  });
  await assert.rejects(onboarding.submit({ ...body }, randomUUID()));
  await assert.rejects(
    onboarding.approve(bad.id, approve(bad, wrongProfile), actor),
  );
  await db.subscriptionPlan.update({
    where: { id: plan.id },
    data: { active: true },
  });
  const duplicateA = applicant(),
    duplicateB = { ...applicant(), taxCode: duplicateA.taxCode.toLowerCase() };
  const [a, b] = await Promise.all([submit(duplicateA), submit(duplicateB)]);
  const duplicates = await Promise.allSettled([
    onboarding.approve(a.id, approve(a, duplicateA), actor),
    competing.approve(b.id, approve(b, duplicateB), actor),
  ]);
  assert.equal(
    duplicates.filter((r) => r.status === "fulfilled").length,
    1,
    "normalized tax lock serializes different requests",
  );
  const retryProfile = applicant(),
    retry = await submit(retryProfile);
  lostResponse = true;
  const result = await onboarding.approve(
    retry.id,
    approve(retry, retryProfile),
    actor,
  );
  assert.equal(result.status, "APPROVED");
  assert.equal(
    result.invitationState,
    "ERROR",
    "Identity response loss does not undo approval",
  );
  const invitations = invites;
  const fixed = await onboarding.invite(retry.id, actor);
  assert.equal(fixed.invitationState, "QUEUED");
  assert.equal(
    invites,
    invitations,
    "retry reconciles existing Identity account",
  );
  // A timed-out older attempt must not overwrite a newer successful reconciliation.
  await db.subscriptionRequest.update({
    where: { id: retry.id },
    data: { invitationState: "ERROR" },
  });
  const oldIdentity = onboarding.identity;
  onboarding.identity = () => ({
    ...identity,
    get: async () => {
      await db2.subscriptionRequest.update({
        where: { id: retry.id },
        data: { invitationState: "QUEUED", invitationLease: null },
      });
      throw new Error("Old attempt resumed after another retry completed");
    },
  });
  assert.equal(
    (await onboarding.invite(retry.id, actor)).invitationState,
    "QUEUED",
  );
  onboarding.identity = oldIdentity;
  const offlineProfile = applicant(),
    offline = await submit(offlineProfile);
  identityDown = true;
  await assert.rejects(
    onboarding.approve(offline.id, approve(offline, offlineProfile), actor),
  );
  assert.equal(
    (await onboarding.detail(offline.id)).status,
    "PENDING",
    "preflight outage creates nothing",
  );
  identityDown = false;
  const reviewed = await onboarding.review(
    offline.id,
    {
      version: 1,
      verified: { ...offlineProfile, legalName: "Verified name" },
      notes: "Verified",
    },
    actor,
  );
  assert.equal(reviewed.original.legalName, offlineProfile.legalName);
  assert.equal(reviewed.verified.legalName, "Verified name");
  await assert.rejects(
    onboarding.review(
      offline.id,
      { version: 1, verified: offlineProfile },
      actor,
    ),
  );
  const rejected = await onboarding.reject(
    offline.id,
    { version: reviewed.version, reason: "Not ready" },
    actor,
  );
  assert.equal(rejected.status, "REJECTED");
  await assert.rejects(
    onboarding.review(
      offline.id,
      { version: rejected.version, verified: offlineProfile },
      actor,
    ),
  );
  const page = await onboarding.list({
    page: 1,
    pageSize: 1,
    status: "APPROVED",
    q: suffix,
  });
  assert.equal(page.items.length, 1);
  assert.ok(page.total >= 1);
  assert.equal(page.items[0].status, "APPROVED");
  const publicPlans = await onboarding.publicPlans({ page: 1, pageSize: 100 });
  const published = publicPlans.items.find((p) => p.id === plan.id);
  assert.ok(published);
  assert.ok(!("version" in published || "tenantsUsing" in published));
  assert.ok(
    !(
      "idempotencyKey" in approved ||
      "fingerprint" in approved ||
      "invitationLease" in approved
    ),
  );
  console.log(
    "PASS PostgreSQL onboarding: submit race/idempotency, payload conflict, no early provisioning, atomic approve/rollback/outbox/audit, catalogue conflict, duplicate tax race, original snapshot, CAS/terminal states, post-commit invitation/lost-response reconciliation, public whitelist.",
  );
  await identityDirectory();
}
async function identityDirectory() {
  const target = process.env.PLATFORM_IDENTITY_TEST_DATABASE_URL;
  if (
    !target ||
    !new URL(target).pathname.endsWith("_test") ||
    !["localhost", "127.0.0.1", "[::1]"].includes(new URL(target).hostname)
  )
    throw new Error("Requires local PLATFORM_IDENTITY_TEST_DATABASE_URL");
  const directory = resolve(root, "apps/identity-service"),
    identityReq = createRequire(resolve(directory, "package.json"));
  execFileSync(
    process.execPath,
    [identityReq.resolve("prisma/build/index.js"), "migrate", "deploy"],
    {
      cwd: directory,
      env: { ...process.env, IDENTITY_DATABASE_URL: target },
      stdio: "inherit",
    },
  );
  const { PrismaClient } = identityReq("./src/generated/prisma/client.ts"),
    { UsersRepository } = identityReq("./src/users/users.repository.ts");
  const client = new PrismaClient({ adapter: createPrismaAdapter(target) }),
    tenantId = randomUUID();
  try {
    const repo = new UsersRepository(client),
      role = await client.role.findUniqueOrThrow({
        where: { code: "TENANT_ADMIN" },
      });
    const accounts = Array.from({ length: 105 }, (_, i) => ({
      id: randomUUID(),
      tenantId,
      userType: "TENANT_STAFF",
      status: "INVITED",
      fullName: `Directory ${i}`,
      email: `search-${i}-${suffix}@example.invalid`,
      createdAt: new Date(i === 0 ? "1980-01-01" : "2020-01-01"),
    }));
    await client.user.createMany({ data: accounts });
    await client.userRole.createMany({
      data: accounts.map((u) => ({ userId: u.id, roleId: role.id })),
    });
    const byEmail = await repo.listTenantAdmins(
      { q: accounts[0].email.toUpperCase(), page: 1, pageSize: 20 },
      tenantId,
    );
    assert.equal(byEmail.total, 1);
    assert.equal(
      byEmail.items[0].id,
      accounts[0].id,
      "search applies before pagination, even beyond first 100 accounts",
    );
    assert.equal(
      (await repo.emailAvailable(accounts[0].email.toUpperCase())).available,
      false,
    );
    assert.equal(
      (
        await repo.listTenantAdmins(
          { q: accounts[0].email, page: 1, pageSize: 20 },
          randomUUID(),
        )
      ).total,
      0,
      "tenant scope is enforced",
    );
    assert.equal(
      (
        await repo.listTenantAdmins(
          { invitation: "EXPIRED", status: "ACTIVE", page: 1, pageSize: 20 },
          tenantId,
        )
      ).total,
      0,
      "account and invitation filters intersect",
    );
    const counts = await repo.tenantAdminSummary({ tenantId, q: suffix });
    assert.equal(counts.total, 105);
    assert.equal(counts.INVITED, 105);
    console.log(
      "PASS PostgreSQL Identity: case-insensitive global email check, scoped TenantAdmin search before pagination (105 rows), status/invitation intersection, grouped counts.",
    );
  } finally {
    await client.$disconnect();
  }
}
main()
  .finally(async () => {
    await db.$disconnect();
    await db2.$disconnect();
  })
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
