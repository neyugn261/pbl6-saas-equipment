import {GovernanceService} from './governance.service';
import { Module } from '@nestjs/common';
import { BranchesController, StaffInvitationsController } from './branches.controller';
import { BranchesRepository } from './branches.repository';
import { BranchesService } from './branches.service';

@Module({
  controllers: [BranchesController, StaffInvitationsController],
  providers: [GovernanceService, BranchesService, BranchesRepository],
  exports: [BranchesRepository],
})
export class BranchesModule {}
