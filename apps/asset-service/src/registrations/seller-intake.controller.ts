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
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { SellerIntakeService } from './seller-intake.service';
import {
  SellerSubmitDto,
  SellerDispatchDto,
  SellerQueueQuery,
  SellerReceiptQuery,
  SellerResolveDto,
} from './seller-intake.dto';
import { IsInt, IsString, Matches, MaxLength, Min } from 'class-validator';
class ReopenDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsString() @Matches(/\S/) @MaxLength(2000) reason: string;
}
@Controller('seller-intake')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('equipment:manage')
export class SellerIntakeController {
  constructor(private readonly service: SellerIntakeService) {}
  @Post('resolve-codes') resolve(
    @CurrentUser() p: Principal,
    @Body() body: SellerResolveDto,
  ) {
    return this.service.resolve(p, body.rows);
  }
  @Get() queue(@CurrentUser() p: Principal, @Query() query: SellerQueueQuery) {
    return this.service.queue(p, query);
  }
  @Get('customers/:id/readiness') readiness(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.readiness(p, id);
  }
  @Post(':id/submit') submit(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SellerSubmitDto,
  ) {
    return this.service.submit(p, id, body);
  }
  @Post(':id/dispatch') dispatch(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SellerDispatchDto,
  ) {
    return this.service.dispatch(p, id, body.expectedVersion);
  }
  @Post(':id/reopen') reopen(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: ReopenDto,
  ) {
    return this.service.unfreeze(p, id, body.expectedVersion, body.reason);
  }
}
@Controller('seller-intake/customers')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('customer:read')
export class ImportedCustomerRepresentativeController {
  constructor(private readonly service: SellerIntakeService) {}

  @Get(':id/representative')
  representative(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.importedRepresentative(p, id);
  }
}
@Controller('seller-receipts')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
@RequirePermissions('equipment:read')
export class SellerReceiptController {
  constructor(private readonly service: SellerIntakeService) {}
  @Get() receipts(@CurrentUser() p: Principal, @Query() q: SellerReceiptQuery) {
    return this.service.receipts(p, q.customerId, q.documentNo);
  }
}
@Controller('equipment')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
@RequirePermissions('equipment:read')
export class SellerEntitlementController {
  constructor(private readonly service: SellerIntakeService) {}
  @Get(':id/service-entitlements') get(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.entitlements(p, id);
  }
}
