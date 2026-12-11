import { Module } from '@nestjs/common';
import { TenantsController } from './tenants.controller';
import { TenantsRepository } from './tenants.repository';
import { TenantsService } from './tenants.service';
import { TenantContractsController } from './tenant-contracts.controller';
import { TenantContractsService } from './tenant-contracts.service';
import { CustomersModule } from '../customers/customers.module';
import { TenantCustomersController } from './tenant-customers.controller';

@Module({
  imports: [CustomersModule],
  controllers: [TenantsController, TenantContractsController, TenantCustomersController],
  providers: [TenantsService, TenantsRepository, TenantContractsService],
})
export class TenantsModule {}
