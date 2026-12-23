// Dedicated migrated test databases only. Synthetic branch membership, real WO and Inventory HTTP.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');
const { createServer } = require('node:net');
const { once } = require('node:events');
const { Test } = require('@nestjs/testing');
const { configureApp } = require('@pbl6/service-kit');
const { BranchAccessClient } = require('@pbl6/auth');
const {
  fixtureBranchContext,
  requireTestDatabaseUrl,
  testJwtEnv,
  signTestAccessToken,
} = require('@pbl6/testing');
const inv = createRequire(
  resolve(__dirname, '../../inventory-service/package.json'),
);
const tenantId = randomUUID(),
  branchId = randomUUID(),
  userId = randomUUID();
const apps = [];
async function endpoint() {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port;
  await new Promise((done) => server.close(done));
  return 'http://127.0.0.1:' + port;
}
async function start(load, url) {
  const module = await Test.createTestingModule({
    imports: [load('./dist/app.module').AppModule],
  })
    .overrideProvider(BranchAccessClient)
    .useValue(fixtureBranchContext(branchId))
    .compile();
  const app = module.createNestApplication({ logger: false });
  apps.push(app);
  configureApp(app);
  await app.listen(Number(new URL(url).port), '127.0.0.1');
  return app.get(load('./dist/prisma/prisma.service').PrismaService);
}
async function main() {
  const work = await endpoint(),
    inventory = await endpoint();
  Object.assign(process.env, testJwtEnv(), {
    NODE_ENV: 'test',
    WORKORDER_SERVICE_URL: work,
    INVENTORY_SERVICE_URL: inventory,
    WORKORDER_DATABASE_URL: requireTestDatabaseUrl(
      'WORKORDER_TEST_DATABASE_URL',
    ),
    INVENTORY_DATABASE_URL: requireTestDatabaseUrl(
      'INVENTORY_TEST_DATABASE_URL',
    ),
    RABBITMQ_URL: '',
    ASSET_SERVICE_URL: 'http://asset.test',
    IDENTITY_SERVICE_URL: 'http://identity.test',
    ORGANIZATION_SERVICE_URL: 'http://organization.test',
    SERVICE_REQUEST_SERVICE_URL: 'http://requests.test',
    WORKORDER_ATTACHMENTS_ENABLED: 'false',
    WORKORDER_ATTACHMENT_WORKER_ENABLED: 'false',
  });
  const wo = await start(
    createRequire(resolve(__dirname, '../package.json')),
    work,
  );
  const stock = await start(inv, inventory);
  const token = signTestAccessToken({ tenantId, userId, role: 'TECHNICIAN' });
  const tech = await wo.technician.create({
    data: { tenantId, userId, branchId, employeeCode: 'FIELD-1' },
  });
  const warehouse = await stock.warehouse.create({
    data: { tenantId, branchId, name: 'Kho kỹ thuật', code: 'K1' },
  });
  const part = await stock.part.create({
    data: {
      tenantId,
      sku: 'V-01',
      name: 'Vòng bi',
      unit: 'cái',
      standardPrice: 250000,
    },
  });
  for (const decision of ['COVERED', 'CHARGE']) {
    const order = await wo.workOrder.create({
      data: {
        tenantId,
        branchId,
        serviceRequestId: randomUUID(),
        customerId: randomUUID(),
        equipmentId: randomUUID(),
        type: 'REPAIR',
        workOrderNo: 'FIELD-' + decision,
        title: 'Thay vòng bi',
        status: 'IN_PROGRESS',
        onsite: {
          step: 'DIAGNOSIS',
          version: 0,
          warranty: 'IN_WARRANTY',
          history: [],
          policy: null,
        },
      },
    });
    await wo.workOrderAssignment.create({
      data: {
        tenantId,
        workOrderId: order.id,
        technicianId: tech.id,
        status: 'ACCEPTED',
        assignedBy: randomUUID(),
      },
    });
    async function command(body, status = 201) {
      const response = await fetch(
        work + '/work-orders/' + order.id + '/onsite',
        {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
        },
      );
      const data = await response.json();
      assert.equal(response.status, status, JSON.stringify(data));
      return data;
    }
    const initial = await command({
      action: 'diagnose',
      version: 0,
      decision,
      cause: decision === 'COVERED' ? 'MANUFACTURING_DEFECT' : 'MISUSE',
      diagnosis: 'Hỏng vòng bi',
      plan: 'Thay hai vòng bi',
      warehouseId: warehouse.id,
      parts: [{ partId: part.id, quantity: 2 }],
    });
    let v = initial;
    if (decision === 'CHARGE') {
      assert.equal(v.step, 'QUOTE');
      assert.equal(v.proposal.total, 600000);
      const signature = await wo.workOrderAttachment.create({
        data: {
          tenantId,
          workOrderId: order.id,
          uploadedBy: userId,
          storageKey: 'test/' + randomUUID(),
          fileName: 'signature-quote-test.png',
          mimeType: 'image/png',
          sizeBytes: 100,
          checksumSha256: 'a'.repeat(64),
          verifiedAt: new Date(),
        },
      });
      const consent = {
        action: 'sign',
        version: 1,
        signatureId: signature.id,
        signer: 'Khách',
        title: 'Quản lý',
        phone: '0900000000',
        consent: true,
      };
      await stock.part.update({
        where: { id: part.id },
        data: { standardPrice: 300000 },
      });
      await command(consent, 409);
      await stock.part.update({
        where: { id: part.id },
        data: { standardPrice: 250000 },
      });
      v = await command(consent);
      await command(consent, 409);
      await stock.part.update({
        where: { id: part.id },
        data: { standardPrice: 310000 },
      });
    }
    assert.equal(v.step, 'WAITING');
    assert.equal(v.ticket.lines.length, 1);
    const refreshed = await command({ action: 'sync', version: v.version });
    assert.equal(refreshed.proposal.total, decision === 'COVERED' ? 0 : 600000);
    assert.equal(
      await stock.partRequest.count({
        where: { tenantId, workOrderId: order.id },
      }),
      1,
    );
    assert.equal(
      await stock.stockTransaction.count({ where: { tenantId } }),
      0,
    );
    console.log(decision, 'OK', refreshed.ticket.requestNo);
  }
}
main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const app of apps.reverse()) await app.close();
  });
