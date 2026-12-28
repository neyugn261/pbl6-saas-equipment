import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post, Patch,
  Req,
} from '@nestjs/common';
import { SiteManagerAccess, CurrentUser, Public, type Principal } from '@pbl6/auth';
import type { Request } from 'express';
import { Matches } from 'class-validator';
import { AuthService } from './auth.service';
import {
  ClientContext,
  LoginResult,
  TokenPair,
  UserProfile,
} from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh-token.dto';
import { ChangePasswordDto, ForgotPasswordDto, ResetPasswordDto, ResetReissuedPasswordDto } from './dto/password.dto';
import { PasswordRecoveryService } from './password-recovery.service';

function clientContext(request: Request): ClientContext {
  const userAgent = request.headers['user-agent'];
  return {
    ipAddress: request.ip?.slice(0, 64) ?? null,
    userAgent: userAgent ? userAgent.slice(0, 512) : null,
  };
}

class OwnPhoneDto {
  @Matches(/^(?:0|\+84)(?:[35789]\d{8}|2\d{9})$/) phone!: string;
}
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService, private readonly recovery: PasswordRecoveryService) {}

  /** Self-service: active session + current password, no administrative permission. */
  @SiteManagerAccess('customer_site:read_self')
  @Post('change-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  changePassword(@CurrentUser() principal: Principal, @Body() body: ChangePasswordDto, @Req() request: Request) {
    return this.recovery.change(principal, body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  forgotPassword(@Body() body: ForgotPasswordDto, @Req() request: Request) {
    return this.recovery.forgot(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetPassword(@Body() body: ResetPasswordDto, @Req() request: Request) {
    return this.recovery.reset(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('reset-reissued-password')
  @HttpCode(HttpStatus.NO_CONTENT)
  resetReissuedPassword(@Body() body: ResetReissuedPasswordDto, @Req() request: Request) {
    return this.recovery.resetReissued(body, request.ip ?? 'unknown');
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(@Body() body: LoginDto, @Req() request: Request): Promise<LoginResult> {
    return this.auth.login(body, clientContext(request));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body() body: RefreshTokenDto,
    @Req() request: Request,
  ): Promise<TokenPair> {
    return this.auth.refresh(body.refreshToken, clientContext(request));
  }

  /** Takes the refresh token so a client can log out after its access token expired. */
  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Body() body: RefreshTokenDto): Promise<void> {
    return this.auth.logout(body.refreshToken);
  }

  /** Requires a bearer token (global JwtAuthGuard from @pbl6/auth). */
  @SiteManagerAccess('customer_site:read_self')
  @Patch('me/phone')
  changePhone(@CurrentUser() principal:Principal,@Body() body:OwnPhoneDto){
    return this.auth.updateOwnPhone(principal,body.phone);
  }

  @SiteManagerAccess('customer_site:read_self')
  @Post('logout-all')
  @HttpCode(204)
  logoutAll(@CurrentUser() principal:Principal){return this.auth.logoutAll(principal);}

  @SiteManagerAccess('customer_site:read_self')
  @Get('me')
  me(@CurrentUser() principal: Principal): Promise<UserProfile> {
    return this.auth.me(principal);
  }
}
