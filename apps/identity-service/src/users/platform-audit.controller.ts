import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { AllowUserTypes, RequirePermissions } from '@pbl6/auth';
import { Type } from 'class-transformer';
import { IsISO8601, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, Min } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
class AuditQuery {
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  @IsOptional() @Matches(/^[A-Z_]{1,80}$/) action?: string;
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
  @IsOptional() @IsISO8601({ strict: true }) asOf?: string;
  @IsOptional() @IsString() @Length(1, 2000) cursor?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) pageSize?: number;
}
@Controller('platform/audit-logs')
@AllowUserTypes('PLATFORM_STAFF')
@RequirePermissions('tenant:read')
export class PlatformAuditController {
  constructor(private readonly db: PrismaService) {}
  @Get()
  async read(@Query() query: AuditQuery) {
    const filter = JSON.stringify({ tenantId: query.tenantId, actorId: query.actorId, action: query.action, from: query.from, to: query.to });
    let c: { at: string; id: string; asOf: string; filter: string; source: string } | undefined;
    if (query.cursor) {
      try {
        c = JSON.parse(Buffer.from(query.cursor, 'base64url').toString());
        if (!c || c.filter !== filter || !/^[0-9a-f-]{36}$/i.test(c.id) || !['identity', 'organization'].includes(c.source) ||
          !Number.isFinite(Date.parse(c.at)) || !Number.isFinite(Date.parse(c.asOf))) throw new Error();
      } catch { throw new BadRequestException({ code: 'INVALID_CURSOR', message: 'Reset audit filters' }); }
    }
    const asOf = c?.asOf ?? query.asOf ?? new Date().toISOString(), take = query.pageSize ?? 20;
    const where: Prisma.PlatformAuditWhereInput = { tenantId: query.tenantId, actorId: query.actorId, action: query.action,
      occurredAt: { lte: new Date(Math.min(Date.parse(asOf), query.to ? Date.parse(query.to) : Infinity)), ...(query.from ? { gte: new Date(query.from) } : {}) },
      ...(c ? { AND: [{ OR: [{ occurredAt: { lt: new Date(c.at) } },
        ...(c.source === 'organization' ? [{ occurredAt: new Date(c.at) }] : [{ occurredAt: new Date(c.at), id: { lt: c.id } }]),
      ] }] } : {}) };
    const rows = await this.db.platformAudit.findMany({ where, orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }], take: take + 1 });
    return { items: rows.map(r => ({ ...r, source: 'identity' })), asOf };
  }
}
