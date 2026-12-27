import type { PolicyCause } from '@pbl6/event-contracts';
import { PaginationQueryDto } from '@pbl6/service-kit';
import {
  ArrayMinSize,
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  Min,
  IsNumberString,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export const REQUEST_STATUSES = [
  'NEW',
  'REVIEWING',
  'AWAITING_INFO',
  'AWAITING_CUSTOMER_APPROVAL',
  'ACCEPTED',
  'PROCESSING',
  'RESOLVED',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
  'COST_REJECTED',
] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const REQUEST_TYPES = [
  'WARRANTY',
  'REPAIR',
  'INSPECTION',
] as const;
export type RequestType = (typeof REQUEST_TYPES)[number];

// Customer requests are for incidents and repairs. Periodic maintenance starts
// from a Maintenance Plan/Task and is never created as a Service Request.
export const CUSTOMER_REQUEST_TYPES = ['REPAIR'] as const satisfies readonly RequestType[];
export type CustomerRequestType = (typeof CUSTOMER_REQUEST_TYPES)[number];

export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;
export type RequestPriority = (typeof PRIORITIES)[number];

export const COMMENT_VISIBILITIES = ['INTERNAL', 'CUSTOMER'] as const;
export type CommentVisibility = (typeof COMMENT_VISIBILITIES)[number];

export class CreateServiceRequestDto {
  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsUUID()
  equipmentId!: string;

  @IsIn(CUSTOMER_REQUEST_TYPES)
  type!: CustomerRequestType;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: RequestPriority;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  description!: string;
}

export class ListServiceRequestsDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() siteId?: string;
  @IsOptional() @IsIn(['UNRESOLVED', 'PARTIALLY_RESOLVED']) followUp?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsIn(['true', 'false']) unallocated?: string;
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsString()
  status?: string;

  @IsOptional()
  @IsUUID()
  customerId?: string;

  @IsOptional()
  @IsUUID()
  equipmentId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  equipmentIds?: string;

  @IsOptional()
  @IsDateString()
  createdFrom?: string;

  @IsOptional()
  @IsDateString()
  createdTo?: string;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: RequestPriority;

  @IsOptional()
  @IsIn(['createdAt', '-createdAt', 'priority', '-priority'])
  sort: 'createdAt' | '-createdAt' | 'priority' | '-priority' = '-createdAt';
}

export class UpdateServiceRequestDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(10000)
  description?: string;

  @IsOptional()
  @IsIn(PRIORITIES)
  priority?: RequestPriority;
}

export class RequiredReasonDto {
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  reason!: string;
}

export class InfoResponseAnswerDto {
  @IsUUID()
  itemId!: string;

  @IsString()
  @IsOptional()
  @MinLength(1)
  @MaxLength(5000)
  answer?: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @IsUUID('4', { each: true })
  photoIds?: string[];
}

export class InfoRevisionDto {
  @IsUUID()
  revision!: string;
}

export class SubmitInfoResponseDto extends InfoRevisionDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => InfoResponseAnswerDto)
  answers!: InfoResponseAnswerDto[];
}

export class OptionalReasonDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

export class AddCommentDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  content!: string;

  @IsOptional()
  @IsIn(COMMENT_VISIBILITIES)
  visibility?: CommentVisibility;
}

export class CostEstimateItemDto {
  @IsIn(['LABOR', 'PART', 'TRAVEL', 'OTHER'])
  itemType!: 'LABOR' | 'PART' | 'TRAVEL' | 'OTHER';

  /**
   * Required for LABOR/TRAVEL/OTHER. Ignored on PART lines: the server writes
   * "SKU · name" from the Inventory catalogue (ADR 0029).
   */
  @IsOptional()
  @IsString()
  @MaxLength(255)
  description?: string;

  @IsNumberString({ no_symbols: false })
  @MinLength(1)
  quantity!: string;

  /**
   * Required for LABOR/TRAVEL/OTHER. Optional on PART lines, whose price is
   * always the catalogue standard price; when supplied it must equal it.
   */
  @IsOptional()
  @IsNumberString({ no_symbols: false })
  @MinLength(1)
  unitPrice?: string;

  /** Inventory Part id; required on PART lines, forbidden on other lines. */
  @IsOptional()
  @IsUUID()
  partId?: string;
}

export class CostEstimateInputDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(3)
  currency?: string;

  @IsOptional()
  @IsDateString({ strict: true })
  validUntil?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CostEstimateItemDto)
  items!: CostEstimateItemDto[];
}

export class WarrantyAssessmentDto {
  @IsInt() @Min(0) expectedVersion: number;
  @IsIn([
    'MANUFACTURING_DEFECT',
    'ACCIDENTAL_DAMAGE',
    'LIQUID_INGRESS',
    'MISUSE',
    'WEAR_AND_TEAR',
  ])
  cause: Exclude<PolicyCause, 'UNKNOWN'>;
  @IsIn(['COVERED', 'NOT_COVERED']) decision: 'COVERED' | 'NOT_COVERED';
  @IsString() @MinLength(1) @MaxLength(2000) reason: string;
}
