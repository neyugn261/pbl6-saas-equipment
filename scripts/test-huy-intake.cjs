/* Dedicated test DBs only. Real Identity login, Gateway, service APIs and RabbitMQ.
   Fixture writes use each owning service's Prisma client; no runtime cross-DB access. */
const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");
const { randomUUID } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const net = require("node:net");
const root = path.resolve(__dirname, "..");
const req = (name) =>
  createRequire(path.join(root, "apps", name + "-service", "package.json"));
const assetReq = req("asset"),
  identityReq = req("identity");
assetReq("dotenv").config({ path: path.join(root, ".env"), quiet: true });
const { requireTestDatabaseUrl, testJwtEnv } = assetReq("@pbl6/testing");
const { RabbitMqEventBus, OutboxRelay, Events, subscriptionQueues } = assetReq(
  "@pbl6/event-contracts",
);
const { Test } = assetReq("@nestjs/testing");
const { configureApp } = assetReq("@pbl6/service-kit");
const services = [
  "identity",
  "organization",
  "asset",
  "maintenance",
  "workorder",
  "service-request",
  "inventory",
  "notification",
];
const prefixes = { "service-request": "SERVICE_REQUEST" };
for (const name of services) {
  const key = (prefixes[name] || name.toUpperCase()) + "_TEST_DATABASE_URL";
  if (!process.env[key]) {
    const url = new URL(requireTestDatabaseUrl("ASSET_TEST_DATABASE_URL"));
    url.pathname = "/" + name.replace(/-/g, "_") + "_test_db";
    process.env[key] = url.href;
  }
}
const urls = Object.fromEntries(
  services.map((name) => {
    const key = prefixes[name] || name.toUpperCase();
    return [name, requireTestDatabaseUrl(key + "_TEST_DATABASE_URL")];
  }),
);
const broker = process.env.RABBITMQ_TEST_URL || process.env.RABBITMQ_URL;
assert.ok(broker, "A real test broker is required");
Object.assign(process.env, testJwtEnv(), {
  NODE_ENV: "test",
  RABBITMQ_URL: "",
  MAINTENANCE_SCHEDULER_ENABLED: "false",
  ASSET_QR_PORTAL_BASE_URL: "http://portal.test",
  BCRYPT_COST: "4",
  IDENTITY_EXPOSE_ACTIVATION_TOKEN: process.argv.includes('--accounts-only') ? 'true' : 'false',
});
for (const name of services)
  process.env[(prefixes[name] || name.toUpperCase()) + "_DATABASE_URL"] =
    urls[name];
const apps = {},
  dbs = {},
  ports = {},
  relays = [];
const evidence = [];
let bus, channel, connection;
const tenantId = randomUUID(),
  otherTenant = randomUUID(),
  exchange = "pbl6.test.model-policies." + randomUUID();
const password = "Intake-" + randomUUID() + "!";
const tenantCodeA = "POLICY-" + tenantId.slice(0, 8).toUpperCase(),
  tenantCodeB = "POLICY-" + otherTenant.slice(0, 8).toUpperCase();
