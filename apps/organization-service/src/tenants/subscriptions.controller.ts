import { Body, Controller, Get, Param, ParseArrayPipe, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { AuditQueryDto, PlanDto, PlatformListDto, PrimaryPeriodDto } from './dto/subscription.dto';
import { SubscriptionsService } from './subscriptions.service';
import { PlatformUsageService } from './platform-usage.service';
import { RenewContractDto } from './dto/contract.dto';

@Controller('platform')
@AllowUserTypes('PLATFORM_STAFF')
export class SubscriptionsController {
  constructor(private readonly service: SubscriptionsService, private readonly usage: PlatformUsageService) {}
  @Get('usage') @RequirePermissions('tenant:read')
  counts(@Query() query: PlatformListDto, @CurrentUser() actor: Principal) { return this.usage.read(query, actor.accessToken); }
  @Get('attention') @RequirePermissions('tenant:read')
  attention(@CurrentUser() actor: Principal) { return this.usage.read({ page: 1, pageSize: 1000 }, actor.accessToken); }
  @Get('plans') @RequirePermissions('tenant:read')
  plans(@Query() query: PlatformListDto) { return this.service.plans(query); }
  @Get('tenant-labels') @RequirePermissions('tenant:read')
  labels(@Query('ids', new ParseArrayPipe({ items: String, separator: ',' })) ids: string[]) { return this.service.tenantLabels(ids); }
  @Get('filter-options/:kind/:id') @RequirePermissions('tenant:read')
  option(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string) { return this.service.option(kind, id); }
  @Post('plans') @RequirePermissions('tenant:manage')
  create(@Body() input: PlanDto, @CurrentUser() actor: Principal) { return this.service.savePlan(input, actor.userId); }
  @Patch('plans/:id') @RequirePermissions('tenant:manage')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() input: PlanDto, @CurrentUser() actor: Principal) {
    return this.service.savePlan(input, actor.userId, id);
  }
  @Get('tenants/:id/subscription') @RequirePermissions('tenant:read')
  terms(@Param('id', ParseUUIDPipe) id: string) { return this.service.tenantTerms(id); }
  @Post('tenants/:id/periods/:periodId/primary') @RequirePermissions('tenant:manage')
  primary(@Param('id', ParseUUIDPipe) id: string, @Param('periodId', ParseUUIDPipe) periodId: string,
    @Body() body: PrimaryPeriodDto, @CurrentUser() actor: Principal) {
    return this.service.makePrimary(id, periodId, body.reason, actor.userId);
  }
  @Get('audit-logs') @RequirePermissions('tenant:read')
  audit(@Query() query: AuditQueryDto, @CurrentUser() actor: Principal) { return this.service.combinedAudit(query, actor.accessToken); }
  @Post('tenants/:id/contracts/:revisionId/confirm-terms') @RequirePermissions('tenant:manage')
  confirmLegacy(@Param('id', ParseUUIDPipe) id: string, @Param('revisionId', ParseUUIDPipe) revisionId: string,
    @Body() input: RenewContractDto, @CurrentUser() actor: Principal) {
    return this.service.confirmLegacy(id, revisionId, input, actor.userId);
  }
}
