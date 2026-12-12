import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { CreateCatalogItemDto } from './dto/create-catalog-item.dto';
import { EquipmentCatalogService } from './equipment-catalog.service';
import { ListEquipmentCatalogQueryDto } from './dto/list-equipment-catalog-query.dto';

@Controller('equipment-catalog')
@AllowUserTypes('TENANT_STAFF')
export class EquipmentCatalogController {
  constructor(private readonly catalog: EquipmentCatalogService) {}

  @Get('summary')
  @RequirePermissions('equipment:read')
  summary(@CurrentUser() p: Principal) {
    return this.catalog.summary(p);
  }

  @Get('manufacturers')
  @RequirePermissions('equipment:read')
  manufacturers(@CurrentUser() p: Principal, @Query('q') q?: string) {
    return this.catalog.manufacturers(p, q);
  }

  @Post('manufacturers')
  @RequirePermissions('equipment:manage')
  createManufacturer(
    @CurrentUser() p: Principal,
    @Body() input: CreateCatalogItemDto,
  ) {
    return this.catalog.createManufacturer(p, input);
  }

  @Get('categories')
  @RequirePermissions('equipment:read')
  categories(
    @CurrentUser() p: Principal,
    @Query() query: ListEquipmentCatalogQueryDto,
  ) {
    return this.catalog.categories(p, query.q, query.manufacturerId);
  }

  @Post('categories')
  @RequirePermissions('equipment:manage')
  createCategory(
    @CurrentUser() p: Principal,
    @Body() input: CreateCatalogItemDto,
  ) {
    return this.catalog.createCategory(p, input);
  }
}
