import { DisplayIdsQuery } from '@pbl6/service-kit';
import { IsUUID } from 'class-validator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { SiteManagerAccess, AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { CreateEquipmentDto, EquipmentFilterOptionsQueryDto, HistoryQueryDto, ListEquipmentQueryDto, PatchEquipmentDto } from './dto/equipment.dto';
import { EquipmentService } from './equipment.service';

class RoomDto {
  @IsUUID() locationId!: string;
}

@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipment: EquipmentService) {}

  @SiteManagerAccess('equipment:read_site')
  @Get()
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  list(@CurrentUser() principal: Principal, @Query() query: ListEquipmentQueryDto) {
    return this.equipment.list(principal, query);
  }

  @SiteManagerAccess('equipment:read_site')
  @Get('filter-options')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  filterOptions(@CurrentUser() principal: Principal, @Query() query: EquipmentFilterOptionsQueryDto) {
    return this.equipment.filterOptions(principal, query);
  }

  @Post()
  @RequirePermissions('equipment:manage')
  @AllowUserTypes('TENANT_STAFF')
  create(@CurrentUser() principal: Principal, @Body() input: CreateEquipmentDto) {
    return this.equipment.create(principal, input);
  }

  @Get(':equipmentId/history')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  history(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string, @Query() query: HistoryQueryDto) {
    return this.equipment.history(principal, id, query);
  }

  @SiteManagerAccess('equipment:read_site')
  @Get(':equipmentId')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  detail(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string) {
    return this.equipment.detail(principal, id);
  }

  @SiteManagerAccess('equipment:move_site')
  @RequirePermissions('equipment:move_site')
  @Patch(':equipmentId/location')
  move(@CurrentUser() p: Principal, @Param('equipmentId', ParseUUIDPipe) id: string, @Body() input: RoomDto) {
    return this.equipment.move(p, id, input.locationId);
  }

  @Patch(':equipmentId')
  @RequirePermissions('equipment:manage')
  @AllowUserTypes('TENANT_STAFF')
  patch(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string, @Body() input: PatchEquipmentDto) {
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
  reference(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string) {
    return this.equipment.reference(principal, id);
  }
}
