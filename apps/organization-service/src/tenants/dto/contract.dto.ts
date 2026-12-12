import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsIn, IsISO8601, IsOptional, IsUUID, Length, Matches, Min, Max } from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { trim } from '../../common/validation';

export const CONTRACT_FILTERS = ['UPCOMING', 'ACTIVE', 'EXPIRING', 'EXPIRED', 'TERMINATED'] as const;
export type ContractFilter = (typeof CONTRACT_FILTERS)[number];

export class ListContractsDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) endsFrom?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) endsTo?: string;
  @IsOptional() @Transform(trim) @Length(0, 100) q?: string;
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsIn(CONTRACT_FILTERS)
  status?: ContractFilter;
}

export class ContractTermsDto {
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value)
  @IsInt() @Min(0) @Max(1000000000) monthlyPrice?: number;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value)
  @IsInt() @Min(1) @Max(120) months?: number;
  @IsOptional() @Transform(({ value }) => typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value)
  @IsInt() @Min(0) @Max(10000) discountBps?: number;
  @IsOptional() @Transform(({ value }) => value === 'true' ? true : value === 'false' ? false : value)
  @IsBoolean() primary?: boolean;
  @Transform(trim) @Length(1, 150) platformRepresentative: string;
  @Transform(trim) @Length(1, 150) vendorRepresentative: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) signedOn: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) startsOn: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({ strict: true }) endsOn: string;
  @Transform(trim) @Length(1, 50) plan: string;
  @Transform(trim) @Length(1, 2000) scope: string;
  @IsOptional() @Transform(trim) @Length(1, 1000) limits?: string;
  @IsOptional() @Transform(trim) @Length(1, 1000) support?: string;
}

export class CreateContractDto extends ContractTermsDto {
  @Transform(trim) @Length(1, 100) number: string;
}

export class RenewContractDto extends ContractTermsDto {
  @Transform(trim) @Length(1, 1000) reason: string;
}

export class TerminateContractDto {
  @Transform(trim) @Length(1, 1000) reason: string;
}
