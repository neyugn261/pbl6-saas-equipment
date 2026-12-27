const test = require("node:test");
const assert = require("node:assert/strict");
const catalog = require("./catalog.cjs");
const { fixtures } = require("./batch-commitments.cjs");
const { seedInternalIssues } = require("./internal-issues.cjs");

test("An Phúc inbox uses existing requests and preserves decisions on reseed", async () => {
  const rows = new Map();
  let lastValue = 10n;
  const db = {
    $transaction: fn => fn(db),
    documentSequence: { upsert: () => ({ lastValue: ++lastValue }) },
    customerIssueReport: {
      findUnique: ({ where }) => rows.get(where.id),
      create: ({ data }) => rows.set(data.id, data),
    },
    serviceRequest: {
      findFirstOrThrow: ({ where }) => {
        const fixture = catalog.cases.find(c => c.key === where.id);
        assert.equal(fixture.equipmentId, where.equipmentId);
        assert.equal(where.customerId, catalog.id(101));
        return { ...fixture, id: where.id, createdAt: new Date() };
      },
    },
  };
  const input = {
    equipment: [...catalog.equipment, ...fixtures.map(e => ({ ...e, id: e.assetCode }))],
    managers: [401, 402].map(n => ({
      id: String(n), fullName: "Manager", status: "ACTIVE",
      customerLink: { status: "ACTIVE", customerSiteId: catalog.id(n) },
    })),
    cases: Object.fromEntries(catalog.cases.map(c => [c.key, { id: c.key }])),
    member: { id: "member", fullName: "Mai" }, admin: { id: "admin" }, strict: true,
  };
  await seedInternalIssues(db, input);
  const all = [...rows.values()];
  assert.equal(all.length, 8);
  assert.equal(all.filter(r => r.serviceRequestId).length, 3);
  assert.equal(all.filter(r => r.siteReview === "WAITING").length, 1);
  assert.equal(all.filter(r => r.status === "PENDING" && !r.siteReview).length, 2);
  assert.ok(all.some(r => r.siteReview === null && r.status === "CLOSED_INTERNAL" && r.reviewNote));
  assert.ok(all.some(r => r.siteReview === "REJECTED" && r.reviewedBy === "401"));
  assert.ok(all.every(r => !("siteNote" in r) && r.siteReview !== "ESCALATED"));
  const pending = rows.get(catalog.id(8307));
  assert.equal(pending.status, "PENDING");
  assert.equal(pending.siteReview, null);
  assert.equal(pending.reportedBy, "member");
  pending.status = "CLOSED_INTERNAL";
  await seedInternalIssues(db, input);
  assert.equal(lastValue, 18n);
  assert.equal(rows.get(pending.id).status, "CLOSED_INTERNAL");
});
