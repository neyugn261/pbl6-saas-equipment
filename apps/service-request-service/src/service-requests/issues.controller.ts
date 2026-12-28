import { isUUID } from 'class-validator';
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
import type { Prisma, CustomerIssueReport } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { ASSET_CLIENT, type AssetClient } from '../asset/asset-client';
import { ServiceRequestsService } from './service-requests.service';
import { IssuePhotos } from './issue-photos';
import { display, groups, issueEvent } from './issue-events';
import { CUSTOMER_REQUEST_TYPES, PRIORITIES, type CustomerRequestType, type RequestPriority } from './dto';

class Content {
  @IsString() @Matches(/\S/) @MaxLength(200) title!: string;
  @IsString() @Matches(/\S/) @MaxLength(10000) description!: string;
}
class Report extends Content {
  @IsOptional() @Matches(/^[A-Za-z0-9_-]{22,255}$/) qrToken?: string;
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
class Triage extends Close {
  @IsIn(['CLOSED', 'REJECTED']) decision!: 'CLOSED' | 'REJECTED';
}
export class Forward extends Content {
  @IsIn(CUSTOMER_REQUEST_TYPES) type!: CustomerRequestType;
  @IsOptional() @IsIn(PRIORITIES) priority?: RequestPriority;
  @IsOptional() @IsString() @MaxLength(2000) reviewNote?: string;
}
// RESOLVED and CLOSED share an event state but have distinct inbox labels.
const issueFilters = [...ISSUE_STATES, 'AWAITING_CONFIRMATION', 'ACTION_REQUIRED'] as const;
class Filters extends PaginationQueryDto {
  @IsOptional() @IsUUID() siteId?: string;
  @IsOptional()
  @IsIn(issueFilters)
  displayStatus?: (typeof issueFilters)[number];
  @IsOptional() @IsString() @MaxLength(200) q?: string;
  @IsOptional() @IsDateString({ strict: true }) @MaxLength(10) from?: string;
  @IsOptional() @IsDateString({ strict: true }) @MaxLength(10) to?: string;
}
// RESOLVED still awaits customer confirmation. Only CLOSED ends that handoff.
const openRequests = [...groups.FORWARDED, ...groups.PROCESSING, 'RESOLVED'];
function scope(p: Principal) {
  const { tenantId, customerId, customerSiteId } = dataScope(p);
  if (!customerId) throw new ForbiddenException();
  if (customerSiteId) return { tenantId, customerId, customerSiteId };
  if (!p.roles.includes('CUSTOMER_ADMIN')) throw new ForbiddenException();
  return { tenantId, customerId, customerSiteId: undefined };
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
    displayStatus: display(row.status, request?.status, row.siteReview),
    awaitingConfirmation: request?.status === 'RESOLVED',
    ...(!p.roles.includes('CUSTOMER_USER')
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
  private async readScope(p: Principal): Promise<Prisma.CustomerIssueReportWhereInput> {
    if (!p.roles.includes('CUSTOMER_USER')) {
      const base = scope(p);
      if (!base.customerSiteId) return base;
      return {
        ...base,
        AND: [
          {
            OR: [
              { reportedBy: p.userId },
              { siteReviewedBy: p.userId },
              { reviewedBy: p.userId },
              { status: 'PENDING' },
              { status: 'FORWARDED', request: { status: { in: openRequests } } },
            ],
          },
        ],
      };
    }
    const { tenantId, customerId } = dataScope(p);
    const actor = await new ServiceHttpClient({
      name: 'organization-service',
      baseUrl: process.env.ORGANIZATION_SERVICE_URL!,
    }).get<{
      userId: string;
      tenantId: string;
      customerId: string;
      sites: { customerSiteId: string; status: string }[];
    }>('/site-members/self', { accessToken: p.accessToken });
    if (
      !customerId ||
      actor.userId !== p.userId ||
      actor.tenantId !== tenantId ||
      actor.customerId !== customerId
    )
      throw new ForbiddenException();
    return {
      tenantId,
      customerId,
      reportedBy: p.userId,
      customerSiteId: {
        in: actor.sites.filter((s) => s.status === 'ACTIVE').map((s) => s.customerSiteId),
      },
    };
  }
  private async scan(p: Principal, token?: string) {
    if (!token || !/^[A-Za-z0-9_-]{22,255}$/.test(token)) throw new ForbiddenException();
    const asset = await new ServiceHttpClient({
      name: 'asset-service',
      baseUrl: process.env.ASSET_SERVICE_URL!,
    }).get<{
      hasManager: boolean;
      membership: string;
      customerId: string;
      customerSiteId: string;
      id: string;
      siteName: string;
      fullName: string;
      equipmentName: string;
      assetCode: string;
      status: string;
    }>('/qr/member/' + token, { accessToken: p.accessToken });
    if (asset.membership !== 'ACTIVE' || !asset.customerSiteId || asset.customerId !== p.customerId)
      throw new ForbiddenException();
    return asset;
  }
  @Post('attachments')
  @RequirePermissions('issue_report:create')
  @SiteManagerAccess('issue_report:create')
  @UseInterceptors(FileInterceptor('file', { limits: { files: 1, fileSize: 5242880 } }))
  async upload(
    @CurrentUser() p: Principal,
    @Body('qrToken') token: string,
    @Body('equipmentId') equipmentId: string,
    @UploadedFile() file: { buffer: Buffer; mimetype: string },
  ) {
    if (p.roles.includes('CUSTOMER_USER')) {
      const asset = await this.scan(p, token);
      return this.photos.upload(
        {
          tenantId: dataScope(p).tenantId,
          customerId: asset.customerId,
          customerSiteId: asset.customerSiteId,
          reportedBy: p.userId,
        },
        file,
      );
    }
    if (p.roles.includes('CUSTOMER_ADMIN')) {
      if (!isUUID(equipmentId)) throw new BadRequestException();
      const asset = await this.assets.getEquipment(equipmentId, p.accessToken);
      const { tenantId, customerId } = scope(p);
      if (!asset || asset.id !== equipmentId || asset.customerId !== customerId) throw new NotFoundException();
      return this.photos.upload({ tenantId, customerId, customerSiteId: asset.customerSiteId, reportedBy: p.userId }, file);
    }
    return this.photos.upload(mine(p), file);
  }
  @SiteManagerAccess('equipment:read_site')
  @RequirePermissions('equipment:read_site')
  @Get('site-equipment/:id')
  async results(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const { tenantId, customerId, customerSiteId } = mine(p);
    const asset = await this.assets.getEquipment(id, p.accessToken);
    if (
      asset?.id !== id ||
      asset.customerId !== customerId ||
      asset.customerSiteId !== customerSiteId
    )
      throw new NotFoundException();
    return this.db.serviceRequest.findMany({
      where: {
        tenantId,
        customerId,
        equipmentId: id,
        status: { in: ['RESOLVED', 'CLOSED'] },
        issues: { some: { tenantId, customerId, customerSiteId, equipmentId: id } },
        resolvedAt: { not: null },
      },
      select: { resolutionResult: true, resolutionSummary: true, resolvedAt: true },
      orderBy: { resolvedAt: 'desc' },
    });
  }

  @Get(':id/attachments/:fileId')
  @SiteManagerAccess('issue_report:read_self')
  @RequirePermissions('issue_report:read_self')
  @Header('Cache-Control', 'no-store')
  async photo(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
  ) {
    const { tenantId, customerId, customerSiteId } = dataScope(p);
    const file = await this.db.issuePhoto.findFirst({
      where: {
        tenantId,
        customerId: customerId!,
        customerSiteId,
        reportId: id,
        id: fileId,
        report: await this.readScope(p),
      },
    });
    if (!file) throw new NotFoundException();
    return this.photos.download(fileId, file.mime);
  }
  @Post()
  @SiteManagerAccess('issue_report:create')
  @RequirePermissions('issue_report:create')
  async create(@CurrentUser() p: Principal, @Body() input: Report) {
    const member = p.roles.includes('CUSTOMER_USER');
    const scanned = member ? await this.scan(p, input.qrToken) : null;
    const asset = scanned ?? (await this.assets.getEquipment(input.equipmentId, p.accessToken));
    const { tenantId, customerId, customerSiteId } = dataScope(p);
    if (
      !asset ||
      !customerId ||
      asset.customerId !== customerId ||
      asset.id !== input.equipmentId ||
      !asset.customerSiteId ||
      (customerSiteId && customerSiteId !== asset.customerSiteId)
    )
      throw new NotFoundException();
    const owner = {
      tenantId,
      customerId,
      customerSiteId: asset.customerSiteId,
      reportedBy: p.userId,
    };
    if (asset.status === 'RETIRED') throw new ConflictException();
    const org = new ServiceHttpClient({
      name: 'organization-service',
      baseUrl: process.env.ORGANIZATION_SERVICE_URL!,
    });
    const actor = scanned
      ? { fullName: scanned.fullName, customerSite: { name: scanned.siteName } }
      : p.roles.includes('CUSTOMER_ADMIN')
        ? await org.get<{ fullName: string; customerSite: { name: string } }>(
            '/site-members/' + asset.customerSiteId + '/admin-context',
            { accessToken: p.accessToken },
          )
        : await org.get<{ fullName: string; customerSite: { name: string } }>(
            '/internal/my/site-assignment',
            { accessToken: p.accessToken },
          );
    return this.db.$transaction(async (tx) => {
      if (member) {
        await tx.$queryRawUnsafe(
          'SELECT pg_advisory_xact_lock(hashtextextended($1,0)) IS NULL AS locked',
          p.userId,
        );
        const recent = await tx.customerIssueReport.count({
          where: {
            tenantId,
            reportedBy: p.userId,
            createdAt: { gte: new Date(Date.now() - 60000) },
          },
        });
        if (recent >= 3) throw new ConflictException('Chỉ được gửi 3 báo lỗi mỗi phút.');
        const duplicate = await tx.customerIssueReport.findFirst({
          where: {
            ...owner,
            equipmentId: asset.id,
            OR: [
              { status: 'PENDING' },
              { status: 'FORWARDED', request: { status: { in: openRequests } } },
            ],
          },
        });
        if (duplicate)
          throw new ConflictException(
            'Bạn đã báo lỗi thiết bị này. Vui lòng theo dõi báo lỗi đang mở.',
          );
      }
      const [seq] = await tx.$queryRawUnsafe<{ last_value: bigint }[]>(
        "INSERT INTO document_sequences(tenant_id,sequence_key,last_value) VALUES ($1::uuid,'BL',1) ON CONFLICT(tenant_id,sequence_key) DO UPDATE SET last_value=document_sequences.last_value+1 RETURNING last_value",
        owner.tenantId,
      );
      const row = await tx.customerIssueReport.create({
        data: {
          ...owner,
          siteReview: scanned?.hasManager ? 'WAITING' : null,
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
      const displayStatus = scanned?.hasManager ? 'SITE_PENDING' : 'PENDING';
      await issueEvent(tx, row, displayStatus);
      return { ...row, displayStatus };
    });
  }
  @Get('summary')
  @RequirePermissions('issue_report:read_self')
  @SiteManagerAccess('issue_report:read_self')
  async summary(@CurrentUser() p: Principal) {
    const where = await this.readScope(p);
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
  @RequirePermissions('issue_report:read_self')
  @SiteManagerAccess('issue_report:read_self')
  async list(@CurrentUser() p: Principal, @Query() f: Filters) {
    if (f.siteId && p.customerSiteId && f.siteId !== p.customerSiteId)
      throw new NotFoundException();
    const where = await this.readScope(p);
    if (f.siteId)
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), { customerSiteId: f.siteId }];
    const query = f.q?.trim();
    if (query) {
      const equipmentIds = p.roles.includes('CUSTOMER_USER')
        ? []
        : await this.assets.searchEquipmentIds(query, p.accessToken);
      where.OR = [
        { equipmentName: { contains: query.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } },
        { equipmentId: { in: equipmentIds } },
      ];
    }
    const st = f.displayStatus;
    if (st === 'ACTION_REQUIRED') where.status = 'PENDING';
    else if (st === 'SITE_PENDING') where.siteReview = 'WAITING';
    else if (st === 'SITE_REJECTED') where.siteReview = 'REJECTED';
    else if (st === 'PENDING' || st === 'CLOSED_INTERNAL') {
      where.status = st;
      // Pending reports exclude those awaiting site verification.
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        st === 'PENDING' ? { siteReview: null } : { OR: [{ siteReview: null }, { siteReview: 'CLOSED' }] },
      ];
    } else if (st === 'AWAITING_CONFIRMATION' || st === 'COMPLETED') {
      where.request = { status: st === 'COMPLETED' ? 'CLOSED' : 'RESOLVED' };
    } else if (st) where.request = { status: { in: groups[st] } };
    if (f.from && f.to && f.from > f.to) throw new BadRequestException();
    where.createdAt = {
      gte: f.from ? new Date(f.from + 'T00:00:00+07:00') : undefined,
      lt: f.to ? new Date(Date.parse(f.to + 'T00:00:00+07:00') + 86400000) : undefined,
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
  @RequirePermissions('issue_report:read_self')
  @SiteManagerAccess('issue_report:read_self')
  async detail(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    const row = await this.db.customerIssueReport.findFirst({
      where: { ...(await this.readScope(p)), id },
      include,
    });
    if (!row) throw new NotFoundException();
    return present(p, row);
  }
  @Post(':id/triage')
  @SiteManagerAccess('issue_report:triage')
  @RequirePermissions('issue_report:triage')
  async triage(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: Triage,
  ) {
    const { tenantId, customerId, customerSiteId } = scope(p);
    await this.db.$transaction(async (tx) => {
      const changed = await tx.customerIssueReport.updateMany({
        where: {
          id,
          tenantId,
          customerId,
          customerSiteId,
          status: 'PENDING',
          siteReview: 'WAITING',
        },
        data: {
          siteReview: input.decision,
          siteReviewedBy: p.userId,
          revision: { increment: 1 },
          status: 'CLOSED_INTERNAL',
          reviewedBy: p.userId,
          reviewedAt: new Date(),
          reviewNote: input.reviewNote.trim(),
        },
      });
      if (!changed.count) throw new ConflictException('Báo lỗi không còn chờ xác minh.');
      const row = await tx.customerIssueReport.findUniqueOrThrow({ where: { id } });
      await issueEvent(
        tx,
        row,
        input.decision === 'REJECTED' ? 'SITE_REJECTED' : 'CLOSED_INTERNAL',
      );
    });
    return this.detail(p, id);
  }
  @SiteManagerAccess('issue_report:review')
  @Post(':id/close')
  @RequirePermissions('issue_report:review')
  close(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string, @Body() input: Close) {
    return this.review(p, id, input);
  }
  @SiteManagerAccess('service_request:create')
  @Post('public-qr/:id/forward')
  @RequirePermissions('issue_report:review','service_request:create')
  async forwardPublicQr(@CurrentUser() p:Principal,@Param('id',ParseUUIDPipe) id:string){
    const owner=scope(p);
    const source=await new ServiceHttpClient({
      name:'asset-service',baseUrl:process.env.ASSET_SERVICE_URL!,
    }).get<{equipmentId:string;customerSiteId:string;issueType:string|null;resolutionNote:string;forwardPriority:RequestPriority}>(
      '/public-qr-inquiries/'+id+'/forward-context',{accessToken:p.accessToken});
    if((owner.customerSiteId&&owner.customerSiteId!==source.customerSiteId)||!source.resolutionNote?.trim()||!PRIORITIES.includes(source.forwardPriority))throw new ForbiddenException();
    const where={tenantId:owner.tenantId,customerId:owner.customerId,qrInquiryId:id,equipmentId:source.equipmentId};
    const previous=await this.db.serviceRequest.findFirst({where,select:{id:true}});
    if(previous)return {serviceRequestId:previous.id};
    const insert=await this.requests.prepareCreation(p,{
      equipmentId:source.equipmentId,type:'REPAIR',priority:source.forwardPriority,
      title:source.issueType||'Báo lỗi thiết bị qua QR',description:source.resolutionNote
    },source.customerSiteId);
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtextextended(${id}::text, 0))) AS locked`;
      const prior=await tx.serviceRequest.findFirst({where,select:{id:true}});
      if(prior)return {serviceRequestId:prior.id};
      const created=await insert(tx);
      await tx.serviceRequest.update({where:{id:created.id},data:{qrInquiryId:id}});
      return {serviceRequestId:created.id};
    });
  }
  @SiteManagerAccess('service_request:create')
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
          ...(row.siteReview === 'WAITING' ? {
            siteReview: sr ? null : 'CLOSED', siteReviewedBy: p.userId,
          } : {}),
          serviceRequestId: sr?.id,
          status,
        },
      });
      await issueEvent(tx, updated, status);
    });
    return this.detail(p, id);
  }
}
