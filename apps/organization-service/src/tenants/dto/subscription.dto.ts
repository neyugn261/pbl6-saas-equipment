import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { trim } from '../../common/validation';
export class PlanDto {
  @Transform(trim) @Matches(/^[A-Z0-9][A-Z0-9_-]{1,49}$/) code: string;
  @Transform(trim) @Length(1, 150) name: string;
  @IsOptional() @Transform(trim) @Length(0, 2000) description?: string;
  @IsInt() @Min(0) @Max(1000000000) monthlyPrice: number;
  @IsInt() @Min(1) @Max(2147483647) equipmentLimit: number;
  @IsInt() @Min(1) @Max(2147483647) userLimit: number;
  @IsInt() @Min(1) @Max(2147483647) branchLimit: number;
  @IsBoolean() active: boolean;
  @IsOptional() @IsInt() @Min(1) version?: number;
}
export class PlatformListDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @IsIn(['UNKNOWN', 'NORMAL', 'NEAR', 'AT_LIMIT', 'OVER']) quota?: string;
  @IsOptional() @IsIn(['ACTIVE', 'SUSPENDED', 'DISABLED']) status?: string;
  @IsOptional() @Transform(trim) @IsString() @Length(0, 100) q?: string;
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsIn(['true', 'false']) active?: string;
}
export class AuditQueryDto {
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
  @IsOptional() @IsISO8601({ strict: true }) asOf?: string;
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  @IsOptional() @Matches(/^[A-Z_]{1,80}$/) action?: string;
  @IsOptional() @IsString() @Length(1, 2000) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
export class PrimaryPeriodDto {
  @Transform(trim) @Length(1, 1000) reason: string;
}
