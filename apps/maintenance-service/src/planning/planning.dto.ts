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
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import type { ChecklistItem } from '@pbl6/event-contracts';
import type { FrequencyUnit } from '../common/calendar';

export const PLANNING_STATES = [
  'NO_PACKAGE',
  'MISSING_COMMITMENT',
  'WAITING_PLANNING',
  'PREPARED',
  'ACTIVE',
  'INACTIVE',
  'ALL',
] as const;
export type PlanningState = (typeof PLANNING_STATES)[number];

export class PlanningQueueQueryDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() branchId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() customerSiteId?: string;
  @IsOptional() @IsUUID() modelId?: string;
  @IsOptional() @IsIn(PLANNING_STATES) planningState?: PlanningState;
  @IsOptional()
  @IsIn(['EXPECTED', 'WAITING_RECIPIENT', 'WAITING_HANDOVER', 'COMPLETED'])
  handoverPhase?: string;
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsString() @MaxLength(100) batchCode?: string;
  @IsOptional() @IsString() @MaxLength(64) batchGroupKey?: string;
}

export class PlanningTargetItemDto {
  @IsUUID() equipmentId: string;
  @IsOptional() @IsUUID() registrationId?: string;
}
export class ImportedPackagePlanningDto {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(2000) @IsUUID(undefined, { each: true }) equipmentIds: string[];
  @IsOptional() @IsUUID() branchId?: string;
}

const isRecurring = (o: PlanningScheduleDto) => !o.useImportedSchedule && o.scheduleMode === 'RECURRING';
const isFixedDates = (o: PlanningScheduleDto) =>
  !o.useImportedSchedule && o.scheduleMode === 'FIXED_DATES';

export class PlanningScheduleDto {
  @IsOptional() @IsBoolean() useImportedSchedule?: boolean;
  @IsOptional() @IsString() @MaxLength(64) batchGroupKey?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => PlanningTargetItemDto)
  items: PlanningTargetItemDto[];

  @IsUUID() branchId: string;

  @IsIn(['MODEL_POLICY', 'CUSTOM_COMMITMENT'])
  sourceMode: 'MODEL_POLICY' | 'CUSTOM_COMMITMENT';

  @IsOptional() @IsUUID() modelPolicyRevisionId?: string;

  @IsIn(['RECURRING', 'FIXED_DATES'])
  scheduleMode: 'RECURRING' | 'FIXED_DATES';

  @IsString() @MinLength(1) @MaxLength(200) name: string;

  @IsOptional() @IsString() @MaxLength(10000) description?: string | null;

  @ValidateIf(isRecurring)
  @IsIn(['DAY', 'WEEK', 'MONTH', 'YEAR'])
  frequencyUnit?: FrequencyUnit;

  @ValidateIf(isRecurring)
  @IsInt()
  @Min(1)
  @Max(10000)
  frequencyValue?: number;

  @ValidateIf(isRecurring)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  firstDueDate?: string;

  @IsOptional()
  @IsIn(['UNLIMITED', 'YEARS', 'WARRANTY_END'])
  termMode?: 'UNLIMITED' | 'YEARS' | 'WARRANTY_END';

  @ValidateIf((o) => o.termMode === 'YEARS')
  @IsInt()
  @Min(1)
  @Max(100)
  termYears?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2000)
  maxOccurrences?: number;

  @ValidateIf(isFixedDates)
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true })
  fixedDates?: string[];

  @IsArray()
  checklist: ChecklistItem[];
}
