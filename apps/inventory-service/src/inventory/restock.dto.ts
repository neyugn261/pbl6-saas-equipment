import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
  IsObject,
} from 'class-validator';
import { PartInput, QUANTITY } from './dto';
const provided = (_: unknown, v: unknown) => v !== undefined;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
class DraftLine {
  @ValidateIf(provided) @IsUUID() partId?: string;
  @ValidateIf(provided)
  @IsObject()
  @ValidateNested()
  @Type(() => PartInput)
  part?: PartInput;
  @Matches(QUANTITY) quantity: string;
}
export class Draft {
  @ValidateIf(provided) @IsUUID() id?: string;
  @ValidateIf(provided) @IsInt() @Min(1) version?: number;
  @Transform(trim) @IsString() @MinLength(1) @MaxLength(1000) reason: string;
  @ValidateIf(provided)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  neededOn?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @Type(() => DraftLine)
  @ValidateNested({ each: true })
  lines: DraftLine[];
}
class Decision {
  @IsUUID() id: string;
  @Matches(QUANTITY) quantity: string;
  @ValidateIf(provided)
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}
export class RestockAction {
  @IsInt() @Min(1) version: number;
  @IsIn([
    'submit',
    'withdraw',
    'cancel',
    'approve',
    'reject',
    'return',
    'complete',
  ])
  action: string;
  @ValidateIf(provided)
  @IsArray()
  @ArrayMaxSize(100)
  @Type(() => Decision)
  @ValidateNested({ each: true })
  decisions?: Decision[];
  @ValidateIf(provided)
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}
