import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class ListEquipmentCatalogQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;

  @IsOptional()
  @IsUUID()
  manufacturerId?: string;
}
