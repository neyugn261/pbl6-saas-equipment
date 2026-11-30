import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, IsOptional, Length, Matches } from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { trim } from '../../common/validation';

export const CONTRACT_FILTERS = ['UPCOMING', 'ACTIVE', 'EXPIRING', 'EXPIRED', 'TERMINATED'] as const;
export type ContractFilter = (typeof CONTRACT_FILTERS)[number];

export class ListContractsDto extends PaginationQueryDto {
  @IsOptional() @IsIn(CONTRACT_FILTERS)
  status?: ContractFilter;
}

export class ContractTermsDto {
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
