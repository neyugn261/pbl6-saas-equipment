import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  AllowUserTypes,
  CurrentUser,
  type Principal,
  RequirePermissions,
  requireTenantId,
} from '@pbl6/auth';
import type { Page } from '@pbl6/service-kit';
import {
  ChangeTenantStatusDto,
  CreateTenantDto,
  ListTenantsQueryDto,
  UpdateTenantDto,
} from './dto/tenant.dto';
import type { TenantResponse } from './tenant.response';
import { TenantsService } from './tenants.service';

@Controller('tenants')
@AllowUserTypes('PLATFORM_STAFF')
export class TenantsController {
  constructor(private readonly tenants: TenantsService) {}

  @Get()
  @RequirePermissions('tenant:read')
  list(@Query() query: ListTenantsQueryDto): Promise<Page<TenantResponse>> {
    return this.tenants.list(query);
  }

  @Post()
  @RequirePermissions('tenant:manage')
  create(@Body() body: CreateTenantDto, @CurrentUser() actor: Principal): Promise<TenantResponse> {
    return this.tenants.create(body, actor.userId);
  }

  @Get(':tenantId')
  @RequirePermissions('tenant:read')
  get(@Param('tenantId', ParseUUIDPipe) id: string): Promise<TenantResponse> {
    return this.tenants.get(id);
  }

  @Patch(':tenantId')
  @RequirePermissions('tenant:manage')
  update(
    @Param('tenantId', ParseUUIDPipe) id: string,
    @Body() body: UpdateTenantDto,
    @CurrentUser() actor: Principal,
  ): Promise<TenantResponse> {
    return this.tenants.update(id, body, actor.userId);
  }

  @Post(':tenantId/status')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('tenant:manage')
  changeStatus(
    @Param('tenantId', ParseUUIDPipe) id: string,
    @Body() body: ChangeTenantStatusDto,
    @CurrentUser() user: Principal,
  ): Promise<TenantResponse> {
    return this.tenants.changeStatus(id, body, user.userId);
  }
}

@Controller('staff/me')
@AllowUserTypes('TENANT_STAFF')
export class StaffCompanyController {
  constructor(private readonly tenants: TenantsService) {}

  @Get('company')
  @RequirePermissions('branch:read')
  async company(@CurrentUser() user: Principal) {
    const { name } = await this.tenants.get(requireTenantId(user));
    return { name };
  }

  @Get('company/profile')
  @RequirePermissions('branch:manage')
  async profile(@CurrentUser() user: Principal) {
    const { id, code, name, legalName, taxCode, address, email, phone, contactName, status } =
      await this.tenants.get(requireTenantId(user));
    return { id, code, name, legalName, taxCode, address, email, phone, contactName, status };
  }
}
