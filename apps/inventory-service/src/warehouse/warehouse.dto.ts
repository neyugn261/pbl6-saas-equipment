import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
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
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { QUANTITY, TraceInput } from '../inventory/dto';
export class AssignmentInput {
  @IsUUID() warehouseId: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
export class KeeperAssignmentInput extends AssignmentInput {
  @IsOptional() @IsUUID() expectedAssignmentId?: string;
}
export class PositionQuery {
  @IsString() @MinLength(1) @MaxLength(50) shelf: string;
  @IsString() @MinLength(1) @MaxLength(50) level: string;
  @IsOptional() @IsString() @MaxLength(50) bin?: string;
}
export class LocationInput extends PositionQuery {
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
export class PositionMoveInput extends LocationInput {
  @IsUUID() sourcePositionId: string;
  @Matches(QUANTITY) quantity: string;
  @Matches(QUANTITY) expectedQuantity: string;
  @IsIn(['GOOD', 'QUARANTINE']) condition: string;
}
export class SupportLineInput extends TraceInput {
  @IsOptional() @IsUUID() equipmentModelId?: string;
  @IsOptional() @IsBoolean() urgent?: boolean;
  @IsUUID() partId: string;
  @Matches(QUANTITY) quantity: string;
}
export class SupportDocumentInput {
  @IsUUID() sourceWarehouseId: string;
  @IsUUID() destinationWarehouseId: string;
  @IsOptional() @IsUUID() partRequestId?: string;
  @IsIn(['WAREHOUSE', 'TECHNICIAN']) deliveryMode: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  neededOn?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => SupportLineInput)
  lines: SupportLineInput[];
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
class SupportScopeQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() partId?: string;
  @IsOptional() @IsUUID() workOrderId?: string;
  @IsOptional() @IsUUID() partRequestId?: string;
}
export class SupportQuery extends SupportScopeQuery {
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
const documentStatuses = ['PENDING', 'PROCESSING', 'COMPLETED', 'STOPPED'] as const;
export type SupportDocumentStatus = (typeof documentStatuses)[number];

const supportQueues = ['approval', 'dispatch', 'incoming', 'waiting', 'open'] as const;

export class SupportDocumentQuery extends SupportScopeQuery {
  @IsOptional() @IsIn(documentStatuses) documentStatus?: SupportDocumentStatus;
  @IsOptional() @IsIn(['inbound', 'outbound']) direction?: 'inbound' | 'outbound';
  @IsOptional() @IsUUID() documentId?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsIn(supportQueues) queue?: (typeof supportQueues)[number];
}
export class StockCountInput extends TraceInput {
  @IsOptional() @IsUUID() positionId?: string;
  @Matches(QUANTITY) countedQuantity: string;
  @Matches(QUANTITY) expectedQuantity: string;
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
