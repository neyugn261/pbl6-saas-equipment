import { Transform } from 'class-transformer';
import {
  IsIn,
  IsEmail,
  IsOptional,
  IsString,
  Length,
  Matches,
  MaxLength,
  IsUUID,
} from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { IfPresent, trim } from '../../common/validation';

export const TENANT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

class TenantProfileDto {
  @IsOptional() @Transform(trim) @Length(1, 200)
  legalName?: string | null;

  @IsOptional() @Transform(trim) @Length(1, 30)
  taxCode?: string | null;

  @IsOptional() @Transform(trim) @Length(1, 500)
  address?: string | null;

  @IsOptional() @Transform(trim) @IsEmail() @MaxLength(255)
  email?: string | null;

  @IsOptional() @Transform(trim) @Length(1, 30)
  phone?: string | null;

  @IsOptional() @Transform(trim) @Length(1, 150)
  contactName?: string | null;
}

export class CreateTenantDto extends TenantProfileDto {
  /** Used at login (`tenantCode`); cannot change later. */
  @Transform(trim)
  @Matches(/^[A-Z0-9][A-Z0-9-]{1,49}$/, {
    message: 'code must be 2-50 uppercase letters, digits or dashes',
  })
  code: string;

  @Transform(trim)
  @IsString()
  @Length(1, 200)
  name: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 50)
  plan?: string;
}

export class UpdateTenantDto extends TenantProfileDto {
  @IfPresent()
  @Transform(trim)
  @IsString()
  @Length(1, 200)
  name?: string;

  @IfPresent()
  @Transform(trim)
  @IsString()
  @Length(1, 50)
  plan?: string;
}

export class ChangeTenantStatusDto {
  @IsIn(TENANT_STATUSES)
  status: TenantStatus;

  @Transform(trim)
  @IsString()
  @Length(1, 1000)
  reason: string;
}

export class ListTenantsQueryDto extends PaginationQueryDto {
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @IsIn(['ACTIVE', 'NONE', 'EXPIRING']) contractState?: string;
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsIn(TENANT_STATUSES)
  status?: TenantStatus;
}
