import { EquipmentScoped } from '../equipment/equipment-scope';
import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import {
  BulkEquipmentUpdateInput,
  BulkInput,
  WorkbookCatalogPreview,
} from './bulk.dto';
import { BulkHandoverService } from './bulk.service';
import { CatalogueService } from '../catalogue/catalogue.service';

@Controller('bulk-handovers')
@AllowUserTypes('TENANT_STAFF')
@RequirePermissions('equipment:manage')
@EquipmentScoped()
export class BulkHandoverController {
  constructor(
    private readonly bulk: BulkHandoverService,
    private readonly catalogue: CatalogueService,
  ) {}
  @Get('models/:modelId/service-policies') batchPolicies(
    @CurrentUser() p: Principal,
    @Param('modelId', ParseUUIDPipe) modelId: string,
  ) {
    return this.bulk.batchPolicies(p, modelId);
  }
  @Post('catalog-preview') previewCatalog(
    @CurrentUser() p: Principal,
    @Body() input: WorkbookCatalogPreview,
  ) {
    return this.bulk.previewCatalog(p, input.rows);
  }
  @Post('preview') preview(
    @CurrentUser() p: Principal,
    @Body() input: BulkInput,
  ) {
    return this.bulk.preview(p, input);
  }
  @Post() async create(
    @CurrentUser() p: Principal,
    @Body() input: BulkInput,
    @Headers('idempotency-key') key: string,
  ) {
    const result = await this.bulk.create(p, input, key);
    return {
      ...result,
      autoPlanning: await this.catalogue.provision(
        p,
        result.registrations ?? [],
      ),
    };
  }
  @Post('update/preview') previewUpdate(
    @CurrentUser() p: Principal,
    @Body() input: BulkEquipmentUpdateInput,
  ) {
    return this.bulk.previewUpdate(p, input);
  }
  @Post('update') update(
    @CurrentUser() p: Principal,
    @Body() input: BulkEquipmentUpdateInput,
    @Headers('idempotency-key') key: string,
  ) {
    return this.bulk.update(p, input, key);
  }
  @Get(':id') result(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.bulk.result(p, id);
  }
}
