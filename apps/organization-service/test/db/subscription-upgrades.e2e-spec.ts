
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
  beforeAll(async()=>{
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
  afterAll(async()=>{
    if(db && tenantId) {
      await db.platformAudit.deleteMany({where:{tenantId}});
      await db.subscriptionUpgradeRequest.deleteMany({where:{tenantId}});
      await db.subscriptionPeriod.deleteMany({where:{tenantId}});
      await db.tenantContract.deleteMany({where:{tenantId}});
      await db.branch.deleteMany({where:{tenantId}});
      await db.tenant.deleteMany({where:{id:{in:[tenantId,otherId].filter(Boolean)}}});
      await db.subscriptionPlan.deleteMany({where:{id:{in:createdPlans}}});
    }
    await app?.close();
  });
  it('supports submission, concurrency, tenant isolation, processing and completion validation',async()=>{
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
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:1,status:'COMPLETED',response:'Signed but not yet effective'}).expect(422);
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:1,status:'PROCESSING',response:'We will contact you about the upgrade'}).expect(201);
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:1,status:'REJECTED',response:'Attempt using a stale revision'}).expect(409);
    await own().post('/subscription/upgrade-requests/'+row.id+'/cancel',{version:2}).expect(409);
    await admin().post('/platform/upgrade-requests/'+row.id+'/review',{version:2,status:'REJECTED',response:'Terms not agreed; please submit again later'}).expect(201);
    expect((await own().get('/subscription/upgrade-requests').expect(200)).body.items[0].response).toContain('Terms not agreed');
    expect(await db.platformAudit.count({where:{tenantId,targetType:'UPGRADE_REQUEST'}})).toBe(3);
    // A new proposal can be sent after the previous one has been closed.
    const second=await own().post('/subscription/upgrade-requests',{...body,idempotencyKey:randomUUID()}).expect(201);
    const contract=await db.tenantContract.create({data:{tenantId,number:'TEST-'+randomUUID(),platformRepresentative:'Test',
      vendorRepresentative:'Test',signedOn:new Date(),startsOn:new Date(),endsOn:new Date('2090-01-01'),plan:'STANDARD',scope:'Test',recordedBy:adminId}});
    const upgraded=await db.subscriptionPeriod.create({data:{tenantId,sourceRevisionId:contract.id,contractNumber:contract.number,
      planId:targetPlanId,planCode:'STANDARD',planName:'Standard',listPrice:100,monthlyPrice:100,months:12,discountBps:0,total:1200n,mrr:100n,
      equipmentLimit:10000,userLimit:10000,branchLimit:10000,startsOn:new Date('2080-01-01'),endsExclusive:new Date('2090-01-01')}});
    await admin().post('/platform/upgrade-requests/'+second.body.id+'/review',{version:1,status:'COMPLETED',response:'Future contract should not qualify yet'}).expect(422);
    await db.subscriptionPeriod.update({where:{id:sourcePeriodId},data:{cancelled:true}});
    await db.subscriptionPeriod.update({where:{id:upgraded.id},data:{startsOn:new Date('2020-01-01')}});
    const completed=await admin().post('/platform/upgrade-requests/'+second.body.id+'/review',{version:1,status:'COMPLETED',response:'Upgraded subscription is now effective'}).expect(201);
    expect(completed.body.completedPeriodId).toBe(upgraded.id);
  },30000);
});
