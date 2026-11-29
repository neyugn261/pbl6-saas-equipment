import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  AllowUserTypes,
  BranchScoped,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { WarehouseOperationsService } from './warehouse.service';
import { WarehouseScopeGuard } from './warehouse-scope';
import {
  AssignmentInput,
  LocationInput,
  PositionMoveInput,
  SupportDocumentInput,
  StockCountInput,
  SupportAction,
  SupportInput,
  SupportQuery,
} from './warehouse.dto';

@BranchScoped()
@UseGuards(WarehouseScopeGuard)
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('inventory:read')
@Controller()
export class WarehouseOperationsController {
  constructor(private readonly service: WarehouseOperationsService) {}
  @Get('warehouse-assignments') assignments(@CurrentUser() p: Principal) {
    return this.service.assignments(p);
  }
  @Put('warehouse-assignments/:userId') assign(
    @CurrentUser() p: Principal,
    @Param('userId', ParseUUIDPipe) id: string,
    @Body() b: AssignmentInput,
  ) {
    return this.service.assign(p, id, b);
  }
  @Put('part-requests/:id/warehouse') assignRequest(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() b: AssignmentInput,
  ) {
    return this.service.assignRequestWarehouse(p, id, b);
  }
  @Get('warehouse-assignment-history') assignmentHistory(
    @CurrentUser() p: Principal,
    @Query() q: SupportQuery,
  ) {
    return this.service.assignmentHistory(p, q);
  }
  @Get('support-availability') availability(
    @CurrentUser() p: Principal,
    @Query() q: SupportQuery,
  ) {
    return this.service.availability(p, q);
  }
  @Post('warehouse-support') @RequirePermissions('inventory:issue') create(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Body() b: SupportInput,
  ) {
    return this.service.create(p, key, b);
  }
  @Get('warehouse-support') support(
    @CurrentUser() p: Principal,
    @Query() q: SupportQuery,
  ) {
    return this.service.list(p, q);
  }
  @Get('warehouse-support/:id') detail(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.detail(p, id);
  }
  @Post('warehouse-support-documents')
  @RequirePermissions('inventory:issue')
  createDocument(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Body() b: SupportDocumentInput,
  ) {
    return this.service.createDocument(p, key, b);
  }
  @Get('warehouse-support-documents') documents(
    @CurrentUser() p: Principal,
    @Query() q: SupportQuery,
  ) {
    return this.service.documents(p, q);
  }
  @Get('warehouses/:warehouseId/parts/:partId/positions') positions(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('partId', ParseUUIDPipe) part: string,
  ) {
    return this.service.positions(p, w, part);
  }
  @Post('warehouses/:warehouseId/parts/:partId/position-moves')
  @RequirePermissions('inventory:manage')
  positionMove(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('partId', ParseUUIDPipe) part: string,
    @Body() b: PositionMoveInput,
  ) {
    return this.service.positionMove(p, key, w, part, b);
  }
  @Post('warehouse-support/:id/:action') action(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('action') action: string,
    @Body() b: SupportAction,
  ) {
    return this.service.action(p, key, id, action, b);
  }
  @Get('warehouses/:warehouseId/parts/:partId/batches') batches(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('partId', ParseUUIDPipe) part: string,
  ) {
    return this.service.batches(p, w, part);
  }
  @Get('warehouses/:warehouseId/desk') desk(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
  ) {
    return this.service.desk(p, w);
  }
  @Put('warehouses/:warehouseId/parts/:partId/location')
  @RequirePermissions('inventory:manage')
  location(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('partId', ParseUUIDPipe) part: string,
    @Body() b: LocationInput,
  ) {
    return this.service.location(p, w, part, b);
  }
  @Post('warehouses/:warehouseId/parts/:partId/count')
  @RequirePermissions('inventory:manage')
  count(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('warehouseId', ParseUUIDPipe) w: string,
    @Param('partId', ParseUUIDPipe) part: string,
    @Body() b: StockCountInput,
  ) {
    return this.service.count(p, key, w, part, b);
  }
}
