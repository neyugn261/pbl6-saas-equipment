
import { Test } from '@nestjs/testing';
import { AuthModule } from '@pbl6/auth';
import { configureApp } from '@pbl6/service-kit';
import { signTestAccessToken, TEST_JWT_SECRET, TEST_JWT_ISSUER, TEST_JWT_AUDIENCE } from '@pbl6/testing';
import request from 'supertest';
import { TenantUsageController } from './platform-usage.controller';
import { PrismaService } from '../prisma/prisma.service';
import type { INestApplication } from '@nestjs/common';
describe('tenant self subscription counts', () => {
  let app: INestApplication;
  const tenantId='00000000-0000-4000-8000-000000000001', foreign='00000000-0000-4000-8000-000000000002';
  const groupBy=jest.fn().mockResolvedValue([]);
  beforeAll(async () => {
    const module=await Test.createTestingModule({
      imports:[AuthModule.forRootAsync({useFactory:()=>({secret:TEST_JWT_SECRET,issuer:TEST_JWT_ISSUER,audience:TEST_JWT_AUDIENCE})})],
      controllers:[TenantUsageController],providers:[{provide:PrismaService,useValue:{equipment:{groupBy}}}],
    }).compile();
    app=module.createNestApplication({logger:false});
    configureApp(app,{logger:{log(){},error(){},warn(){}}});await app.init();
  });
  afterAll(()=>app.close());
  it('rejects anonymous, customers, service managers and platform tokens',async()=>{
    await request(app.getHttpServer()).get('/subscription/usage-counts').expect(401);
    for(const role of ['CUSTOMER_ADMIN','SERVICE_MANAGER','PLATFORM_ADMIN'] as const)
      await request(app.getHttpServer()).get('/subscription/usage-counts').set('Authorization','Bearer '+signTestAccessToken({role,tenantId:role==='PLATFORM_ADMIN'?undefined:tenantId})).expect(403);
    expect(groupBy).not.toHaveBeenCalled();
  });
  it('takes the tenant only from the verified token, ignoring forged query and headers',async()=>{
    const result=await request(app.getHttpServer()).get('/subscription/usage-counts?tenantIds='+foreign)
      .set('x-tenant-id',foreign).set('Authorization','Bearer '+signTestAccessToken({role:'TENANT_ADMIN',tenantId})).expect(200);
    expect(result.body.items).toHaveLength(1);expect(result.body.items[0].tenantId).toBe(tenantId);
    expect(groupBy.mock.calls[0][0].where.tenantId).toEqual({in:[tenantId]});
    expect(JSON.stringify(result.body)).not.toMatch(/email|fullName|serialNumber/);
  });
});
