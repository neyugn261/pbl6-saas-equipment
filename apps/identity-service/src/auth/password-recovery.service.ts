import {
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Principal } from '@pbl6/auth';
import type { IdentityEnv } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma, User } from '../generated/prisma/client.js';
import { encryptActivationUrl } from '../users/activation-secret';
import { AuthRepository } from './auth.repository';
import { PasswordService } from './password.service';
import {
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  ResetReissuedPasswordDto,
} from './dto/password.dto';

type Tx = Prisma.TransactionClient;
type ResetPurpose = 'PASSWORD_RESET' | 'ADMIN_PASSWORD_REISSUE';
const resetPurposes: ResetPurpose[] = ['PASSWORD_RESET', 'ADMIN_PASSWORD_REISSUE'];
const MESSAGE =
  'Nếu tài khoản đủ điều kiện, mã xác nhận sẽ được gửi qua email.';

@Injectable()
export class PasswordRecoveryService {
  private readonly logger = new Logger(PasswordRecoveryService.name);
  constructor(
    private readonly db: PrismaService,
    private readonly repository: AuthRepository,
    private readonly passwords: PasswordService,
    private readonly config: ConfigService<IdentityEnv, true>,
  ) {}

  private secret(purpose: ResetPurpose = 'PASSWORD_RESET'): string {
    const mailKey = this.config.get('IDENTITY_ACTIVATION_ENCRYPTION_KEY', { infer: true });
    const configuredOtp = this.config.get('IDENTITY_OTP_SECRET', { infer: true });
    const secret = purpose === 'ADMIN_PASSWORD_REISSUE' ? mailKey
      : configuredOtp || (mailKey && createHmac('sha256', Buffer.from(mailKey, 'hex'))
        .update('servio.identity.otp.v1').digest('hex'));
    if (!secret)
      throw new ServiceUnavailableException({
        code: 'PASSWORD_RECOVERY_UNAVAILABLE',
        message: 'Password recovery is unavailable',
      });
    return secret;
  }

  private digest(value: string, purpose?: ResetPurpose): string {
    return createHmac('sha256', this.secret(purpose)).update(value).digest('hex');
  }

  /** Commits rejected attempts too. Shared across processes, including unknown accounts. */
  private async budget(keys: [string, number][], purpose?: ResetPurpose): Promise<void> {
    const allowed = await this.db.$transaction(async (tx) => {
      let ok = true;
      for (const [label, limit] of keys) {
        const key = this.digest(`rate:${label}`, purpose);
        const rows = await tx.$queryRaw<{ attempts: number }[]>`
          INSERT INTO password_rate_limits (key, window_at, attempts)
          VALUES (${key}, now(), 1)
          ON CONFLICT (key) DO UPDATE SET
            attempts = CASE WHEN password_rate_limits.window_at <= now() - interval '15 minutes'
              THEN 1 ELSE password_rate_limits.attempts + 1 END,
            window_at = CASE WHEN password_rate_limits.window_at <= now() - interval '15 minutes'
              THEN now() ELSE password_rate_limits.window_at END
          RETURNING attempts`;
        ok = rows[0].attempts <= limit && ok;
      }
      return ok;
    });
    if (!allowed)
      throw new HttpException(
        { code: 'PASSWORD_RATE_LIMITED', message: 'Please retry later' },
        429,
      );
  }

  private async eligible(tx: Tx, user: User | null): Promise<boolean> {
    if (!user || user.status !== 'ACTIVE' || !user.passwordHash) return false;
    return (
      user.tenantId === null ||
      (
        await tx.tenantDirectory.findUnique({
          where: { tenantId: user.tenantId },
        })
      )?.status === 'ACTIVE'
    );
  }

  private async invalidate(tx: Tx, userId: string): Promise<void> {
    const now = new Date();
    await tx.authSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.accountToken.updateMany({
      where: { userId, purpose: { in: resetPurposes }, usedAt: null },
      data: { usedAt: now },
    });
    await tx.activationDelivery.updateMany({
      where: {
        token: { userId, purpose: { in: resetPurposes } },
        status: 'PENDING',
      },
      data: { status: 'EXPIRED', ciphertext: null },
    });
  }

