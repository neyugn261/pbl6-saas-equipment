import { Module } from '@nestjs/common';
import { StaffCompanyController, TenantsController } from './tenants.controller';
import { TenantsRepository } from './tenants.repository';
import { TenantsService } from './tenants.service';
import { TenantContractsController } from './tenant-contracts.controller';
import { TenantContractsService } from './tenant-contracts.service';
import { SubscriptionsController } from './subscriptions.controller';
import { SubscriptionsService } from './subscriptions.service';
import { PlatformUsageService } from './platform-usage.service';
import { OnboardingController, PublicOnboardingController } from '../onboarding/onboarding.controller';
import { OnboardingService } from '../onboarding/onboarding.service';

@Module({
  controllers: [StaffCompanyController, TenantsController, TenantContractsController, SubscriptionsController, OnboardingController, PublicOnboardingController],
  providers: [TenantsService, TenantsRepository, TenantContractsService, SubscriptionsService, PlatformUsageService, OnboardingService],
})
export class TenantsModule {}
