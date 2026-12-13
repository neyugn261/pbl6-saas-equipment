import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { isUUID } from 'class-validator';
import { ServiceHttpClient, toPage, toSkipTake } from '@pbl6/service-kit';
import type { Principal } from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
import { conflict, notFound, unprocessable } from '../common/errors';
import { TenantsRepository } from '../tenants/tenants.repository';
import { TenantContractsService } from '../tenants/tenant-contracts.service';
import type {
  ApplicantDto,
  ApproveRequestDto,
  PublicRequestDto,
  RejectRequestDto,
  RequestQueryDto,
  ReviewRequestDto,
} from './onboarding.dto';

const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value));
const tax = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');
function fingerprint(value: object) {
  const stable = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(stable)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .filter(([, x]) => x !== undefined)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, stable(x)]),
          )
        : v;
  return createHash('sha256')
    .update(JSON.stringify(stable(value)))
    .digest('hex');
}
function plainText(input: object) {
  if (
    Object.values(input).some(
      (v) =>
        typeof v === 'string' &&
        (/[<>]/.test(v) || v.includes(String.fromCharCode(0))),
    )
  )
    throw unprocessable(
      'PLAIN_TEXT_REQUIRED',
      'Chỉ nhập văn bản thuần, không chứa HTML',
    );
}

@Injectable()
export class OnboardingService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly tenants: TenantsRepository,
    private readonly contracts: TenantContractsService,
  ) {}
  private identity() {
    return new ServiceHttpClient({
      name: 'identity',
      baseUrl: this.config.getOrThrow<string>('IDENTITY_SERVICE_URL'),
      timeoutMs: 5000,
    });
  }

  async publicPlans(query: { page: number; pageSize: number }) {
    const where = { active: true };
    const [items, total] = await this.db.$transaction([
      this.db.subscriptionPlan.findMany({
        where,
        ...toSkipTake(query),
        orderBy: { monthlyPrice: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          description: true,
          monthlyPrice: true,
          equipmentLimit: true,
          userLimit: true,
          branchLimit: true,
        },
      }),
      this.db.subscriptionPlan.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async submit(input: PublicRequestDto, key: string) {
    if (!isUUID(key))
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: 'Idempotency-Key UUID is required',
      });
    key = key.toLowerCase();
    plainText(input);
    const { website: _trap, ...payload } = input;
    const digest = fingerprint(payload);
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'subscription-submit:' + key},0))`;
      const previous = await tx.subscriptionRequest.findUnique({
        where: { idempotencyKey: key },
      });
      if (previous) {
        if (previous.fingerprint !== digest)
          throw conflict(
            'IDEMPOTENCY_CONFLICT',
            'Dữ liệu gửi lại không khớp. Kiểm tra nội dung trước khi tạo lượt gửi mới.',
          );
        return { reference: previous.reference, accepted: true };
      }
      const plan = input.interestedPlanId
        ? await tx.subscriptionPlan.findUnique({
            where: { id: input.interestedPlanId },
          })
        : null;
      if (input.interestedPlanId && !plan?.active)
        throw unprocessable(
          'PLAN_UNAVAILABLE',
          'Gói không còn cung cấp. Chọn gói khác hoặc cần tư vấn.',
        );
      // Public package fields are fixed by the active catalogue, never by the browser.
      const fixedEstimates = plan ? {
        estimatedEquipment: plan.equipmentLimit,
        estimatedUsers: plan.userLimit,
        estimatedBranches: plan.branchLimit,
      } : null;
      if (fixedEstimates && Object.entries(fixedEstimates).some(([field, expected]) =>
        payload[field as keyof typeof payload] !== undefined && payload[field as keyof typeof payload] !== expected,
      )) throw unprocessable('PLAN_CHANGED', 'Thông số gói không khớp danh mục hiện tại. Vui lòng tải lại danh mục và chọn lại gói.');
      const row = await tx.subscriptionRequest.create({
        data: {
          reference:
            'DK-' + randomUUID().slice(0, 13).replaceAll('-', '').toUpperCase(),
          idempotencyKey: key,
          fingerprint: digest,
          legalName: input.legalName,
          taxCode: tax(input.taxCode),
          adminEmail: input.adminEmail,
          contactName: input.contactName,
          contactEmail: input.email,
          original: json({ ...payload, ...fixedEstimates }),
          interestedPlanId: plan?.id,
          interestedPlanName: plan?.name,
          consentVersion: '2026-12-v1',
        },
      });
      return { reference: row.reference, accepted: true };
    });
  }

  async list(query: RequestQueryDto) {
    if (query.from && query.to && Date.parse(query.from) > Date.parse(query.to))
      throw unprocessable(
        'INVALID_DATE_RANGE',
        'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu',
      );
    const where: Prisma.SubscriptionRequestWhereInput = {
      status: query.status,
      interestedPlanId: query.planId,
      ...(query.q
        ? {
            OR: [
              'legalName',
              'taxCode',
              'adminEmail',
              'contactName',
              'contactEmail',
              'reference',
            ].map((field) => ({
              [field]: { contains: query.q, mode: 'insensitive' },
            })),
          }
        : {}),
      ...(query.from || query.to
        ? {
            createdAt: {
              ...(query.from ? { gte: new Date(query.from) } : {}),
              ...(query.to ? { lte: new Date(query.to) } : {}),
            },
          }
        : {}),
    };
    const [items, total, groups] = await this.db.$transaction([
      this.db.subscriptionRequest.findMany({
        where,
        ...toSkipTake(query),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: {
          id: true,
          reference: true,
          legalName: true,
          taxCode: true,
          contactName: true,
          contactEmail: true,
          interestedPlanName: true,
          createdAt: true,
          status: true,
          version: true,
        },
      }),
      this.db.subscriptionRequest.count({ where }),
      this.db.subscriptionRequest.groupBy({
        by: ['status'],
        _count: { id: true },
      }),
    ]);
    return {
      ...toPage(items, total, query),
      summary: Object.fromEntries(
        ['PENDING', 'PROCESSING', 'APPROVED', 'REJECTED'].map((s) => [
          s,
          groups.find((g) => g.status === s)?._count.id ?? 0,
        ]),
      ),
    };
  }

  async detail(id: string) {
    const row = await this.db.subscriptionRequest.findUnique({ where: { id } });
    if (!row)
      throw notFound(
        'SUBSCRIPTION_REQUEST_NOT_FOUND',
        'Không tìm thấy yêu cầu',
      );
    const {
      fingerprint: _fingerprint,
      approvalFingerprint: _approval,
      idempotencyKey: _key,
      invitationLease: _lease,
      ...safe
    } = row;
    return safe;
  }

  async attention(query: { page: number; pageSize: number }) {
    const where = { status: { in: ['PENDING', 'PROCESSING'] } };
    const [items, total] = await this.db.$transaction([
      this.db.subscriptionRequest.findMany({
        where,
        ...toSkipTake(query),
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          reference: true,
          legalName: true,
          status: true,
          createdAt: true,
        },
      }),
      this.db.subscriptionRequest.count({ where }),
    ]);
    return toPage(items, total, query);
  }

  async review(id: string, input: ReviewRequestDto, actor: Principal) {
    plainText(input.verified);
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id, input.version);
      await tx.subscriptionRequest.update({
        where: { id },
        data: {
          status: 'PROCESSING',
          verified: json(input.verified),
          notes: input.notes,
          reviewedBy: actor.userId,
          version: { increment: 1 },
        },
      });
      await this.audit(
        tx,
        actor.userId,
        id,
        'SUBSCRIPTION_REQUEST_REVIEWED',
        row.status,
        'PROCESSING',
      );
    });
    return this.detail(id);
  }
  async reject(id: string, input: RejectRequestDto, actor: Principal) {
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id, input.version);
      await tx.subscriptionRequest.update({
        where: { id },
        data: {
          status: 'REJECTED',
          reason: input.reason,
          reviewedBy: actor.userId,
          version: { increment: 1 },
        },
      });
      await this.audit(
        tx,
        actor.userId,
        id,
        'SUBSCRIPTION_REQUEST_REJECTED',
        row.status,
        'REJECTED',
        input.reason,
      );
    });
    return this.detail(id);
  }

  async approve(id: string, input: ApproveRequestDto, actor: Principal) {
    plainText(input.verified);
    if (
      !input.informationVerified ||
      !input.agreementConfirmed ||
      !input.contract.planId ||
      input.contract.primary === false
    )
      throw unprocessable(
        'ONBOARDING_CONFIRMATIONS_REQUIRED',
        'Cần xác minh thông tin, thỏa thuận và chọn gói/kỳ chính',
      );
    const digest = fingerprint(input);
    const current = await this.db.subscriptionRequest.findUnique({
      where: { id },
    });
    if (current?.status === 'APPROVED') {
      if (current.approvalFingerprint !== digest)
        throw conflict(
          'APPROVAL_ALREADY_RECORDED',
          'Yêu cầu đã được duyệt với điều khoản khác. Mở hồ sơ đã tạo.',
        );
      return this.detail(id);
    }
    if (
      !current ||
      current.version !== input.version ||
      current.status === 'REJECTED'
    )
      throw conflict(
        'REQUEST_VERSION_CHANGED',
        'Tải lại yêu cầu trước khi phê duyệt',
      );
    const check = await this.identity().post<{ available: boolean }>(
      '/platform/provisioning/email-check',
      { email: input.verified.adminEmail },
      { accessToken: actor.accessToken },
    );
    if (!check.available)
      throw conflict(
        'ADMIN_EMAIL_IN_USE',
        'Email đã thuộc tài khoản khác. Xác minh quản trị viên trước khi tiếp tục.',
      );
    let file: { originalname: string; buffer: Buffer } | undefined;
    if (input.attachmentBase64) {
      if (
        !input.attachmentName ||
        !/^[A-Za-z0-9+/]*={0,2}$/.test(input.attachmentBase64)
      )
        throw unprocessable('INVALID_CONTRACT_FILE', 'PDF không hợp lệ');
      file = {
        originalname: input.attachmentName,
        buffer: Buffer.from(input.attachmentBase64, 'base64'),
      };
    }
    await this.db.$transaction(async (tx) => {
      const row = await this.lock(tx, id, input.version);
      const verified = input.verified,
        normalizedTax = tax(verified.taxCode);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'subscription-tax:' + normalizedTax},0))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'subscription-email:' + verified.adminEmail.toLowerCase()},0))`;
      const duplicate = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM tenants WHERE deleted_at IS NULL AND regexp_replace(upper(coalesce(tax_code,'')), '[^A-Z0-9]', '', 'g')=${normalizedTax} LIMIT 1`;
      if (
        duplicate.length ||
        (await tx.subscriptionRequest.count({
          where: {
            status: 'APPROVED',
            adminEmail: verified.adminEmail.toLowerCase(),
          },
        }))
      )
        throw conflict(
          'ONBOARDING_DUPLICATE',
          'Doanh nghiệp hoặc quản trị viên đã được cấp. Kiểm tra hồ sơ hiện hữu.',
        );
      const tenant = await this.tenants.createWithin(
        tx,
        {
          code: input.tenantCode,
          name: verified.displayName || verified.legalName,
          legalName: verified.legalName,
          taxCode: normalizedTax,
          address: verified.address,
          email: verified.companyEmail || verified.email,
          phone: verified.companyPhone || verified.phone,
          contactName: verified.contactName,
        },
        actor.userId,
      );
      await tx.$queryRaw`SELECT id FROM subscription_plans WHERE id=${input.contract.planId}::uuid FOR UPDATE`;
      const plan = await tx.subscriptionPlan.findUnique({
        where: { id: input.contract.planId },
      });
      if (!plan?.active || plan.version !== input.planVersion)
        throw conflict(
          'PLAN_VERSION_CHANGED',
          'Giá/quota catalogue đã đổi; tải lại và xác nhận điều khoản',
        );
      const contract = await this.contracts.createWithin(
        tx,
        tenant.id,
        input.contract,
        actor.userId,
        file,
      );
      await tx.subscriptionRequest.update({
        where: { id },
        data: {
          status: 'APPROVED',
          verified: json(verified),
          adminEmail: verified.adminEmail.toLowerCase(),
          approvalFingerprint: digest,
          tenantId: tenant.id,
          contractId: contract.id,
          reviewedBy: actor.userId,
          notes: input.notes,
          version: { increment: 1 },
        },
      });
      await this.audit(
        tx,
        actor.userId,
        id,
        'SUBSCRIPTION_REQUEST_APPROVED',
        row.status,
        'APPROVED',
        undefined,
        tenant.id,
      );
    });
    // No remote work is performed while the Organization transaction is held.
    await this.invite(id, actor);
    return this.detail(id);
  }

  async invite(id: string, actor: Principal) {
    const row = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscription_requests WHERE id=${id}::uuid FOR UPDATE`;
      const row = await tx.subscriptionRequest.findUnique({ where: { id } });
      if (!row || row.status !== 'APPROVED' || !row.tenantId)
        throw conflict(
          'REQUEST_NOT_APPROVED',
          'Chỉ cấp lời mời sau khi phê duyệt',
        );
      if (row.invitationState === 'QUEUED') return null;
      if (row.invitationLease && row.invitationLease > new Date())
        throw conflict(
          'INVITATION_IN_PROGRESS',
          'Đang đối soát lời mời, vui lòng thử lại sau',
        );
      const lease = new Date(Date.now() + 30000);
      await tx.subscriptionRequest.update({
        where: { id },
        data: {
          invitationState: 'IN_PROGRESS',
          invitationLease: lease,
        },
      });
      return { ...row, invitationLease: lease };
    });
    if (!row) return this.detail(id);
    try {
      const profile = row.verified as unknown as ApplicantDto,
        base = `/platform/tenants/${row.tenantId}/admins`;
      const existing = await this.identity().get<{
        items: { id: string; email: string }[];
      }>(base, {
        accessToken: actor.accessToken,
        query: { q: profile.adminEmail, pageSize: 100 },
      });
      let user = existing.items.find(
        (u) => u.email.toLowerCase() === profile.adminEmail.toLowerCase(),
      );
      if (!user)
        user = (
          await this.identity().post<{ user: { id: string; email: string } }>(
            base,
            { fullName: profile.adminName, email: profile.adminEmail },
            { accessToken: actor.accessToken },
          )
        ).user;
      await this.db.subscriptionRequest.updateMany({
        where: {
          id,
          invitationState: 'IN_PROGRESS',
          invitationLease: row.invitationLease,
        },
        data: {
          invitationState: 'QUEUED',
          invitationUserId: user.id,
          invitationLease: null,
        },
      });
    } catch {
      await this.db.subscriptionRequest.updateMany({
        where: {
          id,
          invitationState: 'IN_PROGRESS',
          invitationLease: row.invitationLease,
        },
        data: { invitationState: 'ERROR', invitationLease: null },
      });
    }
    return this.detail(id);
  }

  private async lock(
    tx: Prisma.TransactionClient,
    id: string,
    version: number,
  ) {
    await tx.$queryRaw`SELECT id FROM subscription_requests WHERE id=${id}::uuid FOR UPDATE`;
    const row = await tx.subscriptionRequest.findUnique({ where: { id } });
    if (!row)
      throw notFound(
        'SUBSCRIPTION_REQUEST_NOT_FOUND',
        'Không tìm thấy yêu cầu',
      );
    if (
      row.version !== version ||
      !['PENDING', 'PROCESSING'].includes(row.status)
    )
      throw conflict(
        'REQUEST_VERSION_CHANGED',
        'Yêu cầu đã thay đổi hoặc đã đóng. Tải lại để đối soát.',
      );
    return row;
  }
  private audit(
    tx: Prisma.TransactionClient,
    actorId: string,
    id: string,
    action: string,
    before: string,
    after: string,
    reason?: string,
    tenantId?: string,
  ) {
    return tx.platformAudit.create({
      data: {
        actorId,
        targetId: id,
        targetType: 'SUBSCRIPTION_REQUEST',
        action,
        tenantId,
        reason,
        before: { status: before },
        after: {
          status: after,
          ...(action === 'SUBSCRIPTION_REQUEST_APPROVED'
            ? { informationVerified: true, agreementConfirmed: true }
            : {}),
        },
      },
    });
  }
}
