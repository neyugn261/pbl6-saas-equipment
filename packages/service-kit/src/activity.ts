import { BadRequestException } from '@nestjs/common';
import { IsDateString, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationQueryDto } from './pagination';

export class ActivityWindow extends PaginationQueryDto {
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
  @IsOptional() @IsUUID() actorId?: string;
  @IsOptional() @IsDateString() asOf?: string;
}
export function activityWindow(q: ActivityWindow) {
  const gte = new Date(q.from + 'T00:00:00+07:00'),
    end = new Date(q.to + 'T00:00:00+07:00').getTime() + 86400000;
  if (end <= +gte || end - +gte > 93 * 86400000)
    throw new BadRequestException('Chọn khoảng thời gian từ 1 đến 93 ngày.');
  return {
    gte,
    lt: new Date(
      Math.min(end, q.asOf ? Date.parse(q.asOf) : Date.now(), Date.now()),
    ),
  };
}
export function auditFields(v: unknown, allowed: string[]) {
  return Object.fromEntries(
    Object.entries(v ?? {}).filter(
      ([k, val]) =>
        allowed.includes(k) &&
        (val === null || ['string', 'boolean', 'number'].includes(typeof val)),
    ),
  );
}
