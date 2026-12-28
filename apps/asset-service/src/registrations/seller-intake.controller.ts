import { EquipmentScoped } from '../equipment/equipment-scope';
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
  SellerQueueQuery,
  SellerResolveDto,
} from './seller-intake.dto';
@Controller('seller-intake')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('equipment:manage')
@EquipmentScoped()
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
}
@Controller('seller-intake/customers')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('customer:read')
@EquipmentScoped()
export class ImportedCustomerRepresentativeController {
  constructor(private readonly service: SellerIntakeService) {}

  @Get(':id/representative')
  representative(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.importedRepresentative(p, id);
  }
}
@Controller('equipment')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
@RequirePermissions('equipment:read')
@EquipmentScoped()
export class SellerEntitlementController {
  constructor(private readonly service: SellerIntakeService) {}
  @Get(':id/service-entitlements') get(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.entitlements(p, id);
  }
}
