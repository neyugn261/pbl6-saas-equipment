import { IssuesController } from './issues.controller';
import {
  ServiceQualityController,
  ServiceBusinessController,
} from './service-quality.controller';
import { ServiceQualityService } from './service-quality.service';
import { IssuePhotos } from './issue-photos';
import { Module } from '@nestjs/common';
import { AssetModule } from '../asset/asset.module';
import { InventoryModule } from '../inventory/inventory.module';
import {
  HttpWorkOrderAttachmentsClient,
  WORKORDER_ATTACHMENTS_CLIENT,
} from '../attachments/workorder-attachments.client';
import { ServiceRequestAttachmentsController } from '../attachments/service-request-attachments.controller';
import { ServiceRequestAttachmentsService } from '../attachments/service-request-attachments.service';
import {
  CostEstimatesController,
  InternalServiceRequestsController,
  ServiceRequestsController,
} from './service-requests.controller';
import { ServiceRequestsService } from './service-requests.service';
import { RequestBranchController } from './request-branch.controller';

@Module({
  imports: [AssetModule, InventoryModule],
  controllers: [
    ServiceQualityController,
    ServiceBusinessController,
    IssuesController,
    RequestBranchController,
    ServiceRequestsController,
    CostEstimatesController,
    InternalServiceRequestsController,
    ServiceRequestAttachmentsController,
  ],
  providers: [
    ServiceQualityService,
    IssuePhotos,
    ServiceRequestsService,
    ServiceRequestAttachmentsService,
    {
      provide: WORKORDER_ATTACHMENTS_CLIENT,
      useClass: HttpWorkOrderAttachmentsClient,
    },
  ],
})
export class ServiceRequestsModule {}
