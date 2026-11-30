import { Module } from '@nestjs/common';
import { TenantsController } from './tenants.controller';
import { TenantsRepository } from './tenants.repository';
import { TenantsService } from './tenants.service';
import { TenantContractsController } from './tenant-contracts.controller';
import { TenantContractsService } from './tenant-contracts.service';

@Module({
  controllers: [TenantsController, TenantContractsController],
  providers: [TenantsService, TenantsRepository, TenantContractsService],
})
export class TenantsModule {}
