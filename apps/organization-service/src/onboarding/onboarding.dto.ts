import { Type, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsEmail,
  IsIn,
  IsInt,
  IsISO8601,
  IsOptional,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { trim } from '../common/validation';
import { CreateContractDto } from '../tenants/dto/contract.dto';
export class ApplicantDto {
  @Transform(trim) @Length(1, 200) legalName: string;
  @IsOptional() @Transform(trim) @Length(1, 200) displayName?: string;
  @Transform(trim)
  @Matches(/^(?=(?:[^A-Za-z0-9]*[A-Za-z0-9]){5})[A-Za-z0-9-]{5,30}$/)
  taxCode: string;
  @Transform(trim) @Length(1, 500) address: string;
  @IsOptional() @Transform(trim) @Length(0, 150) industry?: string;
  @IsOptional()
  @Transform(trim)
  @IsEmail()
  @Length(1, 254)
  companyEmail?: string;
  @IsOptional()
  @Transform(trim)
  @Matches(/^\+?[\d ()-]{7,30}$/)
  companyPhone?: string;
  @Transform(trim) @Length(1, 150) contactName: string;
  @IsOptional() @Transform(trim) @Length(0, 150) contactPosition?: string;
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @Length(1, 254)
  email: string;
  @Transform(trim) @Matches(/^\+?[\d ()-]{7,30}$/) phone: string;
  @Transform(trim) @Length(1, 150) adminName: string;
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsEmail()
  @Length(1, 254)
  adminEmail: string;
  @IsOptional() @IsUUID() interestedPlanId?: string;
  @IsOptional() @IsInt() @Min(0) @Max(1000000000) estimatedEquipment?: number;
  @IsOptional() @IsInt() @Min(0) @Max(1000000) estimatedUsers?: number;
  @IsOptional() @IsInt() @Min(0) @Max(100000) estimatedBranches?: number;
  @IsOptional() @Transform(trim) @Length(0, 2000) needs?: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  plannedStart?: string;
}
export class PublicRequestDto extends ApplicantDto {
  @Matches(/^(?:\d{10}|\d{10}-?\d{3})$/)
  declare taxCode: string;
  @Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/[ ()-]/g, '') : value)
  @Matches(/^(?:0\d{9,10}|\+[1-9]\d{7,14})$/)
  declare phone: string;
  @IsOptional()
  @Transform(({ value }) => typeof value === 'string' ? value.trim().replace(/[ ()-]/g, '') : value)
  @Matches(/^(?:0\d{9,10}|\+[1-9]\d{7,14})$/)
  declare companyPhone?: string;
  @IsBoolean() @IsIn([true]) consent: boolean;
  @IsOptional() @Length(0, 0) website?: string;
}
export class RequestQueryDto extends PaginationQueryDto {
  @IsOptional() @Transform(trim) @Length(0, 100) q?: string;
  @IsOptional()
  @IsIn(['PENDING', 'PROCESSING', 'APPROVED', 'REJECTED'])
  status?: string;
  @IsOptional() @IsUUID() planId?: string;
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
}
export class ReviewRequestDto {
  @IsInt() @Min(1) version: number;
  @IsDefined()
  @ValidateNested()
  @Type(() => ApplicantDto)
  verified: ApplicantDto;
  @IsOptional() @Transform(trim) @Length(0, 2000) notes?: string;
}
export class RejectRequestDto {
  @IsInt() @Min(1) version: number;
  @Transform(trim) @Length(1, 1000) reason: string;
}
export class ApproveRequestDto extends ReviewRequestDto {
  @IsOptional() @Length(1, 200) attachmentName?: string;
  @IsOptional() @Length(1, 2800000) attachmentBase64?: string;
  @Matches(/^[A-Z0-9][A-Z0-9-]{1,49}$/) tenantCode: string;
  @IsBoolean() @IsIn([true]) informationVerified: boolean;
  @IsBoolean() @IsIn([true]) agreementConfirmed: boolean;
  @IsInt() @Min(1) planVersion: number;
  @IsDefined()
  @ValidateNested()
  @Type(() => CreateContractDto)
  contract: CreateContractDto;
}
