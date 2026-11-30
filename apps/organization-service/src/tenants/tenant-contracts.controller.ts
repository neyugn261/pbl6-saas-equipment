import {
  Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Query,
  StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { CreateContractDto, ListContractsDto, RenewContractDto, TerminateContractDto } from './dto/contract.dto';
import { CONTRACT_FILE_LIMIT, TenantContractsService, type ContractFile } from './tenant-contracts.service';

const pdfUpload = FileInterceptor('file', { limits: { fileSize: CONTRACT_FILE_LIMIT, files: 1, fields: 11 } });

@Controller()
@AllowUserTypes('PLATFORM_STAFF')
export class TenantContractsController {
  constructor(private readonly contracts: TenantContractsService) {}

  @Get('tenant-contracts')
  @RequirePermissions('tenant:read')
  list(@Query() query: ListContractsDto) {
    return this.contracts.list(query);
  }

  @Get('tenants/:tenantId/contracts')
  @RequirePermissions('tenant:read')
  forTenant(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Query() query: ListContractsDto) {
    return this.contracts.list(query, tenantId);
  }

  @Post('tenants/:tenantId/contracts')
  @RequirePermissions('tenant:manage')
  @UseInterceptors(pdfUpload)
  create(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Body() input: CreateContractDto,
    @CurrentUser() actor: Principal, @UploadedFile() file?: ContractFile) {
    return this.contracts.create(tenantId, input, actor.userId, file);
  }

  @Get('tenants/:tenantId/contracts/:id/history')
  @RequirePermissions('tenant:read')
  history(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.history(tenantId, id);
  }

  @Post('tenants/:tenantId/contracts/:id/renew')
  @RequirePermissions('tenant:manage')
  @UseInterceptors(pdfUpload)
  renew(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: RenewContractDto, @CurrentUser() actor: Principal, @UploadedFile() file?: ContractFile) {
    return this.contracts.renew(tenantId, id, input, actor.userId, file);
  }

  @Post('tenants/:tenantId/contracts/:id/terminate')
  @RequirePermissions('tenant:manage')
  terminate(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string,
    @Body() input: TerminateContractDto, @CurrentUser() actor: Principal) {
    return this.contracts.terminate(tenantId, id, input.reason, actor.userId);
  }

  @Get('tenants/:tenantId/contracts/:id/attachment')
  @RequirePermissions('tenant:read')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async attachment(@Param('tenantId', ParseUUIDPipe) tenantId: string, @Param('id', ParseUUIDPipe) id: string) {
    const file = await this.contracts.download(tenantId, id);
    return new StreamableFile(file.content, {
      type: 'application/pdf', disposition: "attachment; filename=contract.pdf; filename*=UTF-8''" +
        encodeURIComponent(file.name).replace(/['()]/g, c => '%' + c.charCodeAt(0).toString(16)),
    });
  }
}
