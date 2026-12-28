import {
  Equals,
  IsBoolean,
  IsIn,
  IsString,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { PaginationQueryDto } from '@pbl6/service-kit';
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
export class PublicQrSettingInput {
  @IsBoolean() enabled: boolean;
}
export class QrTrackingInput {
  @Matches(/^QR-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}$/) code: string;
}
export class PublicInquiryInput {
  @ValidateIf((_, v) => v !== undefined)
  @IsIn(['NEW', 'CONFIRM', 'DETAILS'])
  action?: 'NEW' | 'CONFIRM' | 'DETAILS';
  @ValidateIf((_, v) => v !== undefined)
  @IsString()
  @MaxLength(80)
  issueType?: string;
  @ValidateIf((_, v) => v !== undefined)
  @Matches(/^[a-f0-9-]{36}$/i)
  browserId?: string;
  @IsString() @MaxLength(600) formToken: string;
  @ValidateIf(
    (o) =>
      !['CONFIRM', 'DETAILS'].includes(o.action) || o.contactName !== undefined,
  )
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  contactName: string;
  @ValidateIf(
    (o) =>
      !['CONFIRM', 'DETAILS'].includes(o.action) ||
      o.contactPhone !== undefined,
  )
  @Transform(({ value }) =>
    typeof value === 'string' ? value.replace(/[ .()-]/g, '') : value,
  )
  @IsString()
  @Matches(/^(?:0|\+84)(?:[35789]\d{8}|2\d{9})$/)
  contactPhone: string;
  @ValidateIf((o) => o.action !== 'CONFIRM' || o.description !== undefined)
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(4000)
  description: string;
  @ValidateIf(
    (o) =>
      !['CONFIRM', 'DETAILS'].includes(o.action) ||
      !!o.contactName ||
      !!o.contactPhone,
  )
  @Equals(true)
  consent: boolean;
}
export class InquiryQuery extends PaginationQueryDto {
  @ValidateIf((_, value) => value !== undefined)
  @Matches(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i)
  siteId?: string;
  @ValidateIf((_, value) => value !== undefined)
  @IsIn([
    'NEW',
    'ACKNOWLEDGED',
    'REJECTED',
    'CLOSED_INTERNAL',
    'FORWARDING',
    'FORWARDED',
  ])
  status?: string;
}
export class InquiryDecision {
  @IsIn(['ACKNOWLEDGED', 'REJECTED', 'CLOSED_INTERNAL', 'FORWARD']) status:
    'ACKNOWLEDGED' | 'REJECTED' | 'CLOSED_INTERNAL' | 'FORWARD';
  @ValidateIf((o) => o.status === 'FORWARD')
  @IsIn(['LOW', 'NORMAL', 'HIGH', 'URGENT'])
  priority?: string;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(2000) note: string;
}
