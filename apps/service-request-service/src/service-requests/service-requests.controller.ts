import { PrismaService as GovernanceDb } from '../prisma/prisma.service';
import {
  Param as Key,
  ParseUUIDPipe as Uuid,
  ForbiddenException as Denied,
} from '@nestjs/common';
import {
  requireTenantId as tenantOf,
  CurrentUser as Caller,
  type Principal as Actor,
} from '@pbl6/auth';
import { DisplayIdsQuery } from '@pbl6/service-kit';
import { BranchScoped, SiteManagerAccess } from '@pbl6/auth';
import { WarrantyAssessmentDto } from './dto';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { IssuePhotos } from './issue-photos';
import { ServiceRequestsService } from './service-requests.service';
import {
  AddCommentDto,
  CostEstimateInputDto,
  CreateServiceRequestDto,
  ListServiceRequestsDto,
  OptionalReasonDto,
  RequiredReasonDto,
  SubmitInfoResponseDto,
  InfoRevisionDto,
  UpdateServiceRequestDto,
} from './dto';

@BranchScoped()
@Controller('service-requests')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
export class ServiceRequestsController {
  constructor(
    private readonly governanceDb: GovernanceDb,
    private readonly requests: ServiceRequestsService,
    private readonly photos: IssuePhotos,
  ) {}

  @Get('tenant-review/branch/:id')
  @RequirePermissions('branch:manage')
  async reviewbranch(@Caller() p: Actor, @Key('id', Uuid) id: string) {
    if (!p.roles.includes('TENANT_ADMIN')) throw new Denied();
    const tenantId = tenantOf(p),
      db = this.governanceDb;
    return {
      requests: await db.serviceRequest.count({
        where: {
          tenantId,
          branchId: id,
          status: { notIn: ['CLOSED', 'REJECTED', 'CANCELLED', 'RESOLVED'] },
        },
      }),
    };
  }
  @SiteManagerAccess('service_request:read')
  @Get()
  @RequirePermissions('service_request:read')
  list(
    @CurrentUser() principal: Principal,
    @Query() query: ListServiceRequestsDto,
  ) {
    return this.requests.list(principal, query);
  }

  @SiteManagerAccess('service_request:read')
  @Get('summary')
  @RequirePermissions('service_request:read')
  summary(
    @CurrentUser() principal: Principal,
    @Query() query: ListServiceRequestsDto,
  ) {
    return this.requests.summary(principal, query);
  }

  @Get('customer-report')
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('service_request:read')
  customerReport(
    @CurrentUser() principal: Principal,
    @Query() query: ListServiceRequestsDto,
  ) {
    return this.requests.customerReport(principal, query);
  }

  @SiteManagerAccess('service_request:create')
  @Post()
  @RequirePermissions('service_request:create')
  create(
    @CurrentUser() principal: Principal,
    @Body() body: CreateServiceRequestDto,
  ) {
    return this.requests.create(principal, body);
  }

  @SiteManagerAccess('service_request:read')
  @Get(':requestId')
  @RequirePermissions('service_request:read')
  detail(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.detail(principal, requestId);
  }

  @Patch(':requestId')
  @RequirePermissions('service_request:create')
  update(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: UpdateServiceRequestDto,
  ) {
    return this.requests.update(principal, requestId, body);
  }

  @SiteManagerAccess('service_request:read')
  @Get(':requestId/history')
  @RequirePermissions('service_request:read')
  history(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.history(principal, requestId);
  }

  @Post(':requestId/review')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  review(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.review(principal, requestId);
  }

  @Post(':requestId/request-info')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  requestInfo(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: RequiredReasonDto,
  ) {
    return this.requests.requestInfo(principal, requestId, body.reason);
  }

