import { EquipmentScoped } from './equipment-scope';
import {ActivityWindow,activityWindow,toSkipTake,auditFields} from '@pbl6/service-kit';
import { PrismaService as GovernanceDb } from '../prisma/prisma.service';
import { Param as Key, ParseUUIDPipe as Uuid, ForbiddenException as Denied } from '@nestjs/common';
import {requireTenantId as tenantOf, CurrentUser as Caller, type Principal as Actor} from '@pbl6/auth';
import { DisplayIdsQuery } from '@pbl6/service-kit';
import { IsUUID, IsString, MaxLength, isUUID } from 'class-validator';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  SiteManagerAccess,
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  CreateEquipmentDto,
  EquipmentFilterOptionsQueryDto,
  HistoryQueryDto,
  ListEquipmentQueryDto,
  PatchEquipmentDto,
} from './dto/equipment.dto';
import { EquipmentService } from './equipment.service';

class RoomDto {
  @IsUUID() locationId!: string;
}
class CustomerCountsQuery {
  @IsString() @MaxLength(4000) ids!: string;
}

@Controller('equipment')
@EquipmentScoped()
export class EquipmentController {
  constructor(private readonly governanceDb:GovernanceDb,private readonly equipment: EquipmentService) {}
  @Get('tenant-review/names')
 @RequirePermissions('branch:manage')
 modelNames(@Caller() p:Actor,@Query() q:DisplayIdsQuery){return this.governanceDb.equipmentModel.findMany({where:{tenantId:tenantOf(p),id:{in:q.ids}},select:{id:true,name:true,modelCode:true}})}
 @Get('tenant-review/events')
 @RequirePermissions('branch:manage')
 async feedevents(@Caller() p:Actor,@Query() q:ActivityWindow){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb,range=activityWindow(q),paging=toSkipTake(q);
 const rows=await db.equipmentHistory.findMany({where:{tenantId,createdBy:q.actorId,occurredAt:range,eventType:{in:['REGISTERED','MOVED','STATUS_CHANGED','DETAILS_UPDATED','RESPONSIBILITY_CHANGED','WARRANTY_ADDED','WARRANTY_VOIDED']}},orderBy:[{occurredAt:'desc'},{id:'desc'}],...paging,include:{equipment:{select:{assetCode:true,displayName:true}}}});
 return rows.map(r=>{const data=(r.changes??{}) as Record<string,unknown>,fields=Object.entries(data.fields??data);
 const side=(k:string)=>auditFields(Object.fromEntries(fields.map(([name,val])=>[name,(val as Record<string,unknown>|null)?.[k]])),['soldBranchId','serviceBranchId','customerSiteId','locationId','displayName','assetCode','serialNumber','status','purchaseDate','installationDate','startDate','endDate','handoverDate']);
 const before=side('before'),after=side('after');
 return {id:r.id,actorId:r.createdBy,occurredAt:r.occurredAt,targetId:r.equipmentId,targetName:[r.equipment.assetCode,r.equipment.displayName].filter(Boolean).join(' · '),action:'EQUIPMENT_'+r.eventType,reason:r.reasonInternal??(typeof data.reason==='string'?data.reason:null),before,after,branchId:after.serviceBranchId??before.serviceBranchId??after.soldBranchId??before.soldBranchId}})
 }
 @Get('tenant-review/models')
 @RequirePermissions('branch:manage')
 async feedmodels(@Caller() p:Actor,@Query() q:ActivityWindow){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb,range=activityWindow(q),paging=toSkipTake(q);
 return (await db.equipmentModelHistory.findMany({where:{tenantId,actorId:q.actorId,occurredAt:range},orderBy:[{occurredAt:'desc'},{id:'desc'}],...paging,include:{model:{select:{modelCode:true,name:true}}}})).map(r=>{const side=(k:string)=>auditFields(Object.fromEntries(Object.entries(r.changes??{}).map(([name,val])=>[name,(val as Record<string,unknown>|null)?.[k]])),['name','modelCode','status','manufacturer','category','warrantyMonths']);return {id:r.id,actorId:r.actorId,occurredAt:r.occurredAt,targetId:r.modelId,targetName:r.model.modelCode+' · '+r.model.name,action:r.eventType.replace(/^POLICY_/,'WARRANTY_'),before:side('before'),after:r.eventType.startsWith('POLICY_')?auditFields(r.changes,['revision','status','isDefault']):side('after')}})
 }
 @Get('tenant-review/branch/:id')
 @RequirePermissions('branch:manage')
 async reviewbranch(@Caller() p:Actor,@Key('id',Uuid) id:string){
 if(!p.roles.includes('TENANT_ADMIN'))throw new Denied();
 const tenantId=tenantOf(p),db=this.governanceDb;
 const where={tenantId,serviceBranchId:id,status:{not:'RETIRED'}};
 const [equipment,equipmentRows]=await db.$transaction([db.equipment.count({where}),db.equipment.findMany({where,select:{id:true,assetCode:true},orderBy:{assetCode:'asc'},take:50})]);return {equipment,equipmentRows}
 }
 @Get('customer-counts')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF')
  customerCounts(@CurrentUser() p: Principal, @Query() q: CustomerCountsQuery) {
    const ids = [...new Set(q.ids.split(','))];
    if (!ids.length || ids.length > 100 || ids.some((id) => !isUUID(id)))
      throw new BadRequestException('Chọn tối đa 100 khách hàng hợp lệ.');
    return this.equipment.customerCounts(p, ids);
  }

  @SiteManagerAccess('equipment:read_site')
  @Get()
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  list(
    @CurrentUser() principal: Principal,
    @Query() query: ListEquipmentQueryDto,
  ) {
    return this.equipment.list(principal, query);
  }

  @SiteManagerAccess('equipment:read_site')
  @Get('filter-options')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  filterOptions(
    @CurrentUser() principal: Principal,
    @Query() query: EquipmentFilterOptionsQueryDto,
  ) {
    return this.equipment.filterOptions(principal, query);
  }

  @Post()
  @RequirePermissions('equipment:manage')
  @AllowUserTypes('TENANT_STAFF')
  create(
    @CurrentUser() principal: Principal,
    @Body() input: CreateEquipmentDto,
  ) {
    return this.equipment.create(principal, input);
  }

  @Get(':equipmentId/history')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  history(
    @CurrentUser() principal: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
    @Query() query: HistoryQueryDto,
  ) {
    return this.equipment.history(principal, id, query);
  }

  @SiteManagerAccess('equipment:read_site')
  @Get(':equipmentId')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  detail(
    @CurrentUser() principal: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
  ) {
    return this.equipment.detail(principal, id);
  }

  @SiteManagerAccess('equipment:move_site')
  @RequirePermissions('equipment:move_site')
  @Patch(':equipmentId/location')
  move(
    @CurrentUser() p: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
    @Body() input: RoomDto,
  ) {
    return this.equipment.move(p, id, input.locationId);
  }

  @Patch(':equipmentId')
  @RequirePermissions('equipment:manage')
  @AllowUserTypes('TENANT_STAFF')
  patch(
    @CurrentUser() principal: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
    @Body() input: PatchEquipmentDto,
  ) {
    return this.equipment.patch(principal, id, input);
  }
}

@Controller('internal/equipment')
export class InternalEquipmentController {
  @Get('work-context')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('equipment:read')
  context(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    return this.equipment.workContext(p, q.ids);
  }

  constructor(private readonly equipment: EquipmentService) {}

  @SiteManagerAccess('equipment:read_site')
  @Get(':equipmentId')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  reference(
    @CurrentUser() principal: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
  ) {
    return this.equipment.reference(principal, id);
  }
}
