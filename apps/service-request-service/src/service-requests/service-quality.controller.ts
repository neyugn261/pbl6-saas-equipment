import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { IsString, MaxLength, isUUID } from 'class-validator';
import {
  AllowUserTypes,
  BranchScoped,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  CostRevisionInput,
  FeedbackInput,
  ServiceBusinessQuery,
} from './service-quality.dto';
import { ServiceQualityService } from './service-quality.service';
class CustomerQuery {
  @IsString() @MaxLength(4000) ids!: string;
}

@BranchScoped()
@Controller('service-requests')
@AllowUserTypes('CUSTOMER', 'TENANT_STAFF')
export class ServiceQualityController {
  constructor(private readonly quality: ServiceQualityService) {}
  @Get(':id/feedback')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('service_request:read')
  feedback(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.quality.feedback(p, id);
  }
  @Post(':id/feedback')
  @RequirePermissions('service_request:read')
  submit(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: FeedbackInput,
  ) {
    return this.quality.submitFeedback(p, id, body);
  }
  @Get(':id/internal-costs')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('service_request:read')
  costs(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.quality.costs(p, id);
  }
  @Post(':id/internal-costs')
  @RequirePermissions('service_request:read')
  save(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: CostRevisionInput,
  ) {
    return this.quality.saveCosts(p, id, body);
  }
}
@BranchScoped()
@Controller('service-requests/reports')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('report:read')
export class ServiceBusinessController {
  constructor(private readonly quality: ServiceQualityService) {}
  @Get('customers')
  @Header('Cache-Control', 'no-store')
  customers(@CurrentUser() p: Principal, @Query() q: CustomerQuery) {
    const ids = [...new Set(q.ids.split(','))];
    if (!ids.length || ids.length > 100 || ids.some((id) => !isUUID(id)))
      throw new BadRequestException();
    return this.quality.customerCounts(p, ids);
  }
  @Get('business')
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() p: Principal, @Query() q: ServiceBusinessQuery) {
    return this.quality.business(p, q);
  }
}