  @Get(':requestId/info-photos/:photoId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @SiteManagerAccess('service_request:read')
  @RequirePermissions('service_request:read')
  async infoPhoto(
    @CurrentUser() principal: Principal,
    @Param('requestId', ParseUUIDPipe) requestId: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
  ) {
    const photo = await this.requests.getInfoPhoto(principal, requestId, photoId);
    return this.photos.download(photo.storageKey, photo.mimeType);
  }

  @Post(':requestId/confirm-info')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  confirmInfo(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: InfoRevisionDto,
  ) {
    return this.requests.confirmInfo(principal, requestId, body.revision);
  }

  @SiteManagerAccess('service_request:read')
  @Post(':requestId/info-response')
  @HttpCode(HttpStatus.OK)
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('service_request:read')
  submitInfoResponse(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: SubmitInfoResponseDto,
  ) {
    return this.requests.submitInfoResponse(principal, requestId, body.revision, body.answers);
  }

  @Post(':requestId/warranty-check')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  warrantyCheck(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.warrantyCheck(principal, requestId);
  }

  @Get(':requestId/warranty-assessments')
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('service_request:review')
  assessmentHistory(
    @CurrentUser() p: Principal,
    @Param('requestId', ParseUUIDPipe) id: string,
  ) {
    return this.requests.assessmentHistory(p, id);
  }
  @Post(':requestId/warranty-assessment')
  @HttpCode(HttpStatus.OK)
  @AllowUserTypes('TENANT_STAFF')
  @RequirePermissions('service_request:review')
  assess(
    @CurrentUser() p: Principal,
    @Param('requestId', ParseUUIDPipe) id: string,
    @Body() input: WarrantyAssessmentDto,
  ) {
    return this.requests.assessWarranty(p, id, input);
  }
  @Post(':requestId/accept')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  accept(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.accept(principal, requestId);
  }

  @Post(':requestId/reject')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:review')
  reject(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: RequiredReasonDto,
  ) {
    return this.requests.reject(principal, requestId, body.reason);
  }

  @Post(':requestId/cancel')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:read')
  cancel(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: OptionalReasonDto = new OptionalReasonDto(),
  ) {
    return this.requests.cancel(principal, requestId, body.reason);
  }

  @Post(':requestId/confirm')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:read')
  confirm(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.confirm(principal, requestId);
  }

  @Post(':requestId/reopen')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('service_request:read')
  reopen(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: RequiredReasonDto,
  ) {
    return this.requests.reopen(principal, requestId, body.reason);
  }

  @SiteManagerAccess('service_request:read')
  @Get(':requestId/comments')
  @RequirePermissions('service_request:read')
  comments(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.comments(principal, requestId);
  }

  @SiteManagerAccess('service_request:read')
  @Post(':requestId/comments')
  @RequirePermissions('service_request:read')
  addComment(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: AddCommentDto,
  ) {
    return this.requests.addComment(principal, requestId, body);
  }

  @SiteManagerAccess('service_request:read')
  @Get(':requestId/estimates')
  @RequirePermissions('service_request:read')
  listEstimates(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
  ) {
    return this.requests.listEstimates(principal, requestId);
  }

  @Post(':requestId/estimates')
  @RequirePermissions('cost_estimate:manage')
  createEstimate(
    @CurrentUser() principal: Principal,
    @Param('requestId', new ParseUUIDPipe()) requestId: string,
    @Body() body: CostEstimateInputDto,
  ) {
    return this.requests.createEstimate(principal, requestId, body);
  }
}

@BranchScoped()
@Controller('internal/service-requests')
@AllowUserTypes('TENANT_STAFF')
export class InternalServiceRequestsController {
  @Get('work-context')
  @RequirePermissions('service_request:read')
  context(@CurrentUser() p: Principal, @Query() q: DisplayIdsQuery) {
    return this.requests.workContext(p, q.ids);
  }

  constructor(
    private readonly requests: ServiceRequestsService,
    private readonly photos: IssuePhotos,
  ) {}

  @Get(':id')
  @RequirePermissions('service_request:read')
  getReference(
    @CurrentUser() principal: Principal,
    @Param('id', new ParseUUIDPipe()) id: string,
  ) {
    return this.requests.internalReference(principal, id);
  }
}

@BranchScoped()
@Controller('estimates')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
export class CostEstimatesController {
  constructor(
    private readonly requests: ServiceRequestsService,
    private readonly photos: IssuePhotos,
  ) {}

  @Put(':estimateId')
  @RequirePermissions('cost_estimate:manage')
  update(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
    @Body() body: CostEstimateInputDto,
  ) {
    return this.requests.updateEstimate(principal, estimateId, body);
  }

  @Delete(':estimateId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('cost_estimate:manage')
  async remove(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
  ): Promise<void> {
    await this.requests.deleteEstimate(principal, estimateId);
  }

  @Post(':estimateId/send')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('cost_estimate:manage')
  send(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
  ) {
    return this.requests.sendEstimate(principal, estimateId);
  }

  @Post(':estimateId/revise')
  @RequirePermissions('cost_estimate:manage')
  revise(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
  ) {
    return this.requests.reviseEstimate(principal, estimateId);
  }

  @Post(':estimateId/approve')
  @HttpCode(HttpStatus.OK)
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('cost_estimate:respond')
  approve(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
  ) {
    return this.requests.approveEstimate(principal, estimateId);
  }

  @Post(':estimateId/reject')
  @HttpCode(HttpStatus.OK)
  @AllowUserTypes('CUSTOMER')
  @RequirePermissions('cost_estimate:respond')
  reject(
    @CurrentUser() principal: Principal,
    @Param('estimateId', new ParseUUIDPipe()) estimateId: string,
    @Body() body: OptionalReasonDto = new OptionalReasonDto(),
  ) {
    return this.requests.rejectEstimate(principal, estimateId, body);
  }
}
