import { BranchScoped, SiteManagerAccess } from '@pbl6/auth';
import {
  Controller,
  Get,
  Header,
  Param,
  ParseUUIDPipe,
  Query,
  UseInterceptors,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import { PaginationQueryDto } from '@pbl6/service-kit';
import { CompleteAttachmentDto } from './attachment.dto';
import { AttachmentErrorInterceptor } from './attachment-error.interceptor';
import { PublishedAttachmentsService } from './published-attachments.service';

@BranchScoped()
@Controller('internal/service-request-attachments')
@AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
@SiteManagerAccess('service_request:read')
@RequirePermissions('service_request:read')
@UseInterceptors(AttachmentErrorInterceptor)
export class PublishedAttachmentsController {
  constructor(private readonly service: PublishedAttachmentsService) {}
  @Get(':serviceRequestId')
  @Header('Cache-Control', 'no-store')
  list(
    @CurrentUser() p: Principal,
    @Param('serviceRequestId', ParseUUIDPipe) id: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.list(p, id, query);
  }
  @Get(':serviceRequestId/:attachmentId/download')
  @Header('Cache-Control', 'no-store')
  download(
    @CurrentUser() p: Principal,
    @Param('serviceRequestId', ParseUUIDPipe) srId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Query() _query: CompleteAttachmentDto,
  ) {
    return this.service.download(p, srId, attachmentId);
  }
}

// Customers only see the verified files explicitly shared for their own maintenance visit.
@Controller('maintenance-tasks/:taskId/shared-attachments')
@AllowUserTypes('CUSTOMER')
@SiteManagerAccess('maintenance:read')
@RequirePermissions('maintenance:read')
@UseInterceptors(AttachmentErrorInterceptor)
export class MaintenanceAttachmentsController {
  constructor(private readonly service: PublishedAttachmentsService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  list(
    @CurrentUser() p: Principal,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Query() query: PaginationQueryDto,
  ) {
    return this.service.list(p, { taskId }, query);
  }

  @Get(':attachmentId/download')
  @Header('Cache-Control', 'private, no-store')
  download(
    @CurrentUser() p: Principal,
    @Param('taskId', ParseUUIDPipe) taskId: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Query() _query: CompleteAttachmentDto,
  ) {
    return this.service.download(p, { taskId }, attachmentId);
  }
}
