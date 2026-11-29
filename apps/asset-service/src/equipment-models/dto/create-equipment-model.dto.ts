import { IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class CreateEquipmentModelDto {
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  manufacturer: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/)
  manufacturerCode?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  modelCode: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  name: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(100)
  category?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/)
  categoryCode?: string;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  description?: string;
}
