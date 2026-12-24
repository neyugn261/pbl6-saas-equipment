
import { UpgradeService } from './upgrade.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { PlatformUsageService } from './platform-usage.service';
import type { Principal } from '@pbl6/auth';
import type { CreateUpgradeDto } from './dto/upgrade.dto';

const actor = { userType:'TENANT_STAFF',roles:['TENANT_ADMIN'],tenantId:'own',userId:'requester',accessToken:'token',sessionId:'session',permissions:new Set(),customerId:null,expiresAt:new Date() } as Principal;
const platform = { userType:'PLATFORM_STAFF',roles:['PLATFORM_ADMIN'],tenantId:null,userId:'admin',accessToken:'token',sessionId:'session',permissions:new Set(),customerId:null,expiresAt:new Date() } as Principal;
const current = {id:'period',planCode:'BASIC',planName:'Basic',equipmentLimit:500,userLimit:10,branchLimit:1,total:100n,mrr:10n};
const target = {id:'target',code:'STANDARD',name:'Standard',active:true,equipmentLimit:3000,userLimit:50,branchLimit:5,version:1};
const input: CreateUpgradeDto = {idempotencyKey:'key',sourcePeriodId:'period',targetPlanId:'target',targetPlanVersion:1,reason:'Need more branches',contactName:'Demo Admin',contactEmail:'demo@example.test'};
const snapshot = {current:{...current,total:100,mrr:10},target,usage:{equipment:2,users:2,branches:1},reached:['branches']};
describe('upgrade request workflow', () => {
  function setup() {
    const db = {
      tenant:{findFirst:jest.fn().mockResolvedValue({id:'own',status:'ACTIVE'})},
      subscriptionPlan:{findMany:jest.fn().mockResolvedValue([target]),findUnique:jest.fn().mockResolvedValue(target)},
      subscriptionPeriod:{findFirst:jest.fn().mockResolvedValue(current)},
      subscriptionUpgradeRequest:{
        findUnique:jest.fn().mockResolvedValue(null),findFirst:jest.fn().mockResolvedValue(null),
        findMany:jest.fn().mockResolvedValue([]),count:jest.fn().mockResolvedValue(0),
        findUniqueOrThrow:jest.fn(),create:jest.fn().mockImplementation(({data})=>Promise.resolve({id:'request',version:1,status:'PENDING',...data})),
        update:jest.fn().mockImplementation(({data})=>Promise.resolve({id:'request',tenantId:'own',...data})),
      },
      platformAudit:{create:jest.fn().mockResolvedValue({})},$queryRawUnsafe:jest.fn(),
      $transaction:jest.fn(),
    };
    db.$transaction.mockImplementation(value=>typeof value==='function'?value(db):Promise.all(value));
    const usage={read:jest.fn().mockResolvedValue({asOf:new Date().toISOString(),items:[{
      tenant:{id:'own',status:'ACTIVE'},current,branches:1,users:{total:2},equipment:2,
    }]})};
    return {db,usage,service:new UpgradeService(db as unknown as PrismaService,usage as unknown as PlatformUsageService)};
  }
  it('only allows tenant admins to submit or see the overview', async () => {
    const {service,usage}=setup();
    await expect(service.overview({...actor,roles:['SERVICE_MANAGER']})).rejects.toMatchObject({status:403});
    await expect(service.create(platform,input)).rejects.toMatchObject({status:403});
    expect(usage.read).not.toHaveBeenCalled();
  });
  it('uses the signed effective plan, and forwards only the current tenant scope', async () => {
    const {service,usage}=setup();
    const result=await service.overview(actor);
    expect(result.eligible).toBe(true);expect(result.reached).toEqual(['branches']);
    expect(usage.read).toHaveBeenCalledWith({tenantId:'own',page:1,pageSize:1},'token',true);
    usage.read.mockResolvedValue({items:[{tenant:{status:'ACTIVE'},current:null,branches:1,equipment:null,users:null}]});
    expect((await service.overview(actor)).eligible).toBe(false);
  });
  it('persists proposal and audit together without changing a subscription', async () => {
    const {service,db}=setup();
    const row=await service.create(actor,input);
    expect(row.status).toBe('PENDING');
    expect(db.subscriptionUpgradeRequest.create.mock.calls[0][0].data).toMatchObject({tenantId:'own',targetPlanId:'target',sourcePeriodId:'period'});
    expect(db.platformAudit.create).toHaveBeenCalledTimes(1);
    expect(db.$queryRawUnsafe.mock.calls[0]).toEqual(['SELECT id FROM tenants WHERE id = $1::uuid FOR UPDATE','own']);
  });
  it('replays the same submission and refuses an idempotency key owned by another tenant', async () => {
    const {service,db,usage}=setup();
    const existing={...input,id:'request',tenantId:'own',requestedBy:'requester',snapshot};
    db.subscriptionUpgradeRequest.findUnique.mockResolvedValue(existing);
    expect(await service.create(actor,input)).toBe(existing);
    expect(usage.read).not.toHaveBeenCalled();
    await expect(service.create({...actor,tenantId:'other'},input)).rejects.toMatchObject({response:{code:'IDEMPOTENCY_CONFLICT'}});
  });
  it('blocks a concurrent pending request under the tenant lock', async () => {
    const {service,db}=setup();
    db.subscriptionUpgradeRequest.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({id:'open'});
    await expect(service.create(actor,input)).rejects.toMatchObject({response:{code:'UPGRADE_ALREADY_OPEN'}});
    expect(db.subscriptionUpgradeRequest.create).not.toHaveBeenCalled();
  });
  it('rechecks the source period and catalogue version before committing', async () => {
    const {service,db}=setup();
    db.subscriptionPeriod.findFirst.mockResolvedValue({...current,id:'changed'});
    await expect(service.create(actor,input)).rejects.toMatchObject({response:{code:'SUBSCRIPTION_CHANGED'}});
    db.subscriptionPeriod.findFirst.mockResolvedValue(current);
    db.subscriptionPlan.findUnique.mockResolvedValue({...target,version:2});
    await expect(service.create(actor,input)).rejects.toMatchObject({response:{code:'UPGRADE_PLAN_CHANGED'}});
  });
  function existing(status='PENDING') {
    return {id:'request',tenantId:'own',sourcePeriodId:'period',status,version:1,snapshot};
  }
  it('does not complete a proposal before the upgraded contract is effective', async () => {
    const {service,db}=setup();
    db.subscriptionUpgradeRequest.findFirst.mockResolvedValue({ ...existing('APPROVED'), appliedAt: new Date(), addendumNumber: 'TEST-01' });
    db.subscriptionUpgradeRequest.findUniqueOrThrow.mockResolvedValue({ ...existing('APPROVED'), appliedAt: new Date(), addendumNumber: 'TEST-01' });
    await expect(service.review(platform,'request',{version:1,status:'COMPLETED',response:'Upgrade signed'})).rejects.toMatchObject({response:{code:'UPGRADE_NOT_EFFECTIVE'}});
    expect(db.subscriptionUpgradeRequest.update).not.toHaveBeenCalled();
    db.subscriptionPeriod.findFirst.mockResolvedValue({...current,id:'new-period',planCode:'STANDARD'});
    const row=await service.review(platform,'request',{version:1,status:'COMPLETED',response:'Upgrade effective'});
    expect(row).toMatchObject({status:'COMPLETED',completedPeriodId:'new-period'});
  });
  it('requires a fresh version and never reopens final requests', async () => {
    const {service,db}=setup();
    db.subscriptionUpgradeRequest.findFirst.mockResolvedValue(existing());
    db.subscriptionUpgradeRequest.findUniqueOrThrow.mockResolvedValue(existing());
    await expect(service.review(platform,'request',{version:2,status:'REJECTED',response:'Not agreed yet'})).rejects.toMatchObject({response:{code:'UPGRADE_VERSION_CHANGED'}});
    db.subscriptionUpgradeRequest.findUniqueOrThrow.mockResolvedValue(existing('REJECTED'));
    await expect(service.review(platform,'request',{version:1,status:'PROCESSING',response:'Attempt reopen'})).rejects.toMatchObject({response:{code:'UPGRADE_STATUS_CHANGED'}});
  });
  it('scopes cancellation and history to the logged-in tenant, ignoring query tenantId', async () => {
    const {service,db}=setup();
    await service.history(actor,{tenantId:'other',page:1,pageSize:20});
    expect(db.subscriptionUpgradeRequest.findMany.mock.calls[0][0].where.tenantId).toBe('own');
    await expect(service.cancel(actor,'foreign',{version:1})).rejects.toMatchObject({status:404});
    expect(db.subscriptionUpgradeRequest.findFirst).toHaveBeenCalledWith({where:{id:'foreign',tenantId:'own'}});
  });
  it('does not allow tenant cancellation after staff have started processing', async () => {
    const {service,db}=setup();
    db.subscriptionUpgradeRequest.findFirst.mockResolvedValue(existing('PROCESSING'));
    db.subscriptionUpgradeRequest.findUniqueOrThrow.mockResolvedValue(existing('PROCESSING'));
    await expect(service.cancel(actor,'request',{version:1})).rejects.toMatchObject({response:{code:'UPGRADE_STATUS_CHANGED'}});
  });
});
