import { EquipmentScoped } from '../equipment/equipment-scope';
import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { CatalogueImportDto, CatalogueResolveDto } from './catalogue.dto';
import { CatalogueService } from './catalogue.service';
class CatalogueQuery {
  @IsOptional() @IsUUID() modelId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
}
class SetupQueueQuery {
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) page = 1;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 20;
}
@Controller('service-catalogue')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('equipment:manage')
export class CatalogueController {
  constructor(private readonly service: CatalogueService) {}
  @Get() list(@CurrentUser() p: Principal, @Query() q: CatalogueQuery) {
    return this.service.list(p, q.modelId, q.page);
  }
  @Get('setup-queue') setupQueue(
    @CurrentUser() p: Principal,
    @Query() q: SetupQueueQuery,
  ) {
    return this.service.setupQueue(p, q);
  }
  @Post('preview') @RequirePermissions('warranty:manage') preview(
    @CurrentUser() p: Principal,
    @Body() dto: CatalogueImportDto,
  ) {
    return this.service.import(p, dto.rows, true);
  }
  @Post('import') @RequirePermissions('warranty:manage') import(
    @CurrentUser() p: Principal,
    @Body() dto: CatalogueImportDto,
  ) {
    return this.service.import(p, dto.rows);
  }
  @EquipmentScoped()
  @Post('resolve') resolve(
    @CurrentUser() p: Principal,
    @Body() dto: CatalogueResolveDto,
  ) {
    return this.service.resolveWorkbook(p, dto.rows);
  }
}
