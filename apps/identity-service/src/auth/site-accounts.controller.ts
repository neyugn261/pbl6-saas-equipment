import { createHash, randomBytes } from 'node:crypto';
import { encryptActivationUrl } from '../users/activation-secret';
import {
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { IdentityEnv } from '../config/env.validation';
import {
  IsEmail,
  IsInt,
  Min,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  CurrentUser,
  dataScope,
  Public,
  RequirePermissions,
  SiteManagerAccess,
  type Principal,
} from '@pbl6/auth';
import { ServiceHttpClient, UpstreamError } from '@pbl6/service-kit';
import { PrismaService } from '../prisma/prisma.service';
import {
  enqueueRecipientSnapshot,
  lockRecipient,
} from '../events/recipient-snapshots';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';
import { NewPasswordDto } from './dto/password.dto';

class InitialPassword extends NewPasswordDto {
  @IsString() @Length(43, 43) challenge!: string;
}
class Provision {
  @IsUUID() customerSiteId!: string;
  @IsUUID() provisionKey!: string;
  @IsOptional() @IsUUID() expectedUserId?: string;
  @IsOptional() @IsInt() @Min(1) revision?: number;
  @IsEmail() @MaxLength(255) email!: string;
  @IsString() @Length(1, 150) @Matches(/\S/) fullName!: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
}
const fields = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  status: true,
  provisionSiteId: true,
  mustChangePassword: true,
  customerLink: {
    select: { customerSiteId: true, status: true, revision: true },
  },
} as const;
function owned(p: Principal) {
  const { tenantId, customerId } = dataScope(p);
  if (!customerId) throw new NotFoundException();
  return {
    tenantId,
    provisionCustomerId: customerId,
    userType: 'CUSTOMER',
    roles: { some: { role: { code: 'CUSTOMER_SITE_MANAGER' } } },
  };
}
@Controller()
export class SiteAccountsController {
  constructor(
    private db: PrismaService,
    private passwords: PasswordService,
    private tokens: TokenService,
    private auth: AuthService,
    private config: ConfigService<IdentityEnv, true>,
  ) {}
  @SiteManagerAccess('customer_site:read_self', true)
  @RequirePermissions('customer_site:read_self')
  @Get('internal/site-session')
  session(@CurrentUser() p: Principal) {
    return this.auth.me(p);
  }

  @RequirePermissions('site_manager:manage')
  @Get('internal/admin-session')
  adminSession(@CurrentUser() p: Principal) {
    return this.auth.me(p);
  }

  @RequirePermissions('site_member:self')
  @Get('internal/member-session')
  memberSession(@CurrentUser() p: Principal) {
    return this.auth.me(p);
  }

  @SiteManagerAccess('site_member:manage', true)
  @RequirePermissions('site_member:manage')
  @Get('internal/member-email/:email')
  async memberEmail(@CurrentUser() p: Principal, @Param('email') email: string) {
    const user = await this.db.user.findFirst({
      where: {tenantId: dataScope(p).tenantId, userType: 'CUSTOMER', status: 'ACTIVE',
        email:email.toLowerCase(), customerLink:{customerId:p.customerId!,status:'ACTIVE'},
        roles:{some:{role:{code:'CUSTOMER_USER'}}}},
      select:{id:true,fullName:true}
    });
    if(!user) throw new NotFoundException();
    return user;
  }