async function port() {
  const s = net.createServer();
  await new Promise((resolve) => s.listen(0, "127.0.0.1", resolve));
  const p = s.address().port;
  await new Promise((resolve) => s.close(resolve));
  return p;
}
async function call(method, route, token, body, status = 200, headers = {}) {
  const response = await fetch(`http://127.0.0.1:${ports.gateway}${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(180000),
  });
  const data = await response.json().catch(() => null);
  assert.equal(
    response.status,
    status,
    `${method} ${route}: ${response.status} ${data?.code || ""} ${data?.message || ""}`,
  );
  return data;
}
const A = "/api/assets",
  M = "/api/maintenance",
  W = "/api/workorders",
  S = "/api";
async function start(name) {
  const r =
    name === "gateway"
      ? createRequire(path.join(root, "apps/api-gateway/package.json"))
      : req(name);
  const { AppModule } = r(
    path.join(
      root,
      "apps",
      name === "gateway" ? "api-gateway" : name + "-service",
      "dist/app.module.js",
    ),
  );
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    logger: ["error"],
    ...(name === "asset" ? { bodyParser: false } : {}),
  });
  if (name === "asset") app.useBodyParser("json", { limit: "6mb" });
  configureApp(app);
  if (name === "gateway")
    r(
      path.join(root, "apps/api-gateway/dist/gateway.setup.js"),
    ).configureGateway(app, app.get(r("@nestjs/config").ConfigService));
  await app.listen(ports[name], "127.0.0.1");
  apps[name] = app;
  if (name !== "gateway") {
    const { PrismaService } = r(
      path.join(
        root,
        "apps",
        name + "-service",
        "dist/prisma/prisma.service.js",
      ),
    );
    dbs[name] = app.get(PrismaService);
  }
}
async function login(email, code = tenantCodeA) {
  return (
    await call("POST", "/api/identity/auth/login", null, {
      tenantCode: code,
      email,
      password,
    })
  ).accessToken;
}
async function fixtureUser(role, tenant, email, customerId) {
  const user = await dbs.identity.user.create({
    data: {
      tenantId: tenant,
      userType: role.startsWith("CUSTOMER") ? "CUSTOMER" : "TENANT_STAFF",
      email,
      fullName: "Policy " + role,
      status: "ACTIVE",
      passwordHash: await identityReq("bcryptjs").hash(password, 4),
      roles: { create: { role: { connect: { code: role } } } },
    },
  });
  if (customerId) {
    const membership = await dbs.organization.customerUserMembership.create({
      data: { tenantId: tenant, customerId, userId: user.id, status: "ACTIVE" },
    });
    await dbs.identity.userCustomerLink.create({
      data: {
        userId: user.id,
        tenantId: tenant,
        customerId,
        membershipId: membership.id,
        status: "ACTIVE",
        sourceChangedAt: new Date(),
      },
    });
  }
  return user;
}
function relay(name) {
  const db = dbs[name];
  const scoped = {
    $transaction: (fn, options) =>
      db.$transaction(
        (tx) =>
          fn(
            new Proxy(tx, {
              get(target, key) {
                if (key !== "$queryRawUnsafe") return Reflect.get(target, key);
                return (sql, ...args) =>
                  target.$queryRawUnsafe(
                    sql.replace(
                      "WHERE status = 'PENDING' AND available_at <= now()",
                      "WHERE status = 'PENDING' AND available_at <= now() AND tenant_id = $2::uuid",
                    ),
                    ...args,
                    tenantId,
                  );
              },
            }),
          ),
        options,
      ),
  };
  const r = new OutboxRelay({
    db: scoped,
    publisher: bus,
    producer: name + "-service",
  });
  relays.push(r);
  return r;
}
async function drain(predicate) {
  const end = Date.now() + 15000;
  while (Date.now() < end) {
    for (const r of relays) await r.runOnce();
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 60));
  }
  throw Error("Timed out waiting for real event consumers");
}

const fs = require("node:fs");
const outDir = path.join(root, "docs/testing/artifacts/huy-intake");
fs.mkdirSync(outDir, { recursive: true });
const record = (name, details = {}) => {
  evidence.push({ name, result: "PASS", ...details });
  console.log("PASS", name, JSON.stringify(details));
};
async function runLoad(manager, model, customers, sites) {
    const loadRows = Array.from({ length: 2000 }, (_, index) => ({
      modelId: model.id,
      assetCode: `LOAD-${tenantId.slice(0, 8)}-${index}`,
      serialNumber: "00000LOAD" + index,
      serviceCommitment: {source:'SELLER_WORKBOOK',documentNo:'LOAD-2000',warranty:{status:'UNKNOWN'},maintenance:{status:'UNKNOWN'}},
      handoverDate: "2026-11-01",
    }));
    const loadBody = {
      customerId: customers[0].id,
      customerSiteId: sites[0].id,
      deliveryMethod: "STORE",
      allowPartial: true,
      rows: loadRows,
    };
    const ts = createRequire(path.join(root,'apps/web/package.json'))('typescript');
    const code=ts.transpileModule(fs.readFileSync(path.join(root,'apps/web/src/features/equipment/spreadsheet.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText;
    const spreadsheet={};new Function('exports',code)(spreadsheet);
    const equipmentRows=loadRows.map(row=>({customerCode:'C0',siteCode:'S0',manufacturerCode:'MFG',categoryCode:'CAT',modelCode:'MODEL',assetCode:row.assetCode,serialNumber:row.serialNumber,actualHandoverDate:row.handoverDate,deliveryMethod:'STORE',warrantyStatus:'UNKNOWN',maintenanceStatus:'UNKNOWN'}));
    const bytes=spreadsheet.makeXlsxWorkbook([{name:'Khách hàng và cơ sở',headers:['customerCode','customerName','siteCode','siteName','siteAddress'],rows:[{customerCode:'C0',customerName:'Buyer 0',siteCode:'S0',siteName:'Site 0',siteAddress:'Address 0'}]},{name:'Thiết bị bàn giao',headers:Object.keys(equipmentRows[0]),rows:equipmentRows},{name:'Điều khoản dịch vụ',headers:['policyCode','policyVersion','serviceType'],rows:[]}]);
    fs.writeFileSync(path.join(outDir,'load-workbook-2000.xlsx'),bytes);
    let started = performance.now();
    const preview = await call(
      "POST",
      A + "/bulk-handovers/preview",
      manager,
      loadBody,
      201,
    );
    const previewMs = Math.round(performance.now() - started);
    console.log("LOAD preview ms", previewMs);
    assert.equal(preview.count, 2000);
    assert.equal(
      preview.valid,
      true,
      JSON.stringify(preview.rows.filter((row) => !row.valid).slice(0, 5)),
    );
    started = performance.now();
    const loadKey=randomUUID();
    const imported = await call(
      "POST",
      A + "/bulk-handovers",
      manager,
      loadBody,
      201,
      { "Idempotency-Key": loadKey },
    );
    assert.equal(imported.registrations.length, 2000);
    record("Load 2000 rows real HTTP and PostgreSQL", {
      previewMs,
      importMs: Math.round(performance.now() - started),
      workbookBytes:bytes.length,transport:"actual workbook fixture; measured API preview/import with immutable commitments",
    });
    assert.deepEqual(await call('POST',A+'/bulk-handovers',manager,loadBody,201,{'Idempotency-Key':loadKey}), imported);
    assert.equal(await dbs.asset.equipment.count({where:{tenantId,assetCode:{startsWith:'LOAD-'}}}),2000);
    fs.writeFileSync(
      path.join(outDir, "load.json"),
      JSON.stringify(
        { date: new Date().toISOString(), ...evidence.at(-1) },
        null,
        2,
      ),
    );
}
async function runAccounts(manager, model, customers, sites) {
  const customerId=customers[0].id;
  const endpoint=A+`/seller-intake/customers/${customerId}/readiness`;
  assert.equal((await call('GET',endpoint,manager)).state,'MISSING_RECIPIENT');
  const registrations=[];
  async function draft(index) {
    const row=await call('POST',A+'/equipment-registrations',manager,{deliveryMethod:'CUSTOMER_SITE',equipment:{mode:'NEW',data:{modelId:model.id,customerId,customerSiteId:sites[0].id,assetCode:'ACCOUNT-'+index,serialNumber:'0000ACCOUNT'+index,handoverDate:'2026-11-01'}},warranty:{mode:'NONE',reason:'No service'},maintenance:{mode:'NONE',reason:'No service'},serviceCommitment:{source:'SELLER_WORKBOOK',warranty:{status:'NO'},maintenance:{status:'NO'}}},201,{'Idempotency-Key':randomUUID()});
    return call('POST',A+`/seller-intake/${row.id}/submit`,manager,{expectedVersion:1,reason:'Verified account dependency',sellerName:'Seller'},201);
  }
  registrations.push(await draft(0),await draft(1));
  assert.ok(registrations.every(row=>row.sellerWorkflow.phase==='WAITING_RECIPIENT'));
  const queue=await call('GET',A+'/seller-intake?state=WAITING_RECIPIENT',manager);
  assert.equal(queue.accountTasks.length,1);assert.equal(queue.accountTasks[0].count,2);
  const email='n4-buyer@test.local';
  await call('POST',`/api/organization/customers/${customerId}/contacts`,manager,{code:'N4',name:'Account recipient',email,customerSiteId:sites[0].id},201);
  const invitation={email,fullName:'N4 real invited customer',userType:'CUSTOMER',roles:['CUSTOMER_ADMIN']};
  const invited=await call('POST','/api/identity/users',manager,invitation,201);
  assert.ok(invited.activationToken,'Test-only activation token was not exposed');
  await call('POST','/api/identity/users',manager,invitation,409);
  assert.equal((await call('GET',endpoint,manager)).state,'INVITED_PENDING_ACTIVATION');
  await call('POST','/api/identity/users/activate',null,{token:invited.activationToken,password},200);
  assert.equal((await call('GET',endpoint,manager)).state,'MISSING_MEMBERSHIP');
  await call('POST',`/api/organization/customers/${customerId}/memberships`,manager,{userId:invited.user.id},201);
  assert.equal((await call('GET',endpoint,manager)).state,'READY');
  for(const row of registrations) {
    const sent=await call('POST',A+`/seller-intake/${row.id}/dispatch`,manager,{expectedVersion:row.version},201);
    assert.equal(sent.status,'PENDING_CUSTOMER_CONFIRMATION');
    await call('POST',A+`/seller-intake/${row.id}/dispatch`,manager,{expectedVersion:row.version},409);
    assert.equal(await dbs.asset.equipmentHandover.count({where:{tenantId,equipmentId:row.equipmentId}}),1);
  }
  assert.equal((await draft(2)).status,'PENDING_CUSTOMER_CONFIRMATION');
  assert.equal((await call('GET',A+'/seller-intake?state=WAITING_RECIPIENT',manager)).accountTasks.length,0);
  record('H6 real N4 invitation success/duplicate failure, activation, missing membership, link and versioned retry',{waitingEquipment:2,accountTasks:1,activationBeforeAndAfterIntake:true});
}
async function main() {
  for (const name of services) {
    const url = new URL(urls[name]),
      admin = new URL(url);
    admin.pathname = "/postgres";
    const client = new (assetReq("pg").Client)({
      connectionString: admin.href,
    });
    await client.connect();
    const dbName = url.pathname.slice(1);
    assert.equal(dbName, name.replace(/-/g, "_") + "_test_db");
    if (
      !(
        await client.query("select 1 from pg_database where datname=$1", [
          dbName,
        ])
      ).rowCount
    )
      await client.query(`CREATE DATABASE "${dbName}"`);
    await client.end();
    execFileSync(
      process.execPath,
      [req(name).resolve("prisma/build/index.js"), "migrate", "deploy"],
      {
        cwd: path.join(root, "apps", name + "-service"),
        env: process.env,
        stdio: "pipe",
      },
    );
  }
  for (const name of [...services, "gateway"]) ports[name] = await port();
  for (const name of [...services, "gateway"])
    process.env[
      (name === "gateway" ? "GATEWAY" : prefixes[name] || name.toUpperCase()) +
        "_SERVICE_URL"
    ] = `http://127.0.0.1:${ports[name]}`;
  process.env.IDENTITY_PORT = String(ports.identity);
  process.env.LOGIN_RATE_LIMIT = "1000";
  for (const name of [...services, "gateway"]) await start(name);
  for (const [id, code] of [
    [tenantId, tenantCodeA],
    [otherTenant, tenantCodeB],
  ]) {
    await dbs.organization.tenant.create({
      data: { id, code, name: "Seller test " + code, status: "ACTIVE" },
    });
    await dbs.identity.tenantDirectory.create({
      data: { tenantId: id, code, status: "ACTIVE" },
    });
  }
  const user = await fixtureUser(
    "SERVICE_MANAGER",
    tenantId,
    "intake-staff@test.local",
  );
  await dbs.identity.user.update({
    where: { id: user.id },
    data: {
      roles: { create: { role: { connect: { code: "TENANT_ADMIN" } } } },
    },
  });
  const manager = await login(user.email);
  const foreignUser = await fixtureUser(
    "SERVICE_MANAGER",
    otherTenant,
    "foreign@test.local",
  );
  const foreign = await login(foreignUser.email, tenantCodeB);
  const branch = await call(
    "POST",
    "/api/organization/branches",
    manager,
    { code: "B1", name: "Intake branch", address: "Test address" },
    201,
  );
  await call(
    "POST",
    `/api/organization/branches/${branch.id}/users`,
    manager,
    { userId: user.id, isPrimary: true },
    201,
  );
  const customers = [],
    sites = [];
  for (let i = 0; i < 2; i++) {
    const c = await call(
      "POST",
      "/api/organization/customers",
      manager,
      { code: "C" + i, name: "Buyer " + i },
      201,
    );
    customers.push(c);
    sites.push(
      await call(
        "POST",
        `/api/organization/customers/${c.id}/sites`,
        manager,
        {
          code: "S" + i,
          name: "Site " + i,
          address: "Address " + i,
          defaultServicingBranchId: branch.id,
        },
        201,
      ),
    );
  }
  await call(
    "POST",
    A + "/equipment-catalog/manufacturers",
    manager,
    { code: "MFG", name: "Seller manufacturer" },
    201,
  );
  await call(
    "POST",
    A + "/equipment-catalog/categories",
    manager,
    { code: "CAT", name: "Shared category" },
    201,
  );
  const model = await call(
    "POST",
    A + "/equipment-models",
    manager,
    {
      manufacturer: "Seller manufacturer",
      manufacturerCode: "MFG",
      category: "Shared category",
      categoryCode: "CAT",
      modelCode: "MODEL",
      name: "Serial model",
    },
    201,
  );
  if (process.argv.includes('--load-only')) { await runLoad(manager,model,customers,sites); return; }
  if (process.argv.includes('--accounts-only')) {await runAccounts(manager,model,customers,sites);return;}
  assert.equal(model.manufacturerCode, "MFG");
  assert.equal(model.categoryCode, "CAT");
  record("H1 taxonomy codes and model links");
  const terms = (w, m, doc = "DOC-01") => ({
    source: "SELLER_WORKBOOK",
    documentNo: doc,
    documentDate: "2026-11-01",
    deliveryEvidence: "Original signed evidence",
    warranty: {
      status: w,
      snapshot: {
        scope: "Own serial terms",
        coveredCauses: "Manufacturing defects",
      },
    },
    maintenance: {
      status: m,
      snapshot:
        m === "YES"
          ? { maintenanceCount: "2", fixedDates: "2026-12-01;2027-01-01" }
          : {},
    },
  });
  const makeRow = (index, w = "YES", m = "UNKNOWN", customerIndex = 0) => ({
    modelId: model.id,
    customerId: customers[customerIndex].id,
    customerSiteId: sites[customerIndex].id,
    assetCode: `H-${tenantId.slice(0, 8)}-${index}`,
    serialNumber: `00000${index}`,
    handoverDate: "2026-11-01",
    deliveryMethod: "STORE",
    warranty:
      w === "YES"
        ? {
            mode: "CREATE",
            startDate: "2026-11-01",
            endDate: index % 2 ? "2028-11-01" : "2027-11-01",
            warrantyType: "SELLER_COMMITMENT",
            terms: "Per serial",
          }
        : w === "NO"
          ? { mode: "NONE", reason: "Not included" }
          : { mode: "UNCONFIRMED" },
    maintenance:
      m === "NO"
        ? { mode: "NONE", reason: "Not included" }
        : { mode: "UNCONFIRMED" },
    serviceCommitment: terms(w, m),
  });
  const rows = [
    makeRow(0, "YES", "NO"),
    makeRow(1, "NO", "YES"),
    makeRow(2, "YES", "YES", 1),
    makeRow(3, "NO", "NO", 1),
    { ...makeRow(4), serialNumber: "" },
  ];
  const body = {
    customerId: customers[0].id,
    customerSiteId: sites[0].id,
    deliveryMethod: "STORE",
    allowPartial: true,
    rows,
  };
  const key = randomUUID();
  const batch = await call("POST", A + "/bulk-handovers", manager, body, 201, {
    "Idempotency-Key": key,
  });
  assert.equal(batch.status, "PARTIAL");
  assert.equal(batch.registrations.length, 4);
  assert.deepEqual(
    await call("POST", A + "/bulk-handovers", manager, body, 201, {
      "Idempotency-Key": key,
    }),
    batch,
  );
  record("H3 partial and exact lost-response replay");
  const completed = [];
  for (const row of batch.registrations) {
    const result = await call(
      "POST",
      A + `/seller-intake/${row.id}/submit`,
      manager,
      {
        expectedVersion: row.version,
        reason: "Checked signed workbook",
        sellerName: "Seller tenant",
      },
      201,
    );
    assert.equal(result.status, "COMPLETED");
    completed.push(result);
  }
  const fixed = {
    ...body,
    rows: [...rows.slice(0, 4), { ...rows[4], serialNumber: "fixed-000004" }],
  };
  const reimport = await call(
    "POST",
    A + "/bulk-handovers",
    manager,
    fixed,
    201,
    { "Idempotency-Key": randomUUID() },
  );
  assert.equal(reimport.registrations[0].id, batch.registrations[0].id);
  assert.equal(reimport.rows[0].classification, "EXISTING");
  record("H3 correction and reconciliation after completion");
  const account = await fixtureUser(
      "CUSTOMER_ADMIN",
      tenantId,
      "buyer0@test.local",
      customers[0].id,
    ),
    customerToken = await login(account.email);
  const otherAccount = await fixtureUser(
      "CUSTOMER_ADMIN",
      tenantId,
      "buyer1@test.local",
      customers[1].id,
    ),
    otherToken = await login(otherAccount.email);
  const regular = await fixtureUser(
      "CUSTOMER_USER",
      tenantId,
      "customer-user@test.local",
      customers[0].id,
    ),
    regularToken = await login(regular.email);
  const cSite = { ...makeRow(100), deliveryMethod: "CUSTOMER_SITE" };
  const draft = await call(
    "POST",
    A + "/equipment-registrations",
    manager,
    {
      deliveryMethod: "CUSTOMER_SITE",
      equipment: {
        mode: "NEW",
        data: {
          modelId: model.id,
          customerId: customers[0].id,
          customerSiteId: sites[0].id,
          assetCode: cSite.assetCode,
          serialNumber: cSite.serialNumber,
          handoverDate: cSite.handoverDate,
        },
      },
      warranty: cSite.warranty,
      maintenance: cSite.maintenance,
      serviceCommitment: cSite.serviceCommitment,
    },
    201,
    { "Idempotency-Key": randomUUID() },
  );
  const waiting = await call(
    "POST",
    A + `/seller-intake/${draft.id}/submit`,
    manager,
    {
      expectedVersion: 1,
      reason: "Requires live customer acceptance",
      sellerName: "Seller tenant",
    },
    201,
  );
  assert.equal(waiting.status, "PENDING_CUSTOMER_CONFIRMATION");
  await call(
    "GET",
    A + `/my/equipment-handovers/${waiting.handoverId}`,
    otherToken,
    undefined,
    404,
  );
  await call(
    "POST",
    A + `/my/equipment-handovers/${waiting.handoverId}/accept`,
    regularToken,
    { expectedVersion: 1 },
    403,
  );
  await call(
    "POST",
    A + `/my/equipment-handovers/${waiting.handoverId}/accept`,
    customerToken,
    { expectedVersion: 99 },
    409,
  );
  await call(
    "POST",
    A + `/my/equipment-handovers/${waiting.handoverId}/reject`,
    customerToken,
    { expectedVersion: 1, reason: "Check document" },
    200,
  );
  const reopened = await call(
    "GET",
    A + `/equipment-registrations/${draft.id}`,
    manager,
  );
  const resent = await call(
    "POST",
    A + `/seller-intake/${draft.id}/submit`,
    manager,
    {
      expectedVersion: reopened.version,
      reason: "Document rechecked",
      sellerName: "Seller tenant",
    },
    201,
  );
  await call(
    "POST",
    A + `/my/equipment-handovers/${resent.handoverId}/accept`,
    customerToken,
    { expectedVersion: 1 },
    200,
  );
  record("H5 live role/version checks, rejection, resend, late acceptance");
  await call(
    "GET",
    A + `/equipment/${draft.equipmentId}`,
    otherToken,
    undefined,
    404,
  );
  await call(
    "GET",
    A + `/equipment/${draft.equipmentId}`,
    foreign,
    undefined,
    404,
  );
  const requests = await call(
    "POST",
    "/api/service-requests",
    customerToken,
    {
      equipmentId: draft.equipmentId,
      type: "REPAIR",
      title: "Serial-specific failure",
      description: "Manufacturing issue after delivery",
    },
    201,
    { "Idempotency-Key": randomUUID() },
  );
  await call(
    "POST",
    `/api/service-requests/${requests.id}/review`,
    manager,
    {},
    200,
  );
  await call(
    "POST",
    `/api/service-requests/${requests.id}/warranty-assessment`,
    manager,
    {
      expectedVersion: 0,
      cause: "MANUFACTURING_DEFECT",
      decision: "COVERED",
      reason: "Checked the signed original serial warranty",
    },
    409,
  );
  const assessment = await call("GET", `/api/service-requests/${requests.id}`, manager);
  assert.equal(assessment.onsite, true);
  assert.equal(
    assessment.appliedWarrantyPolicy.schema,
    "seller-warranty.v1",
  );
  assert.equal(
    assessment.appliedWarrantyPolicy.registrationId,
    draft.id,
  );
  record(
    "H4/H7 Customer Admin repair and per-serial warranty snapshot before onsite diagnosis",
    { serviceRequestId: requests.id },
  );
  const receipt0 = await call(
      "GET",
      A + `/seller-receipts?customerId=${customers[0].id}`,
      customerToken,
    ),
    receipt1 = await call(
      "GET",
      A + `/seller-receipts?customerId=${customers[1].id}`,
      otherToken,
    );
  assert.ok(receipt0.items.length && receipt1.items.length);
  assert.ok(
    receipt0.items.every((r) => r.snapshot.customerId === customers[0].id),
  );
  await call(
    "GET",
    A + `/seller-receipts?customerId=${customers[0].id}`,
    otherToken,
    undefined,
    404,
  );
  record("H7 separate customer receipts and isolation");
  // Publish completion snapshots on a private test exchange through the real Asset outbox.
  bus = new RabbitMqEventBus({ url: broker, exchange });
  const seen = new Set();
  bus.subscribe({
    queue: exchange + ".seller",
    events: [Events.SellerEquipmentHandoverCompleted],
    handler: async (event) => {
      seen.add(event.eventId);
    },
  });
  await bus.start();
  relay("asset");
  await drain(() => seen.size >= completed.length);
  record("Maintenance handoff producer real RabbitMQ", {
    uniqueCompletionEvents: seen.size,
    consumer:
      "test contract fixture; owner Maintenance consumer not implemented",
  });
  if (!process.argv.includes("--skip-load")) await runLoad(manager, model, customers, sites);
  await require("./test-huy-intake-browser.cjs")({
    root,
    ports,
    tenantCode: tenantCodeA,
    password,
    email: user.email,
    customerEmail: account.email,
    registrationId: reimport.registrations[4].id,
    handoverId: resent.handoverId,
    customerId: customers[0].id,
    outDir,
  });
}
main()
  .catch((error) => {
    console.error(error.message);
    evidence.push({ name: "run", result: "FAIL", message: error.message });
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.writeFileSync(
      path.join(outDir, process.argv.includes("--load-only") ? "load-run.json" : process.argv.includes("--accounts-only") ? "accounts.json" : "results.json"),
      JSON.stringify(
        { date: new Date().toISOString(), tenantId, otherTenant, evidence },
        null,
        2,
      ),
    );
    if (bus) await bus.close().catch(() => {});
    for (const app of Object.values(apps).reverse())
      await app.close().catch(() => {});
    try {
      const connection = await assetReq("amqplib").connect(broker),
        channel = await connection.createChannel();
      for (const name of Object.values(
        subscriptionQueues(exchange + ".seller"),
      ))
        await channel.deleteQueue(name);
      await channel.deleteExchange(exchange);
      await connection.close();
    } catch {}
  });
