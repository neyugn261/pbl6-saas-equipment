import { EquipmentScoped } from '../equipment/equipment-scope';
import { Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { SiteManagerAccess, AllowUserTypes, CurrentUser, RequirePermissions, type Principal } from '@pbl6/auth';
import { QrService } from './qr.service';

@Controller('equipment/:equipmentId/qr-codes')
@EquipmentScoped()
export class EquipmentQrController {
  constructor(private readonly qr: QrService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('qr:manage')
  @AllowUserTypes('TENANT_STAFF')
  current(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string) {
    return this.qr.current(principal, id);
  }

  @Get('printable')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('CUSTOMER')
  printable(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string) {
    return this.qr.customerPrintable(principal, id);
  }

  @Post()
  @RequirePermissions('qr:manage')
  @AllowUserTypes('TENANT_STAFF')
  issue(
    @CurrentUser() principal: Principal,
    @Param('equipmentId', ParseUUIDPipe) id: string,
    @Headers('if-none-match') ifNoneMatch?: string,
  ) {
    return this.qr.issue(principal, id, ifNoneMatch === '*');
  }

  @Delete()
  @HttpCode(204)
  @RequirePermissions('qr:manage')
  @AllowUserTypes('TENANT_STAFF')
  revoke(@CurrentUser() principal: Principal, @Param('equipmentId', ParseUUIDPipe) id: string) {
    return this.qr.revoke(principal, id);
  }
}

@Controller('qr')
@EquipmentScoped()
export class QrController {
  constructor(private readonly qr: QrService) {}

  @Get('member/equipment/list')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('site_member:self')
  memberList(@CurrentUser() p: Principal) { return this.qr.memberList(p); }

  @Get('member/:token')
  @Header('Cache-Control', 'no-store')
  @RequirePermissions('site_member:self')
  member(@CurrentUser() p: Principal,@Param('token') token:string) { return this.qr.member(p,token); }

  @SiteManagerAccess('equipment:read_site')
  @Get(':token')
  @RequirePermissions('equipment:read')
  @AllowUserTypes('TENANT_STAFF', 'CUSTOMER')
  resolve(@CurrentUser() principal: Principal, @Param('token') token: string) {
    return this.qr.resolve(principal, token);
  }
}
