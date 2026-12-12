import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  Public,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { PaginationQueryDto } from '@pbl6/service-kit';
import {
  ApproveRequestDto,
  PublicRequestDto,
  RejectRequestDto,
  RequestQueryDto,
  ReviewRequestDto,
} from './onboarding.dto';
import { OnboardingService } from './onboarding.service';
@Controller('public')
export class PublicOnboardingController {
  constructor(private readonly service: OnboardingService) {}
  @Get('plans')
  @Public()
  plans(@Query() q: PaginationQueryDto) {
    return this.service.publicPlans(q);
  }
  @Post('subscription-requests')
  @Public()
  submit(
    @Body() body: PublicRequestDto,
    @Headers('idempotency-key') key: string,
  ) {
    return this.service.submit(body, key);
  }
}
@Controller('platform/subscription-requests')
@AllowUserTypes('PLATFORM_STAFF')
export class OnboardingController {
  constructor(private readonly service: OnboardingService) {}
  @Get()
  @RequirePermissions('tenant:read')
  list(@Query() q: RequestQueryDto) {
    return this.service.list(q);
  }
  @Get('attention')
  @RequirePermissions('tenant:read')
  attention(@Query() q: PaginationQueryDto) {
    return this.service.attention(q);
  }
  @Get(':id')
  @RequirePermissions('tenant:read')
  detail(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.detail(id);
  }
  @Patch(':id')
  @RequirePermissions('tenant:manage')
  review(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ReviewRequestDto,
    @CurrentUser() a: Principal,
  ) {
    return this.service.review(id, b, a);
  }
  @Post(':id/reject')
  @RequirePermissions('tenant:manage')
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: RejectRequestDto,
    @CurrentUser() a: Principal,
  ) {
    return this.service.reject(id, b, a);
  }
  @Post(':id/approve')
  @RequirePermissions('tenant:manage')
  approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: ApproveRequestDto,
    @CurrentUser() a: Principal,
  ) {
    return this.service.approve(id, b, a);
  }
  @Post(':id/invitation')
  @RequirePermissions('tenant:manage')
  invite(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() a: Principal) {
    return this.service.invite(id, a);
  }
}
