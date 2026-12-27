import {ActivityWindow,activityWindow,toSkipTake,auditFields} from '@pbl6/service-kit';
import { PrismaService as GovernanceDb } from '../prisma/prisma.service';
import { Param as Key, ParseUUIDPipe as Uuid, ForbiddenException as Denied } from '@nestjs/common';
import {requireTenantId as tenantOf, CurrentUser as Caller, type Principal as Actor} from '@pbl6/auth';
import { WarehouseScopeGuard } from '../warehouse/warehouse-scope';
import { UseGuards } from '@nestjs/common';
import { BranchScoped } from '@pbl6/auth';
import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import type { Response } from 'express';
import type { InventoryOperation } from '../generated/prisma/client.js';
import {
  AdjustInput,
  PartQuery,
  WarehouseQuery,
  StockQuery,
  LedgerQuery,
  OperationQuery,
  IssueInput,
  PartInput,
  PartPatch,
  PartPricingInput,
  ReturnInput,
  StockMutation,
  ThresholdInput,
  WarehouseInput,
  WarehousePatch,
  WarehouseReceiptInput,
} from './dto';
import { PaginationQueryDto } from '@pbl6/service-kit';
import {
  AuditQuery,
  ConfirmUseInput,
  ReverseUseInput,
  InspectionInput,
} from './dto';
import { InventoryService } from './inventory.service';

