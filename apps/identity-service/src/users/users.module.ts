import { Module } from '@nestjs/common';
import { UsersController } from './users.controller';
import { PlatformUsersController } from './platform-users.controller';
import { PlatformAdminsController, PlatformProvisioningController } from './platform-admins.controller';
import { RolesController } from './roles.controller';
import { UsersService } from './users.service';
import { UsersRepository } from './users.repository';
import { AuthModule } from '../auth/auth.module';
import { ActivationDeliveryWorker } from './activation-delivery.worker';

@Module({
  imports: [AuthModule],
  controllers: [UsersController, PlatformAdminsController, PlatformProvisioningController, PlatformUsersController, RolesController],
  providers: [UsersService, UsersRepository, ActivationDeliveryWorker],
  exports: [UsersRepository, UsersService],
})
export class UsersModule {}
