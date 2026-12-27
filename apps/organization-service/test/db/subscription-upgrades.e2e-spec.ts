import request from 'supertest';
import { vietnamDay } from '../../src/tenants/subscription-terms';

import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { api, bearer, createTestApp } from './support/test-app';

describe('subscription upgrade HTTP + real database (new workflow only)',()=>{
  let app:INestApplication<App>, db:PrismaService;
  let tenantId:string, otherId:string, sourcePeriodId:string, targetPlanId:string, targetVersion:number;
  const createdPlans:string[]=[];
  const actorId=randomUUID(), adminId=randomUUID();
  const own=()=>api(app,bearer('TENANT_ADMIN',tenantId,undefined,actorId));
  const admin=()=>api(app,bearer('PLATFORM_ADMIN',undefined,undefined,adminId));
  beforeEach(async()=>{
    createdPlans.length = 0;
    ({app,prisma:db}=await createTestApp());
    tenantId=(await db.tenant.create({data:{code:'UPGRADE-'+randomUUID(),name:'Upgrade test only'}})).id;
    otherId=(await db.tenant.create({data:{code:'UPGRADE-'+randomUUID(),name:'Other test only'}})).id;
    await db.branch.create({data:{tenantId,code:'ONE',name:'One',address:'Test'}});
    for(const code of ['BASIC','STANDARD']) {
      if(!await db.subscriptionPlan.findUnique({where:{code}})) {
        const plan=await db.subscriptionPlan.create({data:{code,name:code,monthlyPrice:100,equipmentLimit:10000,userLimit:10000,branchLimit:10000}});
        createdPlans.push(plan.id);
      }
    }
    const basic=await db.subscriptionPlan.findUniqueOrThrow({where:{code:'BASIC'}});
    const target=await db.subscriptionPlan.findUniqueOrThrow({where:{code:'STANDARD'}});
    targetPlanId=target.id;targetVersion=target.version;
    const start=new Date();start.setUTCDate(start.getUTCDate()-1);
    const end=new Date();end.setUTCFullYear(end.getUTCFullYear()+1);
    const contract=await db.tenantContract.create({data:{tenantId,number:'TEST-'+randomUUID(),platformRepresentative:'Test',
      vendorRepresentative:'Test',signedOn:start,startsOn:start,endsOn:end,plan:'BASIC',scope:'Test',recordedBy:adminId}});
    sourcePeriodId=(await db.subscriptionPeriod.create({data:{tenantId,sourceRevisionId:contract.id,contractNumber:contract.number,
      planId:basic.id,planCode:'BASIC',planName:'Basic',listPrice:100,monthlyPrice:100,months:12,discountBps:0,total:1200n,mrr:100n,
      equipmentLimit:1,userLimit:1,branchLimit:1,startsOn:start,endsExclusive:end}})).id;
  });
  afterEach(async()=>{
    try {
      if(db && tenantId) {
        await db.platformAudit.deleteMany({where:{tenantId}});
        await db.subscriptionUpgradeRequest.deleteMany({where:{tenantId}});
        await db.subscriptionPeriod.deleteMany({where:{tenantId}});
        await db.tenantContractAttachment.deleteMany({where:{contract:{tenantId}}});
        await db.tenantContract.deleteMany({where:{tenantId}});
        await db.branch.deleteMany({where:{tenantId}});
        await db.tenant.deleteMany({where:{id:{in:[tenantId,otherId].filter(Boolean)}}});
        await db.subscriptionPlan.deleteMany({where:{id:{in:createdPlans}}});
      }
    } finally { await app?.close(); }
  });
  it.each(['IMMEDIATE', 'NEXT_TERM'] as const)('validates concurrency, isolation, approval and signed upgrade (%s)', async (effectiveMode) => {
    await api(app,bearer('SERVICE_MANAGER',tenantId)).get('/subscription').expect(403);
    const overview=await own().get('/subscription').expect(200);
    expect(overview.body.eligible).toBe(true);
    expect(overview.body.reached).toContain('branches');
    expect(overview.body.usage.equipment).toBeNull(); // Unavailable upstream is never counted as zero.
    const body={sourcePeriodId,targetPlanId,targetPlanVersion:targetVersion,reason:'Need to expand our branches',
      contactName:'Test Admin',contactEmail:'upgrade@example.test'};
    await own().post('/subscription/upgrade-requests',{...body,idempotencyKey:randomUUID(),contactEmail:'not-an-email'}).expect(400);
    const keys=[randomUUID(),randomUUID()];
    const responses=await Promise.all(keys.map(idempotencyKey=>own().post('/subscription/upgrade-requests',{...body,idempotencyKey})));
    expect(responses.map(r=>r.status).sort()).toEqual([201,409]);
    const index=responses.findIndex(r=>r.status===201), row=responses[index].body;
    expect((await own().post('/subscription/upgrade-requests',{...body,idempotencyKey:keys[index]}).expect(201)).body.id).toBe(row.id);
    expect(await db.subscriptionUpgradeRequest.count({where:{tenantId}})).toBe(1);
    expect((await own().get('/subscription').expect(200)).body.eligible).toBe(false);
    await api(app,bearer('TENANT_ADMIN',otherId)).post('/subscription/upgrade-requests/'+row.id+'/cancel',{version:1}).expect(404);
    const foreign=await api(app,bearer('TENANT_ADMIN',otherId)).get('/subscription/upgrade-requests?tenantId='+tenantId).expect(200);
    expect(foreign.body.total).toBe(0);
    const queue=await admin().get('/platform/upgrade-requests?status=OPEN&tenantId='+tenantId).expect(200);
    expect(queue.body.total).toBe(1);
    const skipped = await admin().post('/platform/upgrade-requests/' + row.id + '/review', {
      version: 1, status: 'COMPLETED', response: 'Attempt to skip approval',
    }).expect(409);
    expect(skipped.body.code).toBe('UPGRADE_STATUS_CHANGED');
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:1,status:'PROCESSING',response:'We will contact you about the upgrade'}).expect(201);
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:1,status:'REJECTED',response:'Attempt using a stale revision'}).expect(409);
    await own().post('/subscription/upgrade-requests/'+row.id+'/cancel',{version:2}).expect(409);
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:2,status:'REJECTED',response:'Terms not agreed; please submit again later'}).expect(201);
    expect((await own().get('/subscription/upgrade-requests').expect(200)).body.items[0].response).toContain('Terms not agreed');
    expect(await db.platformAudit.count({where:{tenantId,targetType:'UPGRADE_REQUEST'}})).toBe(3);
    // A new proposal can be sent after the previous one has been closed.
    const second=await own().post('/subscription/upgrade-requests',{...body,idempotencyKey:randomUUID()}).expect(201);
    const path = '/platform/upgrade-requests/' + second.body.id;
    const today = vietnamDay();
    const source = await db.subscriptionPeriod.findUniqueOrThrow({ where: { id: sourcePeriodId } });
    const immediate = effectiveMode === 'IMMEDIATE';
    const effectiveOn = immediate ? today : source.endsExclusive.toISOString().slice(0, 10);
    const approved = await admin().post(path + '/review', {
      version: 1, status: 'APPROVED', effectiveMode, effectiveOn,
      agreedMonthlyPrice: 200, agreedDiscountBps: 0, response: 'Approved under agreed terms',
    }).expect(201);
    const version = approved.body.version;
    const premature = await admin().post(path + '/review', {
      version, status: 'COMPLETED', response: 'No signed addendum has been applied',
    }).expect(422);
    expect(premature.body.code).toBe('UPGRADE_NOT_EFFECTIVE');
    const terms = { version, addendumNumber: 'PL-01', addendumSignedOn: today };
    const missing = await admin().post(path + '/apply', terms).expect(422);
    expect(missing.body.code).toBe('INVALID_ADDENDUM_FILE');
    const apply = () => request(app.getHttpServer()).post(path + '/apply')
      .set('Authorization', bearer('PLATFORM_ADMIN', undefined, undefined, adminId))
      .field(terms).attach('file', Buffer.from('%PDF-1.4\n%%EOF'), 'signed.pdf');
    const applied = await apply().expect(201);
    expect(applied.body.status).toBe(immediate ? 'COMPLETED' : 'APPROVED');
    if (!immediate) {
      expect(applied.body.completedPeriodId).toBeNull();
      const early = await admin().post(path + '/review', {
        version: applied.body.version, status: 'COMPLETED', response: 'The scheduled term is still in the future',
      }).expect(422);
      expect(early.body.code).toBe('UPGRADE_NOT_EFFECTIVE');
    }
    const upgraded = await db.subscriptionPeriod.findUniqueOrThrow({
      where: { id: immediate ? applied.body.completedPeriodId : applied.body.scheduledPeriodId },
    });
    expect(upgraded.startsOn.toISOString().slice(0, 10)).toBe(effectiveOn);
    expect(upgraded.id).not.toBe(sourcePeriodId);
    expect(upgraded).toMatchObject({ tenantId, planCode: 'STANDARD', monthlyPrice: 200 });
    await apply().expect(409);
  },30000);
});
