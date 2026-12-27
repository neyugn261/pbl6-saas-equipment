const assert = require("node:assert/strict");
const catalog = require("./catalog.cjs");
const base = "http://localhost:3000/api";
async function login(email) {
  const r = await fetch("http://localhost:3001/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email,
      password: process.env.SEED_DEMO_PASSWORD,
      scope: "business",
    }),
  });
  assert.ok(r.ok, "Cannot log in demo account " + email);
  return (await r.json()).accessToken;
}
async function request(path, token, body) {
  const r = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!r.ok)
    throw Error("Demo API " + r.status + " " + path + " " + (await r.text()));
  return r.json();
}
async function main() {
  assert.ok(
    process.env.SEED_DEMO_PASSWORD,
    "Load the local .env with SEED_DEMO_PASSWORD.",
  );
  const admin = await login("tenant.admin@demo.local");
  let rows = [];
  for (let page = 1; ; page++) {
    const result = await request(
      "/service-requests?status=CLOSED&pageSize=100&page=" + page,
      admin,
    );
    rows.push(...result.items);
    if (rows.length >= result.total) break;
    assert.ok(result.items.length, "Incomplete list of demo cases");
  }
  const row = rows.find((r) =>
    catalog.users.some(
      (u) => u.role === "CUSTOMER_ADMIN" && u.customerId === r.customerId,
    ),
  );
  assert.ok(row, "Run pnpm demo:seed first to provide a closed demo request.");
  const account = catalog.users.find(
    (u) => u.role === "CUSTOMER_ADMIN" && u.customerId === row.customerId,
  );
  const customer = await login(account.email);
  const feedback = await request(
    "/service-requests/" + row.id + "/feedback",
    customer,
  );
  if (feedback.canSubmit)
    await request("/service-requests/" + row.id + "/feedback", customer, {
      rating: 4,
      comment:
        "[DEMO] Nhân viên giải thích rõ kết quả. Mong được thông báo lịch hẹn sớm hơn.",
    });
  const costs = await request(
    "/service-requests/" + row.id + "/internal-costs",
    admin,
  );
  if (!costs.current)
    await request("/service-requests/" + row.id + "/internal-costs", admin, {
      version: 0,
      reason: "[DEMO] Chi phí nhân công và di chuyển mẫu",
      items: [
        {
          type: "LABOR",
          description: "Kiểm tra và sửa chữa tại chỗ — giờ công",
          quantity: 2,
          unitCost: "120000",
        },
        {
          type: "TRAVEL",
          description: "Di chuyển đến cơ sở — chuyến",
          quantity: 1,
          unitCost: "80000",
        },
      ],
    });
  console.log(
    JSON.stringify({
      requestNo: row.requestNo,
      requestId: row.id,
      customer: account.email,
      feedback: "Preserved existing or created demo rating",
      costs: "Preserved existing or created 320000 VND demo costs",
    }),
  );
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
