import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
  IsISO8601,
} from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';

export class FeedbackInput {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  comment?: string;
}
export class InternalCostItem {
  @IsIn(['LABOR', 'TRAVEL']) type!: 'LABOR' | 'TRAVEL';
  @IsString() @Matches(/\S/) @MaxLength(200) description!: string;
  @IsInt() @Min(1) @Max(10000) quantity!: number;
  @IsString() @Matches(/^(0|[1-9]\d{0,10})$/) unitCost!: string;
}
export class CostRevisionInput {
  @IsInt() @Min(0) version!: number;
  @IsString() @Matches(/\S/) @MaxLength(1000) reason!: string;
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => InternalCostItem)
  items!: InternalCostItem[];
}
export class ServiceBusinessQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @IsUUID() equipmentId?: string;
  @IsOptional()
  @IsIn(['REPAIR', 'WARRANTY', 'INSPECTION', 'MAINTENANCE', 'incidents'])
  serviceType?: string;
  @IsOptional()
  @IsIn(['created', 'approved', 'internal', 'rating', 'feedback', 'number'])
  sort?: string;
  @IsOptional() @IsIn(['asc', 'desc']) direction?: string;
  @IsOptional()
  @IsIn(['rated', 'low', '1', '2', '3', '4', '5'])
  rating?: string;
  @IsOptional() @IsIn(['approved', 'recorded', 'missing']) cost?: string;
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;
  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;
}