  @Public()
  @Post('auth/change-initial-password')
  @HttpCode(204)
  async initial(@Body() input: InitialPassword) {
    const tokenHash = this.tokens.hashRefreshToken(input.challenge);
    await this.db.$transaction(async (tx) => {
      const token = await tx.accountToken.findUnique({ where: { tokenHash } });
      if (!token || token.purpose !== 'INITIAL_PASSWORD')
        throw new UnauthorizedException();
      await lockRecipient(tx, token.userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: token.userId },
      });
      const now = new Date();
      if (
        !user.mustChangePassword ||
        user.status !== 'ACTIVE' ||
        !user.temporaryPasswordExpiresAt ||
        user.temporaryPasswordExpiresAt <= now ||
        !(
          await tx.accountToken.updateMany({
            where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
            data: { usedAt: now },
          })
        ).count
      )
        throw new UnauthorizedException();
      if (await this.passwords.verify(input.newPassword, user.passwordHash))
        throw new UnprocessableEntityException(
          'Mật khẩu mới phải khác mật khẩu tạm.',
        );
      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: await this.passwords.hash(input.newPassword),
          mustChangePassword: false,
          temporaryPasswordExpiresAt: null,
        },
      });
    });
  }
  @RequirePermissions('site_manager:manage')
  @Get('site-managers')
  list(@CurrentUser() p: Principal) {
    return this.db.user.findMany({
      where: owned(p),
      select: fields,
      orderBy: { fullName: 'asc' },
    });
  }
  @RequirePermissions('site_manager:manage')
  @Get('internal/site-managers/:id')
  async lookup(
    @CurrentUser() p: Principal,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    const row = await this.db.user.findFirst({
      where: { ...owned(p), id },
      select: fields,
    });
    if (!row) throw new NotFoundException();
    return row;
  }
  @RequirePermissions('site_manager:manage')
  @Post('site-managers')
  async provision(@CurrentUser() p: Principal, @Body() input: Provision) {
    const { tenantId, provisionCustomerId } = owned(p);
    const { provisionKey, customerSiteId } = input;
    const email = input.email.toLowerCase();
    const baseUrl = this.config.get('ORGANIZATION_SERVICE_URL', { infer: true });
    if (!baseUrl) throw new ServiceUnavailableException('Chưa cấu hình dịch vụ quản lý cơ sở.');
    const http = new ServiceHttpClient({
      name: 'organization-service',
      baseUrl,
    });
    const accessToken = p.accessToken;
    const path = '/sites/' + customerSiteId + '/manager';
    let row = await this.db.user.findFirst({
      where: { ...owned(p), provisionKey },
      select: fields,
    });
    if (row && (row.email !== email || row.provisionSiteId !== customerSiteId))
      throw new ConflictException();
    if (row) {
      // A retry must not restore a revoked assignment or replace a new manager.
      const current = await http.get<{ manager: { userId: string } | null }>(
        path,
        { accessToken },
      );
      return {
        ...row,
        assignment: current.manager?.userId === row.id ? 'SYNCING' : 'PENDING',
      };
    }
    try {
      const current = await http.get<{ manager: { userId: string; revision: number } | null; status: string }>(
        path,
        { accessToken },
      );
      if (current.status !== 'ACTIVE' ||
          current.manager?.userId !== input.expectedUserId ||
          current.manager?.revision !== input.revision)
        throw new ConflictException('Phân công đã thay đổi. Hãy kiểm tra lại quản lý hiện tại.');
      const key = this.config.get('IDENTITY_ACTIVATION_ENCRYPTION_KEY', { infer: true });
      const base = this.config.get('IDENTITY_ACTIVATION_URL_BASE', { infer: true });
      if (!key || !base) throw new ServiceUnavailableException('Chưa cấu hình email kích hoạt.');
      const token = randomBytes(32).toString('hex');
      row = await this.db.$transaction(async (tx) => {
        const role = await tx.role.findUniqueOrThrow({
          where: { code: 'CUSTOMER_SITE_MANAGER' },
        });
        const account = await tx.user.create({
          data: {
            passwordHash: null,
            tenantId,
            provisionCustomerId,
            provisionSiteId: customerSiteId,
            provisionKey,
            email,
            fullName: input.fullName.trim(),
            phone: input.phone,
            status: 'INVITED',
            userType: 'CUSTOMER',
            roles: { create: { roleId: role.id, assignedBy: p.userId } },
          },
          select: fields,
        });
        await tx.accountToken.create({
          data: {
            userId: account.id,
            purpose: 'ACCOUNT_ACTIVATION',
            tokenHash: createHash('sha256').update(token).digest('hex'),
            expiresAt: new Date(Date.now() + 24 * 3600000),
            activationDelivery: { create: { email, ciphertext: encryptActivationUrl(base + token, key) } },
          },
        });
        await enqueueRecipientSnapshot(tx, account.id);
        return account;
      });
    } catch (error) {
      if (error instanceof UpstreamError && error.status === 404)
        throw new NotFoundException();
      if ((error as { code?: string }).code === 'P2002')
        throw new ConflictException('Email hoặc yêu cầu đã tồn tại.');
      throw error;
    }
    try {
      await http.request('PUT', path, {
        accessToken,
        body: { userId: row.id, expectedUserId: input.expectedUserId, revision: input.revision },
      });
      return { ...row, assignment: 'SYNCING' };
    } catch {
      return { ...row, assignment: 'PENDING' };
    }
  }
  @RequirePermissions('site_manager:manage')
  @Post('site-managers/:id/lock')
  async lock(@CurrentUser() p: Principal, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { ...owned(p), id } });
      if (!user) throw new NotFoundException();
      await lockRecipient(tx, id);
      const account = await tx.user.update({
        where: { id },
        data: { status: 'SUSPENDED' },
        select: fields,
      });
      await tx.authSession.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.accountToken.updateMany({
        where: { userId: id, usedAt: null },
        data: { usedAt: new Date() },
      });
      await enqueueRecipientSnapshot(tx, id);
      return account;
    });
  }
}
