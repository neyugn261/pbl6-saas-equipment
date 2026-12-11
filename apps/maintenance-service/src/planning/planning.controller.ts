import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  BranchScoped,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { PlanningQueueQueryDto, PlanningScheduleDto } from './planning.dto';
import { PlanningService } from './planning.service';
import { ImportedPackagePlanningDto } from './planning.dto';

@BranchScoped()
@Controller()
@AllowUserTypes('TENANT_STAFF')
export class PlanningController {
  constructor(private readonly planning: PlanningService) {}
  @Post('planning/imported-packages')
  @RequirePermissions('maintenance:manage')
  importedPackages(@CurrentUser() p: Principal, @Body() dto: ImportedPackagePlanningDto) {
    return this.planning.importedPackages(p, dto.equipmentIds, dto.branchId);
  }

  @Get('planning-queue')
  @RequirePermissions('maintenance:read')
  queue(@CurrentUser() p: Principal, @Query() q: PlanningQueueQueryDto) {
    return this.planning.queue(p, q);
  }

  @Get('equipment/:equipmentId/planning-context')
  @RequirePermissions('maintenance:read')
  equipmentContext(
    @CurrentUser() p: Principal,
    @Param('equipmentId', ParseUUIDPipe) equipmentId: string,
  ) {
    return this.planning.equipmentContext(p, equipmentId);
  }

  @Post('planning/preview')
  @RequirePermissions('maintenance:manage')
  preview(@CurrentUser() p: Principal, @Body() body: PlanningScheduleDto) {
    return this.planning.preview(p, body);
  }

  @Post('planning/commit')
  @RequirePermissions('maintenance:manage')
  commit(@CurrentUser() p: Principal, @Body() body: PlanningScheduleDto) {
    return this.planning.commit(p, body);
  }
}
