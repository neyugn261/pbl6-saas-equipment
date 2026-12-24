import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  Length,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class LoginDto {
  @Transform(trim)
  @IsEmail()
  @MaxLength(255)
  email: string;

  @IsString()
  @Length(1, 128)
  password: string;

  /** Required only by older enterprise clients. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(1, 50)
  tenantCode?: string;

  @IsOptional()
  @IsIn(['business'])
  scope?: 'business';
}
