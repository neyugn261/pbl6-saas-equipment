import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class NewPasswordDto {
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z0-9])/, {
    message:
      'password must contain uppercase, lowercase, digit and special character',
  })
  newPassword!: string;
}

export class ChangePasswordDto extends NewPasswordDto {
  @IsString()
  @Length(1, 128)
  currentPassword!: string;
}

export class ForgotPasswordDto {
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsEmail()
  @MaxLength(255)
  email!: string;

  /** Accepted for compatibility with earlier clients. */
  @IsOptional()
  @IsString()
  @Length(1, 50)
  tenantCode?: string;

  /** Accepted for compatibility with earlier clients. */
  @IsOptional()
  @IsIn(['PLATFORM'])
  scope?: 'PLATFORM';
}

class PasswordChallengeDto extends NewPasswordDto {
  @IsUUID()
  challengeId!: string;
}

export class ResetPasswordDto extends PasswordChallengeDto {
  @IsString()
  @Matches(/^\d{6}$/)
  otp!: string;
}

export class ResetReissuedPasswordDto extends PasswordChallengeDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{24}$/)
  temporaryPassword!: string;
}
