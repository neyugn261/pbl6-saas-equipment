import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsObject,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
export class SellerSubmitDto {
  @IsInt() @Min(1) expectedVersion: number;
  @IsString() @Matches(/\S/) @MaxLength(2000) reason: string;
  @IsString() @Matches(/\S/) @MaxLength(200) sellerName: string;
  @IsOptional() @IsBoolean() signedDocument?: boolean;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  plannedDeliveryDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(90) responseDays?: number;
}
export class SellerDispatchDto {
  @IsInt() @Min(1) expectedVersion: number;
}
export class SellerReceiptQuery {
  @IsUUID() customerId: string;
  @IsOptional() @IsString() @MaxLength(200) documentNo?: string;
}
export class SellerResolveDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @IsObject({ each: true })
  rows: Record<string, unknown>[];
}
export class SellerQueueQuery {
  @IsOptional()
  @IsIn(['UNKNOWN_WARRANTY', 'WAITING_PLANNING', 'WAITING_RECIPIENT', 'ACCOUNT_CANDIDATES', 'ALL'])
  state?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize = 50;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
}
