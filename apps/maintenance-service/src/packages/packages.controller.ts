import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { PackagesService } from './packages.service';
class ResolvePackageDto {
  @IsUUID() modelId: string;
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/) code: string;
  @IsOptional() @IsInt() @Min(1) @Max(100000) revision?: number;
}
class SavePackageDto {
  @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/) code: string;
  @IsInt() @Min(0) @Max(100000) expectedRevision: number;
  @IsObject() body: Record<string, unknown>;
}
@Controller('maintenance-packages')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('equipment:manage')
export class PackagesController {
  constructor(private readonly service: PackagesService) {}
  @Get('coverage') coverage(@CurrentUser() p: Principal) {
    return this.service.coverage(p);
  }
  @Get('models/:modelId') list(
    @CurrentUser() p: Principal,
    @Param('modelId', ParseUUIDPipe) modelId: string,
  ) {
    return this.service.list(p, modelId);
  }
  @Post('resolve') resolve(
    @CurrentUser() p: Principal,
    @Body() dto: ResolvePackageDto,
  ) {
    return this.service.resolve(p, dto.modelId, dto.code, dto.revision);
  }
  @Post('models/:modelId') @RequirePermissions('maintenance:manage') create(
    @CurrentUser() p: Principal,
    @Param('modelId', ParseUUIDPipe) modelId: string,
    @Body() dto: SavePackageDto,
  ) {
    return this.service.create(
      p,
      modelId,
      dto.code,
      dto.body,
      dto.expectedRevision,
    );
  }
  @Post(':id/retire') @RequirePermissions('maintenance:manage') retire(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.service.retire(p, id);
  }
}
