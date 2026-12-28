import Redis from 'ioredis';
import { createHash } from 'node:crypto';
import { EquipmentScoped } from '../equipment/equipment-scope';
import {
  Body,
  Controller,
  Get,
  Header,
  HttpException,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import {
  AllowUserTypes,
  SiteManagerAccess,
  BranchScoped,
  CurrentUser,
  Public,
  RequirePermissions,
  type Principal,
} from '@pbl6/auth';
import type { Request } from 'express';
import {
  InquiryDecision,
  InquiryQuery,
  PublicInquiryInput,
  QrTrackingInput,
  PublicQrSettingInput,
} from './public-qr.dto';
import { PublicQrService } from './public-qr.service';

@Controller('public/equipment-by-qr')
export class PublicQrController {
  private static readonly READ_LIMIT = 30;
  private static readonly WRITE_LIMIT = 5;
  private static readonly WINDOW_MS = 60_000;
  private windows = new Map<string, { count: number; until: number }>();
  constructor(private readonly qr: PublicQrService) {}
  private readonly redis = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, {
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 0,
        connectTimeout: 1000,
      }).on('error', () => {
        /* Local limits stay active during outages. */
      })
    : null;
  onModuleDestroy() {
    this.redis?.disconnect();
  }
  private async limit(request: Request, token: string, write = false) {
    const now = Date.now();
    for (const [key, row] of this.windows)
      if (row.until <= now) this.windows.delete(key);
    const key =
      'qr:rate:' +
      createHash('sha256')
        .update(
          JSON.stringify([
            write,
            request.get('x-qr-client-ip') ?? request.ip,
            token.slice(0, 50),
          ]),
        )
        .digest('hex');
    const row = this.windows.get(key) ?? {
      count: 0,
      until: now + PublicQrController.WINDOW_MS,
    };
    const limit = write
      ? PublicQrController.WRITE_LIMIT
      : PublicQrController.READ_LIMIT;
    if (this.redis?.status === 'wait')
      await this.redis.connect().catch(() => undefined);
    if (this.redis?.status === 'ready') {
      const count = await this.redis
        .eval(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('PEXPIRE',KEYS[1],ARGV[1]) end; return n",
          1,
          key,
          PublicQrController.WINDOW_MS,
        )
        .catch(() => null);
      if (typeof count === 'number') {
        if (count > limit)
          throw new HttpException(
            {
              code: 'PUBLIC_QR_RATE_LIMIT',
              message: 'Please wait before trying again',
            },
            429,
          );
        return;
      }
    }
    if (
      (!this.windows.has(key) && this.windows.size >= 10000) ||
      ++row.count > limit
    )
      throw new HttpException(
        {
          code: 'PUBLIC_QR_RATE_LIMIT',
          message: 'Please wait before trying again',
        },
        429,
      );
    this.windows.set(key, row);
  }
  @Public()
  @Get(':token')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async lookup(@Req() req: Request, @Param('token') token: string) {
    await this.limit(req, token);
    return this.qr.lookup(token, req.get('x-qr-browser'));
  }
  @Public()
  @Post(':token/track')
  @Header('Cache-Control', 'no-store')
  async track(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: QrTrackingInput,
  ) {
    await this.limit(req, token);
    return this.qr.track(token, body.code);
  }
  @Public()
  @Post(':token/inquiries')
  @Header('Cache-Control', 'no-store')
  async inquire(
    @Req() req: Request,
    @Param('token') token: string,
    @Body() body: PublicInquiryInput,
  ) {
    await this.limit(req, token, true);
    return this.qr.inquire(token, body);
  }
}
@BranchScoped()
@AllowUserTypes('TENANT_STAFF')
@Controller()
export class PublicQrManagementController {
  constructor(private readonly qr: PublicQrService) {}
  @Get('equipment/:id/qr-codes/public')
  @EquipmentScoped()
  @RequirePermissions('qr:manage')
  settings(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.qr.settings(p, id);
  }
  @Put('equipment/:id/qr-codes/public')
  @EquipmentScoped()
  @RequirePermissions('qr:manage')
  setting(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: PublicQrSettingInput,
  ) {
    return this.qr.setting(p, id, input.enabled);
  }
}
@AllowUserTypes('CUSTOMER')
@Controller()
export class CustomerQrReviewController {
  constructor(private readonly qr: PublicQrService) {}
  @Get('public-qr-inquiries/:id/forward-context')
  @SiteManagerAccess('issue_report:review')
  @RequirePermissions('issue_report:review')
  context(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.qr.forwardContext(p, id);
  }
  @Get('public-qr-inquiries')
  @SiteManagerAccess('issue_report:review')
  @RequirePermissions('issue_report:review')
  list(@CurrentUser() p: Principal, @Query() query: InquiryQuery) {
    return this.qr.list(p, query);
  }
  @Post('public-qr-inquiries/:id/decision')
  @SiteManagerAccess('issue_report:review')
  @RequirePermissions('issue_report:review')
  decide(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() input: InquiryDecision,
  ) {
    return this.qr.decide(p, id, input);
  }
}