@UseGuards(WarehouseScopeGuard)
@BranchScoped()
@Controller()
@AllowUserTypes('TENANT_STAFF')
export class InventoryController {
  constructor(private readonly governanceDb:GovernanceDb,private readonly service: InventoryService) {}
 @Get('tenant-review/decisions')
 @RequirePermissions('branch:manage')
 async feeddecisions(@Caller() p:Actor,@Query() q:ActivityWindow){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb,range=activityWindow(q),paging=toSkipTake(q);
 const rows=await db.restockHistory.findMany({where:{tenantId,actorId:q.actorId,createdAt:range,action:{not:'SAVE'}},orderBy:[{createdAt:'desc'},{id:'desc'}],...paging,include:{request:{select:{warehouseId:true,code:true,warehouse:{select:{branchId:true}}}}}});
 return rows.map(r=>({id:r.id,actorId:r.actorId,occurredAt:r.createdAt,targetId:r.requestId,targetName:r.request.code,warehouseId:r.request.warehouseId,branchId:r.request.warehouse.branchId,action:'RESTOCK_'+r.action.toUpperCase(),reason:r.note}))
 }
 @Get('tenant-review/adjustments')
 @RequirePermissions('branch:manage')
 async feedadjustments(@Caller() p:Actor,@Query() q:ActivityWindow){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb,range=activityWindow(q),paging=toSkipTake(q);
 const rows=await db.stockTransaction.findMany({where:{tenantId,createdBy:q.actorId,createdAt:range,type:{in:['ADJUST_IN','ADJUST_OUT']}},orderBy:[{createdAt:'desc'},{id:'desc'}],...paging,include:{warehouse:{select:{branchId:true}},part:{select:{sku:true,name:true}}}});
 return rows.map(r=>({id:r.id,actorId:r.createdBy,occurredAt:r.createdAt,targetId:r.partId,targetName:r.part.sku+' · '+r.part.name,warehouseId:r.warehouseId,branchId:r.warehouse.branchId,action:r.type,reason:r.note,before:{quantity:r.balanceBefore},after:{quantity:r.balanceAfter}}))
 }
 @Get('tenant-review/events')
 @RequirePermissions('branch:manage')
 async feedevents(@Caller() p:Actor,@Query() q:ActivityWindow){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb,range=activityWindow(q),paging=toSkipTake(q);
 const rows=await db.inventoryAudit.findMany({where:{tenantId,actorId:q.actorId,createdAt:range,entityType:{in:['PART','WAREHOUSE','STOCK']}},orderBy:[{createdAt:'desc'},{id:'desc'}],...paging});
 const ids=rows.map(r=>r.entityId);
 const stocks=await db.stock.findMany({where:{tenantId,id:{in:ids}},include:{warehouse:true,part:true}});
 const fields=(v:unknown)=>auditFields(v,['quantity','sku','name','code','minQuantity','status','address','unit','standardPrice','branchId']);
 return rows.map(r=>{const stock=stocks.find(x=>x.id===r.entityId),after=fields(r.after),before=fields(r.before);
 return {id:r.id,actorId:r.actorId,occurredAt:r.createdAt,targetId:stock?.partId??r.entityId,warehouseId:stock?.warehouseId,branchId:stock?.warehouse.branchId??after.branchId??before.branchId,targetName:stock?stock.part.sku+' · '+stock.part.name:[after.sku??after.code,after.name??before.name].filter(Boolean).join(' · '),action:r.entityType+'_'+r.action,before,after}})
 }
 @Get('tenant-review/staff/:id')
 @RequirePermissions('branch:manage')
 async reviewstaff(@Caller() p:Actor,@Key('id',Uuid) id:string){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb;
 const rows=await db.workOrderPart.findMany({where:{tenantId,custodianUserId:id},select:{workOrderId:true,quantityUsed:true,quantityLost:true,quantityReturned:true,quantityConfirmedUsed:true,part:{select:{name:true}}}});return {parts:rows.map(r=>({id:r.workOrderId,name:r.part.name,qty:r.quantityUsed.minus(r.quantityLost).minus(r.quantityReturned).minus(r.quantityConfirmedUsed).toNumber()})).filter(r=>r.qty>0)}
 }
 @Get('tenant-review/branch/:id')
 @RequirePermissions('branch:manage')
 async reviewbranch(@Caller() p:Actor,@Key('id',Uuid) id:string){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb;
 const where={tenantId,warehouse:{branchId:id}};
 const [stock,parts,low,pending]=await Promise.all([db.stock.count({where:{...where,OR:[{quantity:{gt:0}},{quantityHeld:{gt:0}},{quantityQuarantined:{gt:0}}]}}),db.stock.count({where}),db.stock.count({where:{...where,quantity:{lt:db.stock.fields.minQuantity}}}),db.restockRequest.count({where:{...where,status:'SUBMITTED'}})]);return {stock,parts,low,pending}
 }
 @Get('inventory-audit')
  @RequirePermissions('inventory:read')
  audit(@CurrentUser() p: Principal, @Query() q: AuditQuery) {
    return this.service.auditHistory(p, q);
  }
  @Post('stock-transactions/:id/inspect')
  @RequirePermissions('inventory:manage')
  inspect(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: InspectionInput,
  ) {
    return this.service.inspect(p, key, id, input);
  }
  @Post('usage-confirmations/:id/reverse')
  @RequirePermissions('inventory:issue')
  reverseUse(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ReverseUseInput,
  ) {
    return this.service.reverseUse(p, key, id, input);
  }
  @Get('parts')
  @RequirePermissions('inventory:read')
  parts(@CurrentUser() p: Principal, @Query() q: PartQuery) {
    return this.service.parts(p, q);
  }
  @Get('parts/:id')
  @RequirePermissions('inventory:read')
  part(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.part(p, id);
  }
  @Post('parts')
  @RequirePermissions('inventory:manage')
  createPart(@CurrentUser() p: Principal, @Body() input: PartInput) {
    return this.service.createPart(p, input);
  }
  @Patch('parts/:id')
  @RequirePermissions('inventory:manage')
  updatePart(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PartPatch,
  ) {
    return this.service.updatePart(p, id, input);
  }
  @Put('parts/:id/pricing')
  @RequirePermissions('inventory:manage')
  pricing(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PartPricingInput) {
    return this.service.pricing(p, id, input);
  }
  @Get('warehouses')
  @RequirePermissions('inventory:read')
  warehouses(@CurrentUser() p: Principal, @Query() q: WarehouseQuery) {
    return this.service.warehouses(p, q);
  }
  @Get('warehouses/:id')
  @RequirePermissions('inventory:read')
  warehouse(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.warehouse(p, id);
  }
  @Get('warehouses/:id/stock-groups')
  @RequirePermissions('inventory:read')
  stockGroups(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.service.stockGroups(p, id);
  }
  @Post('warehouses')
  @RequirePermissions('inventory:read')
  createWarehouse(@CurrentUser() p: Principal, @Body() input: WarehouseInput) {
    return this.service.createWarehouse(p, input);
  }
  @Patch('warehouses/:id')
  @RequirePermissions('inventory:read')
  updateWarehouse(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: WarehousePatch,
  ) {
    return this.service.updateWarehouse(p, id, input);
  }
  @Get('stocks')
  @RequirePermissions('inventory:read')
  stocks(@CurrentUser() p: Principal, @Query() q: StockQuery) {
    return this.service.stocks(p, q);
  }
  @Post('warehouses/:id/receipts/preview')
  @HttpCode(200)
  @RequirePermissions('inventory:manage')
  previewReceipt(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: WarehouseReceiptInput,
  ) {
    return this.service.previewReceipt(p, id, input);
  }
  @Post('warehouses/:id/receipts')
  @RequirePermissions('inventory:manage')
  receiveBatch(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: WarehouseReceiptInput,
  ) {
    return this.service.receiveBatch(p, key, id, input);
  }
  @Put('warehouses/:warehouseId/stocks/:partId')
  @RequirePermissions('inventory:manage')
  threshold(
    @CurrentUser() p: Principal,
    @Param('warehouseId', ParseUUIDPipe) warehouse: string,
    @Param('partId', ParseUUIDPipe) part: string,
    @Body() body: ThresholdInput,
  ) {
    return this.service.threshold(p, warehouse, part, body.minQuantity);
  }
  @Get('stock-transactions')
  @RequirePermissions('inventory:read')
  ledger(@CurrentUser() p: Principal, @Query() q: LedgerQuery) {
    return this.service.ledger(p, q);
  }
  @Post('stock-transactions/receive')
  @RequirePermissions('inventory:manage')
  receive(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Body() input: StockMutation,
  ) {
    return this.service.receive(p, key, input);
  }
  @Post('stock-transactions/adjust')
  @RequirePermissions('inventory:manage')
  adjust(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Body() input: AdjustInput,
  ) {
    return this.service.adjust(p, key, input);
  }
  @Get('work-orders/:workOrderId/parts')
  @RequirePermissions('inventory:read')
  usages(
    @CurrentUser() p: Principal,
    @Param('workOrderId', ParseUUIDPipe) id: string,
  ) {
    return this.service.usages(p, id);
  }
  @Post('work-orders/:workOrderId/parts')
  @RequirePermissions('inventory:issue')
  async issue(
    @CurrentUser() p: Principal,
    @Param('workOrderId', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string,
    @Body() input: IssueInput,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.render(await this.service.issue(p, key, id, input), res);
  }
  @Post('work-order-parts/:id/return')
  @HttpCode(200)
  @RequirePermissions('inventory:issue')
  returnPart(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Headers('idempotency-key') key: string,
    @Body() input: ReturnInput,
  ) {
    return this.service.returnPart(p, key, id, input);
  }
  @Get('inventory-operations')
  @RequirePermissions('inventory:read')
  operations(@CurrentUser() p: Principal, @Query() q: OperationQuery) {
    return this.service.operations(p, q);
  }
  @Get('inventory-operations/:key')
  @RequirePermissions('inventory:read')
  operation(
    @CurrentUser() p: Principal,
    @Param('key', ParseUUIDPipe) key: string,
  ) {
    return this.service.operation(p, key);
  }
  @Post('inventory-operations/:key/retry')
  @RequirePermissions('inventory:issue')
  async retry(
    @CurrentUser() p: Principal,
    @Param('key', ParseUUIDPipe) key: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.render(await this.service.retry(p, key), res);
  }
  @Post('inventory-operations/:key/abort')
  @HttpCode(200)
  @RequirePermissions('inventory:issue')
  async abort(
    @CurrentUser() p: Principal,
    @Param('key', ParseUUIDPipe) key: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const row = await this.service.abort(p, key);
    res.setHeader(
      'X-Inventory-Reservation-State',
      row.reservationSettledAt ? 'SETTLED' : 'PENDING_RELEASE',
    );
    return this.service.operation(p, key);
  }
  private render(row: InventoryOperation, res: Response) {
    res.status(row.httpStatus ?? 503);
    res.setHeader('Idempotency-Key', row.key);
    res.setHeader(
      'X-Inventory-Reservation-State',
      row.reservationSettledAt
        ? 'SETTLED'
        : row.state === 'COMMITTED'
          ? 'PENDING_FINALIZE'
          : 'PENDING_RELEASE',
    );
    return row.response;
  }
}

@UseGuards(WarehouseScopeGuard)
@BranchScoped()
@Controller('work-order-parts')
@AllowUserTypes('TENANT_STAFF')
export class UsageConfirmationController {
  constructor(private readonly service: InventoryService) {}
  @Post(':id/confirm-use')
  @RequirePermissions('work_order:execute', 'service_report:submit')
  confirm(
    @CurrentUser() p: Principal,
    @Headers('idempotency-key') key: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: ConfirmUseInput,
  ) {
    return this.service.confirmUse(p, key, id, input);
  }
}

/** A scoped service history projection; no stock/catalog access is granted to customers. */
@BranchScoped()
@Controller('equipment/:id/service-parts')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
@RequirePermissions('equipment:read')
export class ServicePartsController {
  constructor(private readonly service: InventoryService) {}
  @Get()
  list(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() q: PaginationQueryDto,
  ) {
    return this.service.serviceParts(p, id, q);
  }
}

/** Blocked at Gateway; WO forwards the current authorized Inventory caller. */
@UseGuards(WarehouseScopeGuard)
@BranchScoped()
@Controller('internal/inventory-operations')
@AllowUserTypes('TENANT_STAFF')
export class InternalInventoryController {
  constructor(private readonly service: InventoryService) {}
  @Get(':key')
  @RequirePermissions('inventory:issue')
  proof(@CurrentUser() p: Principal, @Param('key', ParseUUIDPipe) key: string) {
    return this.service.operation(p, key);
  }
}
