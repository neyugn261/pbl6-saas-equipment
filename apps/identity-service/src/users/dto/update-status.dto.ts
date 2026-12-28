import { IsEnum, IsString, IsOptional, MaxLength } from 'class-validator';

export class UpdateStatusDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
  @IsEnum(['ACTIVE', 'SUSPENDED'])
  status!: 'ACTIVE' | 'SUSPENDED';
}
