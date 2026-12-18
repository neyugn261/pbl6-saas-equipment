
import { Transform } from 'class-transformer';
import { IsEmail, IsIn, IsInt, IsOptional, IsUUID, Length, Min, Max, Matches, IsISO8601 } from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { trim } from '../../common/validation';
export class CreateUpgradeDto {
  @IsUUID() idempotencyKey: string;
  @IsUUID() sourcePeriodId: string;
  @IsUUID() targetPlanId: string;
  @IsInt() @Min(1) targetPlanVersion: number;
  @Transform(trim) @Length(10, 1000) reason: string;
  @Transform(trim) @Length(2, 150) contactName: string;
  @Transform(trim) @IsEmail() @Length(3, 254) contactEmail: string;
}
export class UpgradeQueryDto extends PaginationQueryDto {
  @IsOptional() @IsIn(['OPEN','PENDING','PROCESSING','APPROVED','COMPLETED','REJECTED','CANCELLED']) status?: string;
  @IsOptional() @IsUUID() tenantId?: string;
}
export class ReviewUpgradeDto {
  @IsInt() @Min(1) version: number;
  @IsIn(['PROCESSING','APPROVED','REJECTED','COMPLETED']) status: string;
  @Transform(trim) @Length(10, 1000) response: string;
  @IsOptional() @IsIn(['IMMEDIATE','NEXT_TERM']) effectiveMode?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) effectiveOn?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000000000) agreedMonthlyPrice?: number;
  @IsOptional() @IsInt() @Min(0) @Max(10000) agreedDiscountBps?: number;
}
export class ApplyUpgradeDto {
  @Transform(({ value }) => typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value)
  @IsInt() @Min(1) version: number;
  @Transform(trim) @Length(1, 100) addendumNumber: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) addendumSignedOn: string;
}
export class CancelUpgradeDto {
  @IsInt() @Min(1) version: number;
}