  async change(
    principal: Principal,
    input: ChangePasswordDto,
    ip: string,
  ): Promise<void> {
    this.checkPassword(input.newPassword);
    await this.budget([
      [`change-ip:${ip}`, 30],
      [`change-user:${principal.userId}`, 5],
    ]);
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${principal.userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({
        where: { id: principal.userId },
      });
      const session = await tx.authSession.findUnique({
        where: { id: principal.sessionId },
      });
      if (
        !user ||
        user.tenantId !== principal.tenantId ||
        !(await this.eligible(tx, user)) ||
        !session ||
        session.userId !== user.id ||
        session.revokedAt ||
        session.expiresAt.getTime() <= Date.now()
      )
        throw new UnauthorizedException({
          code: 'INVALID_ACCESS_TOKEN',
          message: 'Session is no longer valid',
        });
      if (
        !(await this.passwords.verify(input.currentPassword, user.passwordHash))
      )
        throw new BadRequestException({
          code: 'CURRENT_PASSWORD_INVALID',
          message: 'Current password is incorrect',
        });
      if (await this.passwords.verify(input.newPassword, user.passwordHash))
        throw new BadRequestException({
          code: 'PASSWORD_UNCHANGED',
          message: 'Choose a different password',
        });
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: await this.passwords.hash(input.newPassword) },
      });
      await this.invalidate(tx, user.id);
    });
    this.logger.log({
      msg: 'Password changed; sessions revoked',
      userId: principal.userId,
    });
  }

  async forgot(input: ForgotPasswordDto, ip: string, expectedUserId?: string) {
    this.secret();
    const key = this.config.get('IDENTITY_ACTIVATION_ENCRYPTION_KEY', {
      infer: true,
    });
    if (!key || !this.config.get('SMTP_HOST', { infer: true }) ||
      (expectedUserId && !this.config.get('IDENTITY_ACTIVATION_URL_BASE', { infer: true })))
      throw new ServiceUnavailableException({
        code: 'PASSWORD_RECOVERY_UNAVAILABLE',
        message: 'Password recovery is unavailable',
      });
    await this.budget([
      [`forgot-ip:${ip}`, 20],
      [
        `forgot-account:${input.email.toLowerCase()}`,
        5,
      ],
    ]);
    const challengeId = randomUUID();
    const userId = await this.repository.findRecoveryUserId(input.email);
    const otp = randomInt(0, 1_000_000).toString().padStart(6, '0');
    if (expectedUserId && userId !== expectedUserId)
      throw new ConflictException('The account is no longer eligible for password recovery');
    if (userId)
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user || user.email.toLowerCase() !== input.email.toLowerCase() || !(await this.eligible(tx, user))) {
          if (expectedUserId) throw new ConflictException('The account is no longer eligible for password recovery');
          return;
        }
        const ttl = this.config.get('IDENTITY_OTP_TTL_SECONDS', { infer: true });
        await this.queueChallenge(tx, user, challengeId, otp, 'PASSWORD_RESET', key, ttl);
      });
    return { message: MESSAGE, challengeId };
  }

  async reissue(tenantId: string, userId: string, email: string, ip: string, target: 'TENANT_ADMIN' | 'EMPLOYEE' = 'TENANT_ADMIN', actorId?: string): Promise<void> {
    if (email.toLowerCase().endsWith('.local')) {
      throw new UnprocessableEntityException({
        code: 'EMAIL_NOT_DELIVERABLE', message: 'Địa chỉ email demo không có hộp thư. Chọn tài khoản dùng email thật.',
      });
    }
    const key = this.config.get('IDENTITY_ACTIVATION_ENCRYPTION_KEY', { infer: true });
    if (!key || !this.config.get('SMTP_HOST', { infer: true }) ||
        !this.config.get('IDENTITY_ACTIVATION_URL_BASE', { infer: true })) {
      throw new ServiceUnavailableException({
        code: 'PASSWORD_REISSUE_UNAVAILABLE', message: 'Chưa cấu hình gửi email cấp lại mật khẩu.',
      });
    }
    const purpose = 'ADMIN_PASSWORD_REISSUE';
    await this.budget([[`reissue-ip:${ip}`, 20], [`reissue-account:${userId}`, 5]], purpose);
    await this.db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
      const user = await tx.user.findUnique({ where: { id: userId } });
      if (!user || user.tenantId !== tenantId || user.userType !== 'TENANT_STAFF' || user.email !== email ||
          !(await this.eligible(tx, user)) || (await this.isTenantAdmin(tx, user)) !== (target === 'TENANT_ADMIN')) {
        throw new ConflictException({ code: 'ACCOUNT_NOT_ACTIVE', message: 'Tài khoản không còn đủ điều kiện cấp lại mật khẩu.' });
      }
      await this.queueChallenge(tx, user, randomUUID(), randomBytes(18).toString('base64url'), purpose, key, 30 * 60);
      if (target === 'TENANT_ADMIN' && actorId) await tx.platformAudit.create({ data: { actorId, tenantId,
        action: 'ADMIN_PASSWORD_REISSUE_QUEUED', targetType: 'TENANT_ADMIN', targetId: userId,
        after: { request: 'QUEUED' } } });
    });
  }

  private async isTenantAdmin(tx: Tx, user: User): Promise<boolean> {
    return Boolean(await tx.userRole.findFirst({
      where: { userId: user.id, role: { code: 'TENANT_ADMIN' } },
      select: { userId: true },
    }));
  }

  private challengeDigest(userId: string, challengeId: string, credential: string, purpose: ResetPurpose): string {
    const prefix = purpose === 'PASSWORD_RESET' ? 'otp' : 'reissue';
    return this.digest(`${prefix}:${userId}:${challengeId}:${credential}`, purpose);
  }

  private async queueChallenge(tx: Tx, user: User, challengeId: string, credential: string, purpose: ResetPurpose, key: string, ttl: number) {
    await tx.accountToken.updateMany({
      where: { userId: user.id, purpose, usedAt: null }, data: { usedAt: new Date() },
    });
    await tx.activationDelivery.updateMany({
      where: { token: { userId: user.id, purpose }, status: 'PENDING' },
      data: { status: 'EXPIRED', ciphertext: null },
    });
    await tx.accountToken.create({ data: {
      id: challengeId,
      userId: user.id,
      purpose,
      tokenHash: this.challengeDigest(user.id, challengeId, credential, purpose),
      expiresAt: new Date(Date.now() + ttl * 1000),
      activationDelivery: { create: { email: user.email, ciphertext: encryptActivationUrl(credential, key) } },
    } });
  }

  reset(input: ResetPasswordDto, ip: string): Promise<void> {
    return this.completeReset(input.challengeId, input.otp, input.newPassword, ip, 'PASSWORD_RESET');
  }

  resetReissued(input: ResetReissuedPasswordDto, ip: string): Promise<void> {
    return this.completeReset(input.challengeId, input.temporaryPassword, input.newPassword, ip, 'ADMIN_PASSWORD_REISSUE');
  }

  private async completeReset(challengeId: string, credential: string, newPassword: string, ip: string, purpose: ResetPurpose): Promise<void> {
    this.checkPassword(newPassword);
    const temporary = purpose === 'ADMIN_PASSWORD_REISSUE';
    const rateKey = temporary ? 'reissue-reset' : 'reset';
    await this.budget([
      [`${rateKey}-ip:${ip}`, 30],
      [`${rateKey}-challenge:${challengeId}`, 10],
    ], purpose);
    const token = await this.db.accountToken.findUnique({
      where: { id: challengeId },
    });
    const success =
      token?.purpose === purpose &&
      (await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM users WHERE id = ${token.userId}::uuid FOR UPDATE`;
        const current = await tx.accountToken.findUnique({
          where: { id: challengeId },
        });
        const user = await tx.user.findUnique({ where: { id: token.userId } });
        if (
          !current ||
          !user ||
          current.purpose !== purpose ||
          current.usedAt ||
          current.expiresAt.getTime() <= Date.now() ||
          current.failedAttempts >= 5 ||
          !(await this.eligible(tx, user)) ||
          (temporary && user.userType !== 'TENANT_STAFF')
        )
          return false;
        const expected = Buffer.from(current.tokenHash, 'hex');
        const actual = Buffer.from(
          this.challengeDigest(user.id, current.id, credential, purpose),
          'hex',
        );
        if (
          expected.length !== actual.length ||
          !timingSafeEqual(expected, actual)
        ) {
          await tx.accountToken.update({
            where: { id: current.id },
            data: { failedAttempts: { increment: 1 } },
          });
          return false; // commit attempt before returning a generic error
        }
        if (temporary && newPassword === credential)
          throw new BadRequestException({ code: 'PASSWORD_UNCHANGED', message: 'Hãy chọn mật khẩu mới khác mật khẩu tạm.' });
        if (await this.passwords.verify(newPassword, user.passwordHash))
          return false;
        await tx.user.update({
          where: { id: user.id },
          data: { passwordHash: await this.passwords.hash(newPassword) },
        });
        await this.invalidate(tx, user.id);
        return true;
      }));
    if (!success)
      throw new BadRequestException({
        code: temporary ? 'INVALID_PASSWORD_REISSUE' : 'INVALID_PASSWORD_RESET',
        message: temporary ? 'Mật khẩu tạm không đúng hoặc yêu cầu đã hết hiệu lực.' : 'Invalid or expired password reset challenge',
      });
    this.logger.log({
      msg: 'Password reset; sessions revoked',
      userId: token!.userId,
    });
  }

  private checkPassword(password: string): void {
    // bcrypt only uses the first 72 bytes; never accept silently truncated secrets.
    if (Buffer.byteLength(password, 'utf8') > 72)
      throw new BadRequestException({
        code: 'PASSWORD_TOO_LONG',
        message: 'Password must not exceed 72 UTF-8 bytes',
      });
  }
}
