import {
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { QUANTITY, TraceInput } from '../inventory/dto';
export class AssignmentInput {
  @IsUUID() warehouseId: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
export class LocationInput {
  @IsString() @MinLength(1) @MaxLength(50) shelf: string;
  @IsString() @MinLength(1) @MaxLength(50) level: string;
  @IsOptional() @IsString() @MaxLength(50) bin?: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
export class SupportInput extends TraceInput {
  @IsUUID() sourceWarehouseId: string;
  @IsUUID() destinationWarehouseId: string;
  @IsUUID() partId: string;
  @IsOptional() @IsUUID() partRequestId?: string;
  @Matches(QUANTITY) quantity: string;
  @IsIn(['WAREHOUSE', 'TECHNICIAN']) deliveryMode: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) neededOn?: string;
}
export class SupportAction {
  @IsInt() @Min(1) expectedVersion: number;
  @IsOptional() @Matches(QUANTITY) quantity?: string;
  @IsOptional() @IsString() @MaxLength(2000) note?: string;
  @IsOptional() @IsString() @MaxLength(50) shelf?: string;
  @IsOptional() @IsString() @MaxLength(50) level?: string;
  @IsOptional() @IsString() @MaxLength(50) bin?: string;
  @IsOptional()
  @IsIn(['GOOD', 'DAMAGED', 'PENDING_INSPECTION'])
  condition?: string;
  @IsOptional() @IsUUID() serviceReportId?: string;
}
export class SupportQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() partId?: string;
  @IsOptional() @IsUUID() workOrderId?: string;
  @IsOptional() @IsUUID() partRequestId?: string;
  @IsOptional()
  @IsIn([
    'REQUESTED',
    'APPROVED',
    'IN_TRANSIT',
    'RECEIVED',
    'REPORTED',
    'CLOSED',
    'CANCELLED',
    'REJECTED',
  ])
  status?: string;
}
export class StockCountInput extends TraceInput {
  @Matches(QUANTITY) countedQuantity: string;
  @Matches(QUANTITY) expectedQuantity: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
