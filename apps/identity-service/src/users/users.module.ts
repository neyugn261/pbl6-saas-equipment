import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { PlatformUsageController, TenantUsageController } from './platform-usage.controller';
import { PlatformAuditController } from './platform-audit.controller';
import { PlatformAdminsController, PlatformProvisioningController } from './platform-admins.controller';
import { RolesController } from './roles.controller';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';
import { AuthModule } from '../auth/auth.module';
import { ActivationDeliveryWorker } from './activation-delivery.worker';

@Module({
  imports: [AuthModule],
  controllers: [TenantUsageController, UsersController, PlatformAdminsController, PlatformProvisioningController, PlatformUsageController, PlatformAuditController, RolesController],
  providers: [UsersService, UsersRepository, ActivationDeliveryWorker],
  exports: [UsersRepository, UsersService],
})
export class UsersModule {}
