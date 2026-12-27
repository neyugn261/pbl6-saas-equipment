const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");
module.exports = async function ({
  call, users, branchA, branchB, otherTenant, tenantCodeB, notificationEvents,
  drain,
  dbs,
  tenantId,
  tenantCodeA,
  customerUser,
  customerToken: admin, admin: tenantAdmin,
  otherCustomerToken,
  customer,
  siteA,
  siteB,
  eqA,
  eqB,
  fixtureUser,
  login,
  identityReq,
  root,
  ports,
}) {
  const { enqueueRecipientSnapshot } = identityReq(
    path.join(root, "apps/identity-service/dist/events/recipient-snapshots.js"),
  );
  await dbs.identity.$transaction((tx) =>
    enqueueRecipientSnapshot(tx, customerUser.id),
  );
  for (const manager of [users.managerA, users.managerB]) {
    await dbs.identity.$transaction(tx => enqueueRecipientSnapshot(tx, manager.id));
  }
  const M = "/api/identity/site-managers",
    R = "/api/service-requests/issue-reports",
    E = "/api/assets/equipment",
    A = "/api/identity/auth/",
    site = "/api/organization/sites/" + siteA.id + "/manager";
  const password = randomUUID() + "cD4!";
  const provision = (s) => ({
    fullName: "Quản lý " + s.name,
    email: randomUUID() + "@site.test",
    customerSiteId: s.id,
    provisionKey: randomUUID(),
  });
  const first = provision(siteA);
  first.phone = '0900000001';
  const invalid = await call('POST', M, admin, {
    ...first, temporaryPassword: 'abc12345',
  }, 400);
  assert.equal(invalid.code, 'VALIDATION_FAILED');
  assert.ok(invalid.details.some(message => message.includes('temporaryPassword')));
  const a = await call("POST", M, admin, first, 201),
    b = await call("POST", M, admin, provision(siteB), 201);
  assert.equal(a.assignment, "SYNCING");
  assert.equal(b.assignment, "SYNCING");
  console.log("PASS provision");
  await drain(
    async () =>
      (await dbs.identity.userCustomerLink.count({
        where: { userId: { in: [a.id, b.id] }, status: "ACTIVE" },
      })) === 2,
  );
  const sign = async (user) => {
    assert.equal(user.status, 'INVITED');
    assert.ok(!user.activationToken);
    const { decryptActivationUrl } = identityReq(path.join(root, 'apps/identity-service/dist/users/activation-secret.js'));
    const job = await dbs.identity.activationDelivery.findFirstOrThrow({ where: { email: user.email } });
    const url = decryptActivationUrl(job.ciphertext, process.env.IDENTITY_ACTIVATION_ENCRYPTION_KEY);
    const token = new URLSearchParams(new URL(url).hash.slice(1)).get('token');
    const endpoint = '/api/identity/users/activate';
    const session = await call('POST', endpoint, null, { token, password }, 200);
    await call('POST', endpoint, null, { token, password }, 422);
    return session.accessToken;
  };
  const left = await sign(a),
    right = await sign(b);
  assert.equal((await call("GET", A + "me", left)).customerSiteId, siteA.id);
  const sites = "/api/organization/sites/";
  assert.equal((await call("GET", sites + siteA.id, left)).id, siteA.id);
  await call("GET", sites + siteB.id, left, undefined, 404);
  assert.equal((await call("GET", E, left)).total, 1);
  await call("GET", E + "/" + eqB.id, left, undefined, 404);
  const content = { title: "Cần kiểm tra", description: "Máy không hoạt động" };
  await call("POST", R, left, { ...content, equipmentId: eqB.id }, 404);
  await call(
    "POST",
    "/api/service-requests",
    left,
    { ...content, type: "REPAIR", equipmentId: eqB.id },
    422,
  );
  console.log("PASS initial password and scope");
  const member = await fixtureUser("CUSTOMER_USER",tenantId,"member@site.test",customer.id);
  const token = await login(member.email);
  await dbs.identity.$transaction(tx=>enqueueRecipientSnapshot(tx,member.id));
  for (const actor of [token,right]){
    const company=await call('GET','/api/organization/site-members/company',actor);
    assert.deepEqual(Object.keys(company),['name']);
    assert.ok(company.name);
  }
  const qr = await call('POST',E+'/'+eqB.id+'/qr-codes',users.managerB.token,{},201);
  const lookup='/api/assets/qr/member/'+qr.token;
  const membership='/api/organization/site-members/'+siteB.id;
  const input={...content,equipmentId:eqB.id,qrToken:qr.token};
  assert.equal((await call('GET',lookup,token)).membership,'NONE');
  await call('GET','/api/assets/qr/'+qr.token,left,undefined,404);
  assert.equal((await call('GET','/api/assets/qr/'+qr.token,right)).id,eqB.id);
  await call('POST',R,token,input,403);
  await call('POST', membership + '/join', token, {}, 404);
  await call('POST', membership + '/add', token, { email: member.email }, 403);
  await call('GET',membership,left,undefined,403);
  await call('POST', membership + '/add', admin, { email: member.email }, 201);
  const members = await call('GET', membership, right);
  assert.equal(members.length, 1);
  assert.equal(members[0].status, 'ACTIVE');
  const decision=membership+'/'+members[0].id+'/decision';
  await call('POST',decision,right,{status:'ACTIVE'},400);
  assert.equal((await call('GET',lookup,token)).id,eqB.id);
  await call('POST',R,token,{...input,equipmentId:eqA.id},404);
  const created=await call('POST',R,token,input,201);
  assert.equal(created.displayStatus,'SITE_PENDING');
  const queryB = new URLSearchParams({ siteId: siteB.id, displayStatus: 'SITE_PENDING', pageSize: '1' });
  const queue = await call('GET', R + '?' + queryB, token);
  assert.equal(queue.total, 1);
  assert.equal(queue.items[0].id, created.id);
  assert.ok(!('serviceRequestId' in queue.items[0]));
  await call('POST', R + '/' + created.id + '/forward', left, { ...content, type: 'REPAIR' }, 404);
  await call('POST', '/api/service-requests', token, { ...content, type: 'REPAIR', equipmentId: eqB.id }, 403);
  await call('POST',R,token,input,409);
  await call('POST',R+'/'+created.id+'/close',left,{reviewNote:'wrong site'},404);
  await drain(()=>dbs.notification.notification.findFirst({where:{tenantId,userId:b.id,type:'CustomerIssueReported',payload:{path:['resourceId'],equals:created.id}}}));
  const review={decision:'CLOSED',reviewNote:'Đã kiểm tra'};
  await call('POST',R+'/'+created.id+'/triage',left,review,409);
  await call('POST',R+'/'+created.id+'/triage',right,review,201);
  await call('POST',R+'/'+created.id+'/triage',right,review,409);
  await call('POST',R+'/'+created.id+'/close',admin,{reviewNote:'Đã xong'},409);
  assert.equal((await call('GET',R+'/'+created.id,token)).displayStatus,'CLOSED_INTERNAL');
  const membersA = '/api/organization/site-members/' + siteA.id;
  await call('POST', membersA + '/add', left, { email: member.email }, 201);
  await call('POST', decision, right, { status: 'REVOKED' }, 201);
  await call('POST', membership + '/join', token, {}, 404);
  assert.deepEqual(await call('GET', lookup, token), { customerSiteId: siteB.id, membership: 'REVOKED' });
  const remaining = await call('GET', '/api/assets/qr/member/equipment/list', token);
  assert.deepEqual(remaining.items.map(item => item.id), [eqA.id]);
  assert.equal((await call('GET', R + '?siteId=' + siteB.id, token)).total, 0);
  await call('POST',R,token,input,403);
  await call('GET',R+'/'+created.id,token,undefined,404);
  await call('POST',membership+'/add',right,{email:member.email},201);
  assert.equal((await call('GET',lookup,token)).membership,'ACTIVE');
  const restored = await call('GET', '/api/assets/qr/member/equipment/list', token);
  assert.deepEqual(restored.items.map(item => item.id).sort(), [eqA.id, eqB.id].sort());
  const rejected=await call('POST',R,token,input,201);
  await call('POST',R+'/'+rejected.id+'/triage',right,{decision:'REJECTED',reviewNote:'Không có lỗi'},201);
  assert.equal((await call('GET',R+'/'+rejected.id,token)).displayStatus,'SITE_REJECTED');
  const closed=await call('POST',R,token,input,201);
  await call('POST',R+'/'+closed.id+'/triage',right,{decision:'CLOSED',reviewNote:'Xử lý tại chỗ'},201);
  await call('POST',R,token,input,409);
  console.log('PASS QR membership, scoped notification, duplicate prevention, triage and revocation');
  const pending=await dbs.asset.equipment.create({data:{
    tenantId,customerId:customer.id,customerSiteId:siteB.id,modelId:eqB.modelId,assetCode:'PENDING-TEST',serialNumber:'PENDING-TEST',status:'OUT_OF_SERVICE'
  }});
  await dbs.asset.equipmentRegistration.create({data:{
    tenantId,equipmentId:pending.id,createActorId:users.managerB.id,updatedBy:users.managerB.id,
    createKey:randomUUID(),createRequestHash:'a'.repeat(64),deliveryMethod:'CUSTOMER_SITE',createdWithEquipment:true,
    importedCommitment:{source:'SELLER_WORKBOOK',sellerHandoverStatus:'PENDING',warranty:{status:'YES',snapshot:{startBasis:'HANDOVER',durationMonths:'12'}},maintenance:{status:'NO'}}
  }});
  const receipt=E+'/'+pending.id+'/confirm-receipt';
  assert.equal((await call('GET',E,admin)).items.find(x=>x.id===pending.id).pendingReceipt,true);
  await call('POST',receipt,token,{},403);
  await call('POST',receipt,left,{},404);
  await call('POST',receipt,otherCustomerToken,{},404);
  // Either request may win. Check both HTTP results before testing a later replay.
  const confirm = async () => {
    const response = await fetch('http://127.0.0.1:' + ports.gateway + receipt, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + right, 'content-type': 'application/json' },
      body: '{}',
      signal: AbortSignal.timeout(20000),
    });
    return { status: response.status, data: await response.json() };
  };
  const results = await Promise.all([confirm(), confirm()]);
  results.sort((a, b) => a.status - b.status);
  assert.deepEqual(results.map(r => r.status), [200, 409]);
  assert.equal(results[1].data.code, 'RECEIPT_UNAVAILABLE');
  const confirmed = results[0].data;
  assert.equal(confirmed.equipmentId, pending.id);
  assert.equal(confirmed.status,'ACTIVE');
  await call('POST',receipt,admin,{},409);
  const warranty=await dbs.asset.warranty.findFirstOrThrow({where:{tenantId,equipmentId:pending.id}});
  assert.equal(warranty.startDate.toISOString().slice(0,10),confirmed.handoverDate);
  const saved=await dbs.asset.equipmentRegistration.findFirstOrThrow({where:{equipmentId:pending.id}});
  assert.equal(saved.completedBy,b.id);
  assert.equal(saved.status,'COMPLETED');
  await drain(() => dbs.notification.notification.findFirst({where: {
    tenantId, userId: customerUser.id, type: 'EquipmentReceiptConfirmed', payload: {path:['resourceId'], equals:pending.id},
  }}));
  const receiptScope = { tenantId, equipmentId: pending.id };
  assert.equal(await dbs.asset.warranty.count({ where: receiptScope }), 1);
  const audits = await dbs.asset.equipmentHistory.findMany({
    where: { ...receiptScope, eventType: 'CUSTOMER_RECEIPT_CONFIRMED' },
  });
  assert.equal(audits.length, 1);
  assert.equal(audits[0].referenceId, saved.id);
  assert.equal(audits[0].createdBy, b.id);
  assert.equal(audits[0].changes.warrantyId, warranty.id);
  assert.equal(audits[0].changes.handoverDate, confirmed.handoverDate);
  const vietnamDate = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  });
  assert.equal(confirmed.handoverDate, vietnamDate.format(saved.completedAt));
  console.log('PASS concurrent receipt, single audit and warranty, replay and scope');
  const room = (site, name, parentId, type = 'ROOM') =>
    call('POST', sites + site.id + '/import-locations', tenantAdmin, { name, parentId, type }, 201);
  const floor = await room(siteA, 'Tầng 1', undefined, 'FLOOR');
  const target = await room(siteA, 'Phòng A', floor.id);
  const inactive = await room(siteA, 'Phòng B', floor.id);
  await call('PATCH', '/api/organization/locations/' + inactive.id, admin, { status: 'INACTIVE' });
  const pathA = E + '/' + eqA.id;
  const move = (token, locationId, status = 200) => call('PATCH', pathA + '/location', token, { locationId }, status);
  await call('GET', sites + siteA.id + '/locations', right, undefined, 404);
  assert.equal((await call('GET', sites + siteA.id + '/locations', left)).length, 3);
  const otherRoom = await room(siteB, 'Khác cơ sở');
  await move(left, otherRoom.id, 422);
  await move(left, inactive.id, 422);
  await move(left, floor.id, 422);
  await move(right, target.id, 404);
  await move(admin, otherRoom.id, 422);
  await drain(async () => (await dbs.notification.recipientSnapshot.count({where: {tenantId, userType: 'TENANT_STAFF'}})) >= 2);
  const moved = await move(left, target.id);
  assert.equal(moved.locationDisplay?.name, 'Tầng 1 › Phòng A');
  assert.equal(moved.batchCode, null);
  assert.ok(!('sellerImport' in moved));
  await move(left, target.id);
  const list = await call('GET', E + '?locationId=' + target.id, left);
  assert.equal(list.locationCounts[target.id], 1);
  assert.deepEqual(list.items[0].locationDisplay, moved.locationDisplay);
  const history = await dbs.asset.equipmentHistory.findMany({where: { tenantId, equipmentId: eqA.id, eventType: 'MOVED' }});
  assert.equal(history.length, 1);
  assert.equal(history[0].createdBy, a.id);
  assert.equal(history[0].metadata.fromLocationId, null);
  assert.equal(history[0].metadata.toLocationId, target.id);
  const notifications = () => dbs.notification.notification.findMany({where: {tenantId, type: 'EquipmentMoved'}});
  await drain(async () => (await notifications()).length === 2);
  const notices = await notifications();
  const [event] = await dbs.asset.$queryRaw`SELECT * FROM outbox_events WHERE event_type='EquipmentMoved' AND aggregate_id=${eqA.id}::uuid`;
  await notificationEvents.handle(identityReq('@pbl6/event-contracts').envelopeFromRow(event, 'asset-service'));
  assert.equal((await notifications()).length, 2);
  assert.deepEqual(notices.map(n => n.userId).sort(), [customerUser.id, users.managerA.id].sort());
  assert.ok((await call('GET', '/api/notifications', users.managerA.token)).items.some(n => n.resourceId === eqA.id));
  for (const prefix of ['/api/maintenance/site-maintenance/', '/api/workorders/work-orders/site-equipment/', R + '/site-equipment/']) {
    assert.deepEqual(await call('GET', prefix + eqA.id, left), []);
    await call('GET', prefix + eqA.id, right, undefined, 404);
  }
  const date = new Date('2030-01-01');
  await dbs.maintenance.maintenancePlan.create({ data: {
    tenantId, customerId: customer.id, customerSiteId: siteA.id, equipmentId: eqA.id,
    name: 'Bảo trì định kỳ', description: 'Private', anchorDate: date, nextDueDate: date,
    frequencyUnit: 'MONTH', frequencyValue: 3, branchId: branchA.id,
  }});
  assert.deepEqual(await call('GET', '/api/maintenance/site-maintenance/' + eqA.id, left),
    [{name: 'Bảo trì định kỳ', date: '2030-01-01'}]);
  const plans = '/api/maintenance/maintenance-plans';
  assert.equal((await call('GET', plans, left)).total, 1);
  assert.equal((await call('GET', plans, right)).total, 0);
  console.log('PASS site tree, move, history, notifications and service reads');
  const secondCustomer = await dbs.organization.customer.create({ data: { tenantId: otherTenant, code: 'OTHER', name: 'Other tenant' } });
  const secondSite = await dbs.organization.customerSite.create({ data: {
    tenantId: otherTenant, customerId: secondCustomer.id, name: 'Other tenant site', code: 'A', address: 'A',
  } });
  const secondRoom = await dbs.organization.location.create({data: {
    tenantId: otherTenant, customerSiteId: secondSite.id, name: 'Phòng C', type: 'ROOM',
  }});
  const secondModel = await dbs.asset.equipmentModel.create({data: {
    tenantId: otherTenant, manufacturer: 'Test', modelCode: 'MODEL', name: 'Model',
  }});
  const secondEquipment = await dbs.asset.equipment.create({data: {
    tenantId: otherTenant, customerId: secondCustomer.id, customerSiteId: secondSite.id, modelId: secondModel.id,
    assetCode: eqA.assetCode, serialNumber: eqA.serialNumber, handoverDate: new Date(),
  }});
  const adminB = await fixtureUser('CUSTOMER_ADMIN', otherTenant, 'second@site.test', secondCustomer.id);
  await dbs.identity.$transaction(tx => enqueueRecipientSnapshot(tx, adminB.id));
  const ownerB = await login(adminB.email, tenantCodeB);
  await call('POST', receipt, ownerB, {}, 404);
  await call('GET', R + '/' + created.id, ownerB, undefined, 404);
  await call('GET', membership, ownerB, undefined, 404);
  const userB = await call('POST', M, ownerB, provision(secondSite), 201);
  await drain(() => dbs.identity.userCustomerLink.findFirst({where:{userId: userB.id, status: 'ACTIVE'}}));
  const sessionB = await sign(userB);
  await move(sessionB, target.id, 404);
  await move(left, secondRoom.id, 422);
  await call('GET', pathA, sessionB, undefined, 404);
  const pathB = E + '/' + secondEquipment.id;
  await call('GET', pathB, left, undefined, 404);
  await call('PATCH', pathB + '/location', sessionB, {locationId: secondRoom.id});
  assert.equal((await call('GET', pathB, sessionB)).locationDisplay.name, secondRoom.name);
  console.log('PASS two tenants, shared model and asset codes');
  const createReport = (photoIds = []) => call(
    "POST", R, left, { ...content, equipmentId: eqA.id, photoIds }, 201,
  );
  const { MINIO_ENDPOINT, MINIO_ACCESS_KEY, MINIO_SECRET_KEY } = process.env;
  let report, photoCheck, cleanup;
  try {
  if (MINIO_ENDPOINT && MINIO_ACCESS_KEY && MINIO_SECRET_KEY) {
    const storageRequire = createRequire(path.join(root, "apps/service-request-service/package.json"));
    const { S3Client, DeleteObjectCommand } = storageRequire("@aws-sdk/client-s3");
    const protocol = process.env.MINIO_USE_SSL === "true" ? "https" : "http";
    const storage = new S3Client({
      endpoint: `${protocol}://${MINIO_ENDPOINT}:${process.env.MINIO_PORT || 9000}`,
      region: process.env.MINIO_REGION || "us-east-1",
      forcePathStyle: true,
      credentials: { accessKeyId: MINIO_ACCESS_KEY, secretAccessKey: MINIO_SECRET_KEY },
    });
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP1sAAAAASUVORK5CYII=", "base64");
    const address = `http://127.0.0.1:${ports.gateway}${R}`;
    const body = new FormData();
    body.set("file", new Blob([png], { type: "image/png" }), "issue.png");
    let photoId;
    try {
      const upload = await fetch(address + "/attachments", {
        method: "POST", headers: { authorization: `Bearer ${left}` }, body,
      });
      assert.equal(upload.status, 201, "issue photo upload through Gateway");
      ({ id: photoId } = await upload.json());
      report = await createReport([photoId]);
      const route = `/${report.id}/attachments/${photoId}`;
      await call("GET", R + route, right, undefined, 404);
      for (const token of [sessionB, otherCustomerToken]) await call('GET', R + route, token, undefined, 404);
      const photo = await fetch(address + route, { headers: { authorization: `Bearer ${admin}` } });
      assert.equal(photo.status, 200);
      assert.equal(photo.headers.get("content-type"), "image/png");
      assert.deepEqual(Buffer.from(await photo.arrayBuffer()), png);
      console.log("PASS issue photo upload, download and site scope");
    } finally {
      cleanup = async () => {
        try {
          if (photoId) await storage.send(new DeleteObjectCommand({
            Bucket: process.env.ISSUE_PHOTO_BUCKET || "customer-issue-photos", Key: photoId,
          }));
        } finally { storage.destroy(); }
      };
    }
    const originalId = report.id;
    photoCheck = async (token, status) => {
      const response = await fetch(address + '/' + originalId + '/attachments/' + photoId, {
        headers: { authorization: 'Bearer ' + token },
      });
      assert.equal(response.status, status);
      if (status === 200) assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
    };
  } else {
    report = await createReport();
  }
  await call("GET", R + "/" + report.id, right, undefined, 404);
  await call("GET", R + "/" + report.id, otherCustomerToken, undefined, 404);
  for (const selector of [eqA.assetCode, eqA.serialNumber]) {
    const query = new URLSearchParams({ q: selector.toLowerCase() });
    const result = await call("GET", `${R}?${query}`, admin);
    assert.deepEqual(result.items.map(({ id }) => id), [report.id]);
    assert.equal((await call("GET", `${R}?${query}`, right)).total, 0);
  }
  assert.equal((await call("GET", R + "/summary", left)).pending, 1);
  assert.equal(
    await dbs["service-request"].serviceRequest.count({ where: { tenantId } }),
    0,
  );
  await drain(() =>
    dbs.notification.notification.findFirst({
      where: {
        tenantId,
        userId: customerUser.id,
        type: "CustomerIssueReported",
      },
    }),
  );
  const handoff = report;
  report = await createReport();
  await call(
    "POST",
    R + "/" + report.id + "/close",
    admin,
    { reviewNote: "Đã xử lý tại chỗ" },
    201,
  );
  await drain(() =>
    dbs.notification.notification.findFirst({
      where: { tenantId, userId: a.id, type: "CustomerIssueUpdated" },
    }),
  );
  assert.equal(
    (await call("GET", R + "/" + report.id, left)).displayStatus,
    "CLOSED_INTERNAL",
  );
  const inbox = await call("GET", "/api/notifications?readStatus=UNREAD", left);
  const notification = inbox.items.find(({ resourceId }) => resourceId === report.id);
  assert.ok(notification);
  await call("PATCH", `/api/notifications/${notification.id}/read`, left);
  const read = await call("GET", "/api/notifications?readStatus=READ", left);
  assert.ok(read.items.some(({ id, readAt }) => id === notification.id && readAt));
  console.log("PASS internal close and recipient");
  // Use a fresh member so the earlier rate-limit case cannot affect this race.
  const author = await fixtureUser('CUSTOMER_USER', tenantId, 'forward@site.test', customer.id);
  const authorSession = await login(author.email);
  await call('POST', membersA + '/add', left, { email: author.email }, 201);
  const qrA = await call('POST', E + '/' + eqA.id + '/qr-codes', users.managerA.token, {}, 201);
  const second = await call('POST', R, authorSession,
    { ...content, equipmentId: eqA.id, qrToken: qrA.token }, 201);
  assert.equal(second.displayStatus, 'SITE_PENDING');
  const pendingPath = R + '?displayStatus=ACTION_REQUIRED&siteId=' + siteA.id + '&pageSize=1';
  for (const actor of [left, admin]) {
    const firstPage = await call('GET', pendingPath, actor);
    const nextPage = await call('GET', pendingPath + '&page=2', actor);
    assert.equal(firstPage.total, 2);
    assert.deepEqual([firstPage.items[0].displayStatus, nextPage.items[0].displayStatus].sort(), ['PENDING', 'SITE_PENDING']);
  }
  await call('GET', pendingPath, right, undefined, 404);
  console.log('PASS combined issue queue, site scope and pagination');
  await call('POST', R + '/' + second.id + '/triage', left, { ...review, decision: 'ESCALATED' }, 400);
  const send = actor =>
    call(
      "POST",
      R + "/" + second.id + "/forward",
      actor,
      { ...content, type: "REPAIR" },
      201,
    );
  const [x, y] = await Promise.all([send(left), send(admin)]);
  assert.ok(x.serviceRequestId);
  assert.equal(x.serviceRequestId, y.serviceRequestId);
  assert.equal(x.status, 'FORWARDED');
  assert.equal(y.status, 'FORWARDED');
  assert.equal(
    await dbs["service-request"].serviceRequest.count({ where: { tenantId } }),
    1,
  );
  await call('GET', '/api/service-requests/' + x.serviceRequestId, left);
  await call('GET', '/api/service-requests/' + x.serviceRequestId, right, undefined, 404);
  assert.equal((await call('GET','/api/service-requests',right)).total, 0);
  const existing = await call("GET", site, admin);
  const expectedManager = { expectedUserId: a.id, revision: existing.manager.revision };
  await call('DELETE', site, admin, expectedManager, 404);
  await call('PUT', site, admin, expectedManager, 400);
  assert.equal((await call('GET', site, admin)).manager.userId, a.id);
  const next = await call('POST', M, admin, { ...provision(siteA), ...expectedManager }, 201);
  assert.equal(next.assignment, 'SYNCING');
  for (const userId of [a.id, next.id]) {
    assert.ok(await dbs.identity.userRole.findFirst({ where: { userId, role: { code: 'CUSTOMER_SITE_MANAGER' } } }));
  }
  console.log('PASS manager replacement preserves both roles and standalone removal is unavailable');
  await call("GET", E, left, undefined, 403);
  await call("GET", sites + siteA.id, left, undefined, 403);
  assert.equal(
    (await call("POST", M, admin, first, 201)).assignment,
    "PENDING",
  );
  await move(left, target.id, 403);
  await drain(() => dbs.identity.userCustomerLink.findFirst({where:{userId: next.id, status: 'ACTIVE'}}));
  const successor = await sign(next);
  assert.equal((await call('GET', R + '/' + second.id, successor)).id, second.id);
  await call('GET', R + '/' + report.id, successor, undefined, 404);
  assert.equal((await call('GET', R + '/summary', successor)).pending, 1);
  assert.equal((await call('GET', R + '/' + handoff.id, successor)).id, handoff.id);
  await photoCheck?.(successor, 200);
  await call('POST', R + '/' + handoff.id + '/close', admin, {reviewNote:'Done'}, 201);
  await photoCheck?.(successor, 404);
  assert.equal((await call('GET', R + '/summary', successor)).pending, 0);
  await photoCheck?.(left, 403);
  assert.equal((await call('GET', R, successor)).total, 1);
  const changeStatus = status => dbs['service-request'].serviceRequest.update({where: {id: x.serviceRequestId}, data: {status, resolvedAt: new Date(), resolutionSummary: 'Đã sửa', resolutionResult: 'RESOLVED'}});
  await changeStatus('RESOLVED');
  await call('GET', R + '/' + second.id, successor);
  assert.equal((await call('GET', R + '/summary', successor)).processing, 1);
  assert.equal((await call('GET', R + '/site-equipment/' + eqA.id, successor))[0].resolutionSummary, 'Đã sửa');
  await changeStatus('CLOSED');
  await call('GET', R + '/' + second.id, successor, undefined, 404);
  assert.equal((await call('GET', R, successor)).total, 0);
  console.log('PASS issue handoff through resolution and closure');
  const W = '/api/workorders', I = '/api/inventory', manager = users.managerA.token;
  const dispatchUser = await fixtureUser('DISPATCHER', tenantId, 'dispatch@site.test');
  await call('POST', '/api/organization/branches/' + branchA.id + '/users', tenantAdmin,
    { userId: dispatchUser.id, isPrimary: true }, 201);
  const dispatcher = await login(dispatchUser.email);
  const tech = await call('POST', W + '/technicians', manager,
    { userId: users.techA.id, branchId: branchA.id, employeeCode: 'TA' }, 201);
  const issue = await call('POST', R, successor, { ...content, equipmentId: eqA.id }, 201);
  for (const type of ['WARRANTY', 'INSPECTION', 'MAINTENANCE']) {
    await call('POST', R + '/' + issue.id + '/forward', admin, { ...content, type }, 400);
  }
  const forwardRepair = () => call('POST', R + '/' + issue.id + '/forward', admin,
    { ...content, type: 'REPAIR', description: 'Người liên hệ: An\nGiờ tiếp cận: 09:00' }, 201);
  const [forwarded, repeated] = await Promise.all([forwardRepair(), forwardRepair()]);
  assert.ok(forwarded.serviceRequestId);
  assert.equal(repeated.serviceRequestId, forwarded.serviceRequestId);
  // This fixture exercises independent inspection and inventory permissions on a legacy case.
  await dbs['service-request'].serviceRequest.update({
    where: { id: forwarded.serviceRequestId }, data: { type: 'INSPECTION', onsite: false },
  });
  await call('POST', '/api/service-requests/' + forwarded.serviceRequestId + '/review', manager, {});
  const order = await call('POST', W + '/work-orders', manager, {
    serviceRequestId: forwarded.serviceRequestId, type: 'INSPECTION',
    scheduledStart: new Date(Date.now() + 3600000).toISOString(),
    scheduledEnd: new Date(Date.now() + 7200000).toISOString(),
  }, 201);
  const wo = W + '/work-orders/' + order.id;
  await call('GET', wo, users.managerB.token, undefined, 404);
  await call('GET', wo, users.techA.token, undefined, 404);
  const dispatched = await call('GET', wo, dispatcher);
  assert.equal(dispatched.currentRoom, moved.locationDisplay.name);
  assert.equal(dispatched.issueCode, issue.reportCode);
  assert.match(dispatched.accessInfo, /09:00/);
  const newRoom = await room(siteA, 'Phòng mới', floor.id);
  await move(successor, newRoom.id);
  await call('POST', wo + '/assign', dispatcher, { technicianId: tech.id });
  await call('POST', wo + '/accept', users.techA.token, {});
  const fieldOrder = await call('GET', wo, users.techA.token);
  assert.equal(fieldOrder.originalRoom, moved.locationDisplay.name);
  assert.equal(fieldOrder.currentRoom, 'Tầng 1 › Phòng mới');
  assert.ok(fieldOrder.lastMovedAt);
  assert.equal((await call('GET', W + '/work-orders/site-equipment/' + eqA.id, successor)).length, 1);
  console.log('PASS dispatcher, assigned technician and customer schedule');
  const warehouse = async (branch, code) => call('POST', I + '/warehouses', tenantAdmin, {branchId: branch.id, code, name: code}, 201);
  const wa = await warehouse(branchA, 'WA'), wb = await warehouse(branchB, 'WB');
  for (const [u, wh] of [[users.inventoryA, wa], [users.inventoryB, wb]])
    await call('PUT', I + '/warehouse-assignments/' + u.id, tenantAdmin, { warehouseId: wh.id, reason: 'Test' });
  const inv = users.inventoryA.token;
  const part = await call('POST', I + '/parts', inv, { sku: 'P1', name: 'Filter', unit: 'cái' }, 201);
  const key = () => ({ 'Idempotency-Key': randomUUID() });
  await call('POST', I + '/stock-transactions/receive', inv,
    { warehouseId: wa.id, partId: part.id, quantity: '10', receivedOn: new Date().toISOString().slice(0, 10), note: 'Test' }, 201, key());
  const ticket = await call('POST', I + '/work-orders/' + order.id + '/part-requests', users.techA.token,
    { warehouseId: wa.id, lines: [{partId: part.id, quantity: '2'}], reason: 'Test' }, 201, key());
  const ticketPath = I + '/part-requests/' + ticket.id;
  await call('GET', ticketPath, users.inventoryB.token, undefined, 404);
  const record = await call('GET', ticketPath, inv);
  assert.equal(record.workOrderId, order.id);
  assert.equal((await call('GET', wo, inv)).assetCode, eqA.assetCode);
  await call('POST', ticketPath + '/fulfillments', inv, {
    expectedVersion: record.version, lineId: record.lines[0].id, warehouseId: wa.id, quantity: '2',
    custodianUserId: users.techA.id, handoverReference: 'Test',
  }, 201, key());
  const line = (await call('GET', ticketPath, inv)).lines[0];
  assert.equal(Number(line.quantityIssued), 2);
  assert.equal(Number(line.quantityHeld), 0);
  assert.equal(Number(line.quantityReturned), 0);
  assert.equal(line.recipients[0].reference, 'Test');
  console.log('PASS assigned warehouse and parts reconciliation');
  const direct = await call('POST', '/api/service-requests', right,
    { ...content, type: 'REPAIR', equipmentId: eqB.id }, 201);
  assert.equal(direct.branchId, branchB.id);
  const directPath = '/api/service-requests/' + direct.id;
  await call('POST', directPath + '/comments', right, { content: 'Bổ sung thông tin' }, 201);
  await call('POST', directPath + '/comments', successor, { content: 'Khác cơ sở' }, 404);
  assert.equal((await call('GET', '/api/service-requests?siteId=' + siteB.id, admin)).total, 1);
  assert.deepEqual((await call('GET', W + '/onsite-requests/' + direct.id, right)).items, []);
  await call('GET', directPath + '/result/attachments', successor, undefined, 404);
  console.log('PASS direct request, site routing, comments, scoped results and admin site filter');
  const otherSite = "/api/organization/sites/" + siteB.id + "/manager";
  const prior = (await call("GET", otherSite, admin)).manager;
  await call("PUT", otherSite, admin, {
    userId: a.id,
    expectedUserId: b.id,
    revision: prior.revision,
  });
  await call("GET", E, right, undefined, 403);
  await call("GET", E, left, undefined, 403);
  assert.equal((await call("GET", otherSite, admin)).manager.userId, a.id);
  console.log("PASS replay and replacement");
  const original = (await call('GET', site, admin)).manager;
  const change = { ...provision(siteA), expectedUserId: original.userId, revision: original.revision };
  await call('POST', M, admin, { ...change, revision: original.revision + 1 }, 409);
  await call('POST', M, admin, { ...change, email: first.email }, 409);
  assert.equal((await call('GET', site, admin)).manager.userId, original.userId);
  const replacement = await call('POST', M, admin, change, 201);
  assert.equal(replacement.assignment, 'SYNCING');
  assert.equal((await call('POST', M, admin, change, 201)).id, replacement.id);
  assert.equal((await call('GET', site, admin)).manager.userId, replacement.id);
  await call('GET', E, successor, undefined, 403);
  const directory = await call('GET', '/api/organization/site-members/directory', admin);
  assert.ok(!directory.items.some(u => u.id === original.userId));
  assert.ok(directory.items.some(u => u.id === replacement.id));
  console.log('PASS manager invitation, conflicts, replay and directory after replacement');
  const legacy = await fixtureUser(
    "CUSTOMER_USER",
    tenantId,
    "legacy@site.test",
    customer.id,
  );
  const normal = await login(legacy.email);
  await call(
    "POST",
    "/api/service-requests",
    normal,
    { ...content, type: "REPAIR", equipmentId: eqB.id },
    403,
  );
  console.log("PASS forwarding, immediate revocation, CUSTOMER_USER cannot create SR");
  } finally { await cleanup?.(); }
};
