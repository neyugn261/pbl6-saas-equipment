
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ContractFile } from './tenant-contracts.service';
import { CONTRACT_FILE_LIMIT } from './tenant-contracts.service';
import { UpgradeService } from './upgrade.service';
import { ApplyUpgradeDto, CancelUpgradeDto, CreateUpgradeDto, ReviewUpgradeDto, UpgradeQueryDto } from './dto/upgrade.dto';
@Controller('subscription')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('user:manage')
export class TenantSubscriptionController {
  constructor(private readonly service: UpgradeService) {}
  @Get()
  overview(@CurrentUser() actor: Principal) { return this.service.overview(actor); }
  @Get('upgrade-requests')
  history(@CurrentUser() actor: Principal, @Query() query: UpgradeQueryDto) { return this.service.history(actor, query); }
  @Post('upgrade-requests')
  create(@CurrentUser() actor: Principal, @Body() body: CreateUpgradeDto) { return this.service.create(actor, body); }
  @Post('upgrade-requests/:id/cancel')
  cancel(@CurrentUser() actor: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: CancelUpgradeDto) {
    return this.service.cancel(actor, id, body);
  }
}
@Controller('platform/upgrade-requests')
@AllowUserTypes('PLATFORM_STAFF')
export class PlatformUpgradeController {
  constructor(private readonly service: UpgradeService) {}
  @Get() @RequirePermissions('tenant:read')
  list(@CurrentUser() actor: Principal, @Query() query: UpgradeQueryDto) { return this.service.list(actor, query); }
  @Post(':id/review') @RequirePermissions('tenant:manage')
  review(@CurrentUser() actor: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: ReviewUpgradeDto) {
    return this.service.review(actor, id, body);
  }
  @Post(':id/apply') @RequirePermissions('tenant:manage')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: CONTRACT_FILE_LIMIT, files: 1, fields: 8 } }))
  apply(@CurrentUser() actor: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() body: ApplyUpgradeDto,
    @UploadedFile() file?: ContractFile) {
    return this.service.apply(actor, id, body, file);
  }
}
