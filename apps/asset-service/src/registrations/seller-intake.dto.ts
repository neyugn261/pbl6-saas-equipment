import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsObject,
  IsUUID,
  Max,
  Min,
} from 'class-validator';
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
