import { IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class CreateCatalogItemDto {
  @IsString()
  @Matches(/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/)
  code: string;

  @IsString()
  @MinLength(1)
  @MaxLength(150)
  name: string;
}
