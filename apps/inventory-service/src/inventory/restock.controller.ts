import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  AllowUserTypes,
  BranchScoped,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { WarehouseScopeGuard } from '../warehouse/warehouse-scope';
import { Draft, RestockAction } from './restock.dto';
import { RestockService } from './restock';
@UseGuards(WarehouseScopeGuard)
@BranchScoped()
@Controller('warehouses/:warehouseId/restocks')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('inventory:read')
export class RestockController {
  constructor(private readonly service: RestockService) {}
  @Get() list(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
  ) {
    return this.service.list(p, w);
  }
  @Get('open') open(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
  ) {
    return this.service.open(p, w);
  }
  @Get('options') options(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
  ) {
    return this.service.options(p, w);
  }
  @Post()
  @RequirePermissions('inventory:manage')
  draft(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Body() d: Draft,
  ) {
    return this.service.draft(p, w, d);
  }
  @Post(':id/action') action(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() d: RestockAction,
  ) {
    return this.service.action(p, w, id, d);
  }
}

@BranchScoped()
@Controller('restocks')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('inventory:read')
export class PendingRestockController {
  constructor(private readonly service: RestockService) {}
  @Get('pending') list(@CurrentUser() p: Principal) {
    return this.service.pending(p);
  }
}
