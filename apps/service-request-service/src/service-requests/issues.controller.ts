import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Header,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  CurrentUser,
  dataScope,
  RequirePermissions,
  SiteManagerAccess,
  type Principal,
} from '@pbl6/auth';
import { ISSUE_STATES } from '@pbl6/event-contracts';
import { PaginationQueryDto, ServiceHttpClient } from '@pbl6/service-kit';
import type {
  Prisma,
  CustomerIssueReport,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { ASSET_CLIENT, type AssetClient } from '../asset/asset-client';
import { ServiceRequestsService } from './service-requests.service';
import { IssuePhotos } from './issue-photos';
import { display, groups, issueEvent } from './issue-events';
import {
  REQUEST_TYPES,
  PRIORITIES,
  type RequestType,
  type RequestPriority,
} from './dto';

class Content {
  @IsString() @Matches(/\S/) @MaxLength(200) title!: string;
  @IsString() @Matches(/\S/) @MaxLength(10000) description!: string;
}
class Report extends Content {
  @IsUUID() equipmentId!: string;
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(3)
  @IsUUID('all', { each: true })
  photoIds?: string[];
}
class Close {
  @IsString() @Matches(/\S/) @MaxLength(2000) reviewNote!: string;
}
class Forward extends Content {
  @IsIn(REQUEST_TYPES) type!: RequestType;
  @IsOptional() @IsIn(PRIORITIES) priority?: RequestPriority;
  @IsOptional() @IsString() @MaxLength(2000) reviewNote?: string;
}
class Filters extends PaginationQueryDto {
  @IsOptional() @IsUUID() siteId?: string;
  @IsOptional()
  @IsIn(ISSUE_STATES)
  displayStatus?: (typeof ISSUE_STATES)[number];
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsDateString({ strict: true }) @MaxLength(10) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @MaxLength(10) to?: string;
}
// RESOLVED still awaits customer confirmation. Only CLOSED ends that handoff.
const openRequests = [...groups.FORWARDED, ...groups.PROCESSING, 'RESOLVED'];
function scope(p: Principal) {
  const { tenantId, customerId, customerSiteId } = dataScope(p);
  if (!customerId) throw new ForbiddenException();
  return {
    tenantId,
    customerId,
    ...(customerSiteId ? {
      customerSiteId,
      AND: [{ OR: [
        { reportedBy: p.userId },
        { status: 'PENDING' },
        { status: 'FORWARDED', request: { status: { in: openRequests } } },
      ] }],
    } : {}),
  };
}
function mine(p: Principal) {
  const { tenantId, customerId, customerSiteId } = scope(p);
  if (!customerSiteId) throw new ForbiddenException();
  return { tenantId, customerId, customerSiteId, reportedBy: p.userId };
}
const include = {
  request: { select: { status: true, requestNo: true } },
  photos: { select: { id: true, mime: true } },
} as const;
function present(
  p: Principal,
  row: CustomerIssueReport & {
    request: { status: string; requestNo: string } | null;
  },
) {
  const { request, serviceRequestId, ...rest } = row;
  return {
    ...rest,
    displayStatus: display(row.status, request?.status),
    awaitingConfirmation: request?.status === 'RESOLVED',
    ...(!p.customerSiteId
      ? { serviceRequestId, requestNo: request?.requestNo }
      : {}),
  };
}
@Controller('issue-reports')
export class IssuesController {
  constructor(
    private db: PrismaService,
    private requests: ServiceRequestsService,
    private photos: IssuePhotos,
    @Inject(ASSET_CLIENT) private assets: AssetClient,
  ) {}
  @Post('attachments')
  @RequirePermissions('issue_report:create')
  @SiteManagerAccess('issue_report:create')
  @UseInterceptors(
    FileInterceptor('file', { limits: { files: 1, fileSize: 5242880 } }),
  )
  upload(
    @CurrentUser() p: Principal,
    @UploadedFile() file: { buffer: Buffer; mimetype: string },
  ) {
    return this.photos.upload(mine(p), file);
  }
  @SiteManagerAccess('equipment:read_site')
  @RequirePermissions('equipment:read_site')
  @Get('site-equipment/:id')
  async results(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId, customerId, customerSiteId } = mine(p);
    const asset = await this.assets.getEquipment(id, p.accessToken);
    if (asset?.id !== id || asset.customerId !== customerId || asset.customerSiteId !== customerSiteId)
      throw new NotFoundException();
    return this.db.serviceRequest.findMany({
      where: { tenantId, customerId, equipmentId: id, status: { in: ['RESOLVED', 'CLOSED'] },
        issues: { some: { tenantId, customerId, customerSiteId, equipmentId: id } }, resolvedAt: { not: null } },
      select: { resolutionResult: true, resolutionSummary: true, resolvedAt: true },
      orderBy: { resolvedAt: 'desc' },
    });
  }

  @Get(':id/attachments/:fileId')
  @SiteManagerAccess('issue_report:read_self')
  @RequirePermissions('issue_report:review')
  @Header('Cache-Control', 'no-store')
  async photo(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const { tenantId, customerId, customerSiteId } = dataScope(p);
    const file = await this.db.issuePhoto.findFirst({
      where: { tenantId, customerId: customerId!, customerSiteId, reportId: id, id: fileId, report: scope(p) },
    });
    if (!file) throw new NotFoundException();
    return this.photos.download(fileId, file.mime);
  }
  @Post()
  @SiteManagerAccess('issue_report:create')
  @RequirePermissions('issue_report:create')
  async create(@CurrentUser() p: Principal, @Body() input: Report) {
    const owner = mine(p);
    const asset = await this.assets.getEquipment(
      input.equipmentId,
      p.accessToken,
    );
    if (
      !asset ||
      asset.id !== input.equipmentId ||
      asset.customerSiteId !== owner.customerSiteId ||
      asset.customerId !== owner.customerId
    )
      throw new NotFoundException();
    if (asset.status === 'RETIRED') throw new ConflictException();
    const actor = await new ServiceHttpClient({
      name: 'organization-service',
      baseUrl: process.env.ORGANIZATION_SERVICE_URL!,
    }).get<{ fullName: string; customerSite: { name: string } }>(
      '/internal/my/site-assignment',
      { accessToken: p.accessToken },
    );
    return this.db.$transaction(async (tx) => {
      const [seq] = await tx.$queryRawUnsafe<{ last_value: bigint }[]>(
        "INSERT INTO document_sequences(tenant_id,sequence_key,last_value) VALUES ($1::uuid,'BL',1) ON CONFLICT(tenant_id,sequence_key) DO UPDATE SET last_value=document_sequences.last_value+1 RETURNING last_value",
        owner.tenantId,
      );
      const row = await tx.customerIssueReport.create({
        data: {
          ...owner,
          equipmentId: asset.id,
          reportCode: 'BL-' + String(seq.last_value).padStart(4, '0'),
          equipmentName: asset.equipmentName || asset.assetCode,
          reporterName: actor.fullName,
          siteName: actor.customerSite.name,
          title: input.title.trim(),
          description: input.description.trim(),
        },
      });
      if (input.photoIds?.length) {
        const linked = await tx.issuePhoto.updateMany({
          where: {
            ...owner,
            id: { in: input.photoIds },
            reportId: null,
            expiresAt: { gt: new Date() },
          },
          data: { reportId: row.id },
        });
        if (linked.count !== input.photoIds.length)
          throw new BadRequestException('Ảnh không hợp lệ hoặc đã hết hạn.');
      }
      await issueEvent(tx, row, 'PENDING');
      return { ...row, displayStatus: 'PENDING' };
    });
  }
  @Get('summary')
  @RequirePermissions('issue_report:review')
  @SiteManagerAccess('issue_report:read_self')
  async summary(@CurrentUser() p: Principal) {
    const where = scope(p);
    const [pending, processing] = await this.db.$transaction([
      this.db.customerIssueReport.count({
        where: { ...where, status: 'PENDING' },
      }),
      this.db.customerIssueReport.count({
        where: { ...where, request: { status: { in: openRequests } } },
      }),
    ]);
    return { pending, processing };
  }
  @Get()
  @RequirePermissions('issue_report:review')
  @SiteManagerAccess('issue_report:read_self')
  async list(@CurrentUser() p: Principal, @Query() f: Filters) {
    if (f.siteId && p.customerSiteId && f.siteId !== p.customerSiteId)
      throw new NotFoundException();
    const where: Prisma.CustomerIssueReportWhereInput = scope(p);
    if (f.siteId) where.customerSiteId = f.siteId;
    const query = f.q?.trim();
    if (query) {
      const equipmentIds = await this.assets.searchEquipmentIds(query, p.accessToken);
      where.OR = [
        { equipmentName: { contains: query.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
        { equipmentId: { in: equipmentIds } },
      ];
    }
    const st = f.displayStatus;
    if (st === 'PENDING' || st === 'CLOSED_INTERNAL') where.status = st;
    else if (st) where.request = { status: { in: groups[st] } };
    if (f.from && f.to && f.from > f.to) throw new BadRequestException();
    where.createdAt = {
      gte: f.from ? new Date(f.from + 'T00:00:00+07:00') : undefined,
      lt: f.to
        ? new Date(Date.parse(f.to + 'T00:00:00+07:00') + 86400000)
        : undefined,
    };
    const { page, pageSize } = f;
    const [rows, total] = await this.db.$transaction([
      this.db.customerIssueReport.findMany({
        where,
        include,
        take: pageSize,
        skip: (page - 1) * pageSize,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.db.customerIssueReport.count({ where }),
    ]);
    return { items: rows.map((row) => present(p, row)), page, pageSize, total };
  }
  @Get(':id')
  @RequirePermissions('issue_report:review')
  @SiteManagerAccess('issue_report:read_self')
  async detail(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const row = await this.db.customerIssueReport.findFirst({
      where: { ...scope(p), id },
      include,
    });
    if (!row) throw new NotFoundException();
    return present(p, row);
  }
  @Post(':id/close')
  @RequirePermissions('issue_report:review')
  close(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: Close,
  ) {
    return this.review(p, id, input);
  }
  @Post(':id/forward')
  @RequirePermissions('issue_report:review', 'service_request:create')
  async forward(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: Forward,
  ) {
    const row = await this.detail(p, id);
    if (row.serviceRequestId) return row;
    if (row.status !== 'PENDING') throw new ConflictException();
    const insert = await this.requests.prepareCreation(
      p,
      {
        equipmentId: row.equipmentId,
        title: input.title.trim(),
        description: input.description.trim(),
        priority: input.priority,
        type: input.type,
      },
      row.customerSiteId,
    );
    return this.review(p, id, input, insert);
  }
  private async review(
    p: Principal,
    id: string,
    input: Close | Forward,
    insert?: Awaited<ReturnType<ServiceRequestsService['prepareCreation']>>,
  ) {
    const where = { ...scope(p), id };
    await this.db.$transaction(async (tx) => {
      await tx.$queryRawUnsafe(
        'SELECT id FROM customer_issue_reports WHERE id=$1::uuid AND tenant_id=$2::uuid AND customer_id=$3::uuid FOR UPDATE',
        id,
        where.tenantId,
        where.customerId,
      );
      const row = await tx.customerIssueReport.findFirst({ where });
      if (!row) throw new NotFoundException();
      if (insert && row.serviceRequestId) return;
      if (row.status !== 'PENDING') throw new ConflictException();
      const sr = await insert?.(tx);
      const status = sr ? 'FORWARDED' : 'CLOSED_INTERNAL';
      const updated = await tx.customerIssueReport.update({
        where: { id },
        data: {
          reviewedBy: p.userId,
          reviewedAt: new Date(),
          reviewNote: input.reviewNote?.trim(),
          revision: { increment: 1 },
          serviceRequestId: sr?.id,
          status,
        },
      });
      await issueEvent(tx, updated, status);
    });
    return this.detail(p, id);
  }
}
