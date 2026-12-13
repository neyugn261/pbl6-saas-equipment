import { tenantContractSummary } from './tenant-contract-summary';
import { TenantsRepository } from './tenants.repository';
import { TenantsService } from './tenants.service';
import type { PrismaService } from '../prisma/prisma.service';
const day=new Date('2026-12-13');
const contract=(id:string,starts:string,ends:string,terminated=false)=>({id,number:`HD-${id}`,revision:2,startsOn:new Date(starts),endsOn:new Date(ends),terminated});
describe('Contract summaries in the tenant directory',()=>{
  it('uses inclusive legal expiry dates and preserves future/terminated states',()=>{
    const summary=tenantContractSummary([contract('active','2026-12-13','2026-12-13'),contract('expired','2026-01-01','2026-12-12'),contract('future','2026-12-14','2027-01-01'),contract('ended','2027-01-01','2027-12-31',true)],7,day);
    expect(summary.total).toBe(7);expect(summary.recent.map(row=>row.status)).toEqual(['ACTIVE','EXPIRED','UPCOMING','TERMINATED']);
    expect(summary.recent[0]).toMatchObject({id:'active',revision:2,startsOn:'2026-12-13',endsOn:'2026-12-13'});
    expect(tenantContractSummary([],0,day)).toEqual({total:0,recent:[]});
  });
  it('bounds the preview and counts only current revisions in one tenant list transaction',async()=>{
    const findMany=jest.fn().mockResolvedValue([]),count=jest.fn().mockResolvedValue(0);
    const db={tenant:{findMany,count},$transaction:async(ops:Promise<unknown>[])=>Promise.all(ops)};
    await new TenantsRepository(db as unknown as PrismaService).list({page:1,pageSize:20});
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({where:expect.objectContaining({deletedAt:null}),include:expect.objectContaining({contracts:expect.objectContaining({where:{current:true},take:2}),_count:{select:{contracts:{where:{current:true}}}}})}));
  });
  it('keeps the total independent from preview length and preserves commercial period fields',async()=>{
    const repository={list:jest.fn().mockResolvedValue([[{id:'tenant-a',code:'A',name:'A',status:'ACTIVE',plan:'BASIC',subscriptionPeriods:[{planName:'Standard',endsExclusive:new Date('2027-01-01')}],contracts:[contract('one','2026-01-01','2027-01-01')],_count:{contracts:4}}],1])};
    const result=await new TenantsService(repository as unknown as TenantsRepository).list({page:1,pageSize:20});
    expect(result.items[0]).toMatchObject({id:'tenant-a',effectivePlan:'Standard',subscriptionEndsExclusive:'2027-01-01',contractSummary:{total:4,recent:[{id:'one'}]}});
  });
});