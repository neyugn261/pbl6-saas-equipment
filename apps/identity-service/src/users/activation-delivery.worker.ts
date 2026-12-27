import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  BeforeApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import type { IdentityEnv } from '../config/env.validation';
import { PrismaService } from '../prisma/prisma.service';
import { activationEmail, passwordReissueEmail } from './activation-email';
import { decryptActivationUrl } from './activation-secret';

function recoveryUrl(base: string | undefined, id: string, route: string) {
  if (!base) return '';
  const url = new URL(base);
  url.pathname = url.pathname.replace(/\/activate\/?$/, `/${route}`);
  url.hash = new URLSearchParams({ challenge: id }).toString();
  return url.href;
}

/** Private SMTP job worker; no token or URL enters logs or the event bus. */
@Injectable()
export class ActivationDeliveryWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(ActivationDeliveryWorker.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running?: Promise<void>;
  private stopping = false;

  constructor(
    private readonly config: ConfigService<IdentityEnv, true>,
    private readonly prisma: PrismaService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get('SMTP_HOST', { infer: true })) return;
    const poll = () => {
      this.running ??= this.tick().finally(() => { this.running = undefined; });
    };
    this.timer = setInterval(poll, 5_000);
    poll();
  }

  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }

  private async tick(): Promise<void> {
    try {
      // Bound work per poll so request handling is not starved by a backlog.
      for (let index = 0; !this.stopping && index < 20; index += 1) {
        const claimed = await this.prisma.$queryRaw<{ id: string }[]>`
          WITH next AS (
            SELECT id FROM activation_deliveries
            WHERE status = 'PENDING' AND available_at <= now()
            ORDER BY available_at, id FOR UPDATE SKIP LOCKED LIMIT 1
          )
          UPDATE activation_deliveries AS d
          SET attempts = attempts + 1, available_at = now() + interval '2 minutes'
          FROM next WHERE d.id = next.id RETURNING d.id`;
        if (!claimed.length) break;
        await this.deliver(claimed[0].id);
      }
    } catch (error) {
      this.logger.error({
        msg: 'Activation delivery poll failed',
        code: error instanceof Error ? error.name : 'UNKNOWN',
      });
    }
  }

  private async deliver(id: string): Promise<void> {
    const job = await this.prisma.activationDelivery.findUnique({
      where: { id },
      include: { token: true },
    });
    if (!job || job.status !== 'PENDING' || !job.ciphertext) return;
    const { purpose } = job.token;
    if (job.token.usedAt || job.token.failedAttempts >= 5 || job.token.expiresAt.getTime() <= Date.now() ||
      (purpose !== 'ACCOUNT_ACTIVATION' && job.attempts > 5)) {
      await this.prisma.activationDelivery.updateMany({
        where: { id, status: 'PENDING' },
        data: { status: 'EXPIRED', ciphertext: null },
      });
      return;
    }
    try {
      const link = decryptActivationUrl(
        job.ciphertext,
        this.config.getOrThrow('IDENTITY_ACTIVATION_ENCRYPTION_KEY', {
          infer: true,
        }),
      );
      const transport = nodemailer.createTransport({
        host: this.config.getOrThrow('SMTP_HOST', { infer: true }),
        port: this.config.get('SMTP_PORT', { infer: true }),
        secure: this.config.get('SMTP_SECURE', { infer: true }),
        requireTLS: this.config.get('SMTP_REQUIRE_TLS', { infer: true }),
        ...(this.config.get('SMTP_USER', { infer: true }) ? { auth: {
          user: this.config.get('SMTP_USER', { infer: true }),
          pass: this.config.get('SMTP_PASSWORD', { infer: true }),
        } } : {}),
        connectionTimeout: 30_000,
        greetingTimeout: 30_000,
        socketTimeout: 30_000,
      });
      try {
        const base = this.config.get('IDENTITY_ACTIVATION_URL_BASE', { infer: true });
        const forgotUrl = purpose === 'PASSWORD_RESET' ? recoveryUrl(base, job.token.id, 'forgot-password') : '';
        const message = purpose === 'PASSWORD_RESET'
          ? {
              subject: 'Mã đặt lại mật khẩu PBL6',
              text: `Mã đặt lại mật khẩu của bạn: ${link}${forgotUrl ? `\nMở trang đặt lại mật khẩu: ${forgotUrl}` : ''}\nHết hạn lúc ${job.token.expiresAt.toISOString()}. Không chia sẻ mã này. Nếu bạn không yêu cầu, hãy bỏ qua email.`,
            }
          : purpose === 'ADMIN_PASSWORD_REISSUE'
            ? passwordReissueEmail(recoveryUrl(base, job.token.id, 'reset-reissued-password'), link)
            : activationEmail(link);
        await transport.sendMail({
          from: this.config.getOrThrow('SMTP_FROM', { infer: true }),
          to: job.email,
          ...message,
        });
      } finally {
        transport.close();
      }
      const updated = await this.prisma.activationDelivery.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          status: 'SENT',
          ciphertext: null,
          sentAt: new Date(),
          lastError: null,
        },
      });
      if (updated.count) this.logger.log({ msg: 'Activation email sent', deliveryId: id });
    } catch (error) {
      const retrySeconds = Math.min(3600, 30 * 2 ** Math.min(job.attempts, 7));
      const updated = await this.prisma.activationDelivery.updateMany({
        where: { id, status: 'PENDING' },
        data: {
          availableAt: new Date(Date.now() + retrySeconds * 1000),
          lastError:
            error instanceof Error ? error.name.slice(0, 100) : 'UNKNOWN',
        },
      });
      if (!updated.count) return;
      this.logger.warn({
        msg: 'Activation email retry scheduled',
        deliveryId: id,
        attempts: job.attempts,
      });
    }
  }
}
