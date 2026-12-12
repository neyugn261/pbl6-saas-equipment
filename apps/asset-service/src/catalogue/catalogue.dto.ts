import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { WorkbookModelInput } from '../registrations/bulk.dto';
export class CatalogueRowDto extends WorkbookModelInput {
  @IsString() @Matches(/\S/) @MaxLength(100) policyCode: string;
  @IsString() @Matches(/\S/) @MaxLength(50) policyVersion: string;
  @IsObject() warranty: Record<string, string>;
}
export class CatalogueImportDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => CatalogueRowDto)
  rows: CatalogueRowDto[];
}
export class CatalogueResolveRowDto extends WorkbookModelInput {
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  purchaseDate?: string;
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsISO8601({ strict: true })
  handoverDate?: string;
  @IsInt() @Min(2) sourceRow: number;
  @IsString() @Matches(/\S/) @MaxLength(150) serialNumber: string;
  @IsOptional() @IsString() @MaxLength(100) maintenancePackageCode?: string;
  @IsOptional()
  @IsString()
  @Matches(/^\d+$/)
  maintenancePackageRevision?: string;
}
export class CatalogueResolveDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(2000)
  // Resolution is read-only: validate each row in the service so one malformed
  // device does not hide the diagnostics for the rest of the workbook.
  @IsObject({ each: true })
  rows: CatalogueResolveRowDto[];
}
