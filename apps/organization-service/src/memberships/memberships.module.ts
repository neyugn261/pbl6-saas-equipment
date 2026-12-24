import { SiteManagerController } from './site-manager.controller';
import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module';
import { SitesModule } from '../sites/sites.module';
import { MembershipsController } from './memberships.controller';
import { MembershipsRepository } from './memberships.repository';
import { MembershipsService } from './memberships.service';

@Module({
  imports: [CustomersModule, SitesModule],
  controllers: [MembershipsController,SiteManagerController],
  providers: [MembershipsService, MembershipsRepository],
})
export class MembershipsModule {}
