
import { ForbiddenException, Injectable } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { toPage, toSkipTake } from '@pbl6/service-kit';
import { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
import { conflict, notFound, unprocessable } from '../common/errors';
import { PlatformUsageService } from './platform-usage.service';
import { periodEnd, subscriptionPrice, vietnamDay } from './subscription-terms';
import { isHigherPlan, openUpgradeStatuses, reachedLimits, supportsUpgrade, tierRank } from './upgrade-policy';
import type { ApplyUpgradeDto, CancelUpgradeDto, CreateUpgradeDto, ReviewUpgradeDto, UpgradeQueryDto } from './dto/upgrade.dto';
import type { ContractFile } from './tenant-contracts.service';

const json = (value: unknown): Prisma.InputJsonValue => JSON.parse(JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item));
@Injectable()
export class UpgradeService {
  constructor(private readonly db: PrismaService, private readonly usage: PlatformUsageService) {}
  private ownTenant(actor: Principal) {
    if (actor.userType !== 'TENANT_STAFF' || !actor.roles.includes('TENANT_ADMIN') || !actor.tenantId)
      throw new ForbiddenException();
    return actor.tenantId;
  }
  private platform(actor: Principal) {
    if (actor.userType !== 'PLATFORM_STAFF' || !actor.roles.includes('PLATFORM_ADMIN')) throw new ForbiddenException();
  }
  async overview(actor: Principal) {
    const tenantId = this.ownTenant(actor);
    const report = await this.usage.read({ tenantId, page: 1, pageSize: 1 }, actor.accessToken, true);
    const row = report.items[0];
    if (!row) throw notFound('TENANT_NOT_FOUND', 'Không tìm thấy doanh nghiệp.');
    const [plans, pending] = await Promise.all([
      this.db.subscriptionPlan.findMany({ where: { active: true }, orderBy: { monthlyPrice: 'asc' } }),
      this.db.subscriptionUpgradeRequest.findFirst({ where: { tenantId, status: { in: openUpgradeStatuses } } }),
    ]);
    const reached = reachedLimits(row, row.current);
    const supported = !!row.current && supportsUpgrade(row.current.planCode);
    const targets = row.current && supported ? plans.filter(p => isHigherPlan(p, row.current!, row)) : [];
    return { usage: row, asOf: report.asOf, reached, targets, pending,
      eligible: row.tenant.status === 'ACTIVE' && supported && reached.length > 0 && targets.length > 0 && !pending };
  }
  async history(actor: Principal, query: UpgradeQueryDto) {
    return this.listRows(query, this.ownTenant(actor));
  }
  async list(actor: Principal, query: UpgradeQueryDto) {
    this.platform(actor);
    return this.listRows(query, query.tenantId);
  }
  private async listRows(query: UpgradeQueryDto, tenantId?: string) {
    const where: Prisma.SubscriptionUpgradeRequestWhereInput = { tenantId, status: query.status === 'OPEN' ? { in: openUpgradeStatuses } : query.status };
    const [items, total] = await this.db.$transaction([
      this.db.subscriptionUpgradeRequest.findMany({ where, include: { tenant: { select: { id: true, code: true, name: true } } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], ...toSkipTake(query) }),
      this.db.subscriptionUpgradeRequest.count({ where }),
    ]);
    return toPage(items.map(row => ({ ...row, proratedAdjustment: row.proratedAdjustment?.toString() ?? null })), total, query);
  }
  async create(actor: Principal, input: CreateUpgradeDto) {
    const tenantId = this.ownTenant(actor);
    const previous = await this.db.subscriptionUpgradeRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (previous) return this.retry(previous, tenantId, actor.userId, input);
    const info = await this.overview(actor);
    if (!info.eligible || !info.usage.current || info.usage.current.id !== input.sourcePeriodId)
      throw conflict('UPGRADE_NOT_ELIGIBLE', 'Gói hoặc mức sử dụng đã thay đổi, hoặc đã có đề xuất đang xử lý. Hãy tải lại.');
    return this.db.$transaction(async tx => {
      // All request and contract writes acquire the same tenant lock first.
      await tx.$queryRawUnsafe('SELECT id FROM tenants WHERE id = $1::uuid FOR UPDATE', tenantId);
      const tenant = await tx.tenant.findFirst({ where: { id: tenantId, status: 'ACTIVE', deletedAt: null } });
      if (!tenant) throw conflict('TENANT_UNAVAILABLE', 'Doanh nghiệp chưa ở trạng thái hoạt động.');
      const duplicate = await tx.subscriptionUpgradeRequest.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
      if (duplicate) return this.retry(duplicate, tenantId, actor.userId, input);
      if (await tx.subscriptionUpgradeRequest.findFirst({ where: { tenantId, status: { in: openUpgradeStatuses } } }))
        throw conflict('UPGRADE_ALREADY_OPEN', 'Doanh nghiệp đã có đề xuất đang chờ xử lý.');
      const current = await this.effective(tx, tenantId);
      if (!current || current.id !== input.sourcePeriodId || !supportsUpgrade(current.planCode) ||
          reachedLimits(info.usage, current).length === 0)
        throw conflict('SUBSCRIPTION_CHANGED', 'Gói đã thay đổi. Vui lòng tải lại trước khi gửi.');
      await tx.$queryRawUnsafe('SELECT id FROM subscription_plans WHERE id = $1::uuid FOR UPDATE', input.targetPlanId);
      const target = await tx.subscriptionPlan.findUnique({ where: { id: input.targetPlanId } });
      if (!target || target.version !== input.targetPlanVersion || !isHigherPlan(target, current, info.usage))
        throw conflict('UPGRADE_PLAN_CHANGED', 'Gói đề xuất đã thay đổi hoặc không phù hợp hạn mức. Vui lòng chọn lại.');
      const row = await tx.subscriptionUpgradeRequest.create({ data: {
        tenantId, sourcePeriodId: current.id, targetPlanId: target.id, requestedBy: actor.userId,
        idempotencyKey: input.idempotencyKey, reason: input.reason, contactName: input.contactName, contactEmail: input.contactEmail,
        snapshot: json({ current: { ...current, total: Number(current.total), mrr: Number(current.mrr) },
          target, usage: { equipment: info.usage.equipment, users: info.usage.users?.total ?? null, branches: info.usage.branches },
          reached: reachedLimits(info.usage, current), observedAt: info.asOf }),
      } });
      await this.audit(tx, actor.userId, row, 'UPGRADE_REQUEST_CREATED', undefined, input.reason);
      return row;
    });
  }
  private retry<T extends { tenantId: string; requestedBy: string; sourcePeriodId: string; targetPlanId: string; reason: string; contactName: string; contactEmail: string; snapshot: unknown }>(
    row: T, tenantId: string, actorId: string, input: CreateUpgradeDto): T {
    const snapshot = row.snapshot as { target?: { version?: number } };
    if (row.tenantId !== tenantId || row.requestedBy !== actorId || row.sourcePeriodId !== input.sourcePeriodId ||
        row.targetPlanId !== input.targetPlanId || row.reason !== input.reason || row.contactName !== input.contactName ||
        row.contactEmail !== input.contactEmail || snapshot.target?.version !== input.targetPlanVersion)
      throw conflict('IDEMPOTENCY_CONFLICT', 'Mã gửi đã dùng cho nội dung khác. Vui lòng tải lại và kiểm tra lịch sử.');
    return row;
  }
  private effective(tx: Prisma.TransactionClient, tenantId: string) {
    const now = new Date(), day = new Date(vietnamDay(now));
    return tx.subscriptionPeriod.findFirst({ where: { tenantId, primary: true, cancelled: false,
      startsOn: { lte: day }, endsExclusive: { gt: day }, OR: [{ terminatedAt: null }, { terminatedAt: { gt: now } }] },
      orderBy: { startsOn: 'desc' } });
  }
  async review(actor: Principal, id: string, input: ReviewUpgradeDto) {
    this.platform(actor);
    return this.change(actor, id, input);
  }
  async cancel(actor: Principal, id: string, input: CancelUpgradeDto) {
    return this.change(actor, id, { ...input, status: 'CANCELLED', response: 'Doanh nghiệp rút đề xuất.' }, this.ownTenant(actor));
  }
  async apply(actor: Principal, id: string, input: ApplyUpgradeDto, file?: ContractFile) {
    this.platform(actor);
    if (!file || file.buffer.length > 2 * 1024 * 1024 || file.buffer.subarray(0, 5).toString() !== '%PDF-')
      throw unprocessable('INVALID_ADDENDUM_FILE', 'Cần tải phụ lục đã ký dạng PDF, tối đa 2 MiB.');
    const fileName = Array.from(file.originalname, char => {
      const code = char.charCodeAt(0);
      return code < 32 || code === 127 || char === '/' || char === '\\' ? '_' : char;
    }).slice(0, 200).join('');
    return this.db.$transaction(async tx => {
      const found = await tx.subscriptionUpgradeRequest.findUnique({ where: { id } });
      if (!found) throw notFound('UPGRADE_NOT_FOUND', 'Không tìm thấy đề xuất.');
      await tx.$queryRawUnsafe('SELECT id FROM tenants WHERE id = $1::uuid FOR UPDATE', found.tenantId);
      const old = await tx.subscriptionUpgradeRequest.findUniqueOrThrow({ where: { id } });
      if (old.version !== input.version) throw conflict('UPGRADE_VERSION_CHANGED', 'Đề xuất vừa được cập nhật. Tải lại hồ sơ.');
      if (old.status !== 'APPROVED' || !old.effectiveMode || !old.effectiveOn || old.appliedAt)
        throw conflict('UPGRADE_NOT_READY_TO_APPLY', 'Chỉ áp dụng phụ lục cho đề xuất đã duyệt và chưa được ghi nhận.');
      const signedDay = input.addendumSignedOn;
      const today = vietnamDay();
      if (signedDay > today) throw unprocessable('ADDENDUM_DATE_INVALID', 'Ngày ký phụ lục không được ở tương lai.');
      const current = await this.effective(tx, old.tenantId);
      if (!current || current.id !== old.sourcePeriodId)
        throw conflict('SUBSCRIPTION_CHANGED', 'Kỳ thuê bao nguồn đã thay đổi. Vui lòng rà soát lại điều khoản trước khi áp dụng.');
      const snapshot = old.snapshot as { target?: { code?: string; name?: string; monthlyPrice?: number; equipmentLimit?: number; userLimit?: number; branchLimit?: number } };
      const planRecord = await tx.subscriptionPlan.findUnique({ where: { id: old.targetPlanId }, select: { id: true, code: true } });
      if (!planRecord || planRecord.code !== snapshot.target?.code)
        throw conflict('UPGRADE_TARGET_UNAVAILABLE', 'Không còn tìm thấy gói trong danh mục để áp dụng phụ lục.');
      const target = {
        id: planRecord.id, code: snapshot.target.code!, name: snapshot.target.name!,
        monthlyPrice: snapshot.target.monthlyPrice!, equipmentLimit: snapshot.target.equipmentLimit!,
        userLimit: snapshot.target.userLimit!, branchLimit: snapshot.target.branchLimit!,
      };
      const source = await tx.subscriptionPeriod.findFirst({ where: { id: old.sourcePeriodId, tenantId: old.tenantId, cancelled: false, primary: true } });
      if (!source) throw conflict('UPGRADE_SOURCE_UNAVAILABLE', 'Không tìm thấy kỳ thuê bao nguồn.');
      const sourceRevision = await tx.tenantContract.findFirst({ where: { id: source.sourceRevisionId, tenantId: old.tenantId } });
      const currentContract = await tx.tenantContract.findFirst({ where: { tenantId: old.tenantId, number: source.contractNumber, current: true } });
      const base = currentContract ?? sourceRevision;
      if (!base || base.terminated) throw conflict('UPGRADE_CONTRACT_UNAVAILABLE', 'Không tìm thấy hợp đồng còn hiệu lực để lập phụ lục.');
      const upcoming = await tx.subscriptionPeriod.findFirst({ where: { tenantId: old.tenantId, contractNumber: source.contractNumber,
        primary: true, cancelled: false, startsOn: { gte: source.endsExclusive }, OR: [{ terminatedAt: null }, { terminatedAt: { gt: new Date() } }] },
        orderBy: { startsOn: 'asc' } });
      if (upcoming && +upcoming.startsOn !== +source.endsExclusive)
        throw conflict('UPGRADE_FUTURE_TERM_GAP', 'Đang có khoảng trống giữa các kỳ hợp đồng. Cần rà soát lịch kỳ trước khi áp dụng nâng cấp.');
      const now = new Date(), effectiveDay = old.effectiveMode === 'IMMEDIATE' ? today : source.endsExclusive.toISOString().slice(0, 10);
      const startsOn = new Date(effectiveDay + 'T00:00:00.000Z');
      const monthlyPrice = old.agreedMonthlyPrice!, discountBps = old.agreedDiscountBps!;
      const termMonths = old.effectiveMode === 'IMMEDIATE' ? source.months : upcoming?.months ?? source.months;
      const endExclusive = old.effectiveMode === 'IMMEDIATE' || !upcoming
        ? new Date(periodEnd(effectiveDay, termMonths).endsExclusive + 'T00:00:00.000Z')
        : upcoming.endsExclusive;
      if (+endExclusive <= +startsOn) throw unprocessable('UPGRADE_PERIOD_INVALID', 'Kỳ mới không có thời hạn hợp lệ.');
      const price = subscriptionPrice(monthlyPrice, termMonths, discountBps);
      let currentPeriod: { id: string } | undefined;
      let futurePeriod: { id: string } | undefined;
      const limitText = 'Gói ' + target.name + ': ' + target.equipmentLimit + ' thiết bị, ' + target.userLimit + ' tài khoản nội bộ, ' + target.branchLimit + ' chi nhánh.';
      const limits = [base.limits, limitText].filter(Boolean).join(String.fromCharCode(10)).slice(0, 1000);
      const createRevision = async (periodStart: Date, periodEndExclusive: Date, months: number, revision: number,
        isCurrent: boolean, attach: boolean, prorated: boolean) => {
        const endsOn = new Date(+periodEndExclusive - 86400000);
        let total = BigInt(price.total);
        if (prorated) {
          const fullDays = BigInt(Math.max(1, Math.round((+source.endsExclusive - +source.startsOn) / 86400000)));
          const remaining = BigInt(Math.max(0, Math.round((+source.endsExclusive - +periodStart) / 86400000)));
          const numerator = BigInt(monthlyPrice) * BigInt(10000 - discountBps) * BigInt(months) * remaining;
          const denominator = 10000n * fullDays;
          total = (2n * numerator + denominator) / (2n * denominator);
        }
        const contract = await tx.tenantContract.create({ data: {
          tenantId: old.tenantId, number: source.contractNumber, revision, current: isCurrent,
          platformRepresentative: base.platformRepresentative, vendorRepresentative: base.vendorRepresentative,
          signedOn: new Date(signedDay + 'T00:00:00.000Z'), startsOn: periodStart, endsOn, plan: target.code,
          scope: base.scope, limits, support: base.support, reason: 'Phụ lục ' + input.addendumNumber + ' · đề xuất nâng cấp ' + old.id,
          terminated: false, recordedBy: actor.userId,
          ...(attach ? { attachment: { create: { name: fileName || 'phu-luc-nang-cap.pdf', content: new Uint8Array(file.buffer) } } } : {}),
        } });
        await tx.platformAudit.create({ data: {
          actorId: actor.userId, tenantId: old.tenantId, action: 'CONTRACT_AMENDED', targetId: contract.id,
          targetType: 'CONTRACT', reason: 'Phụ lục ' + input.addendumNumber,
          before: { number: contract.number, revision: revision - 1 },
          after: { number: contract.number, revision, plan: target.code, startsOn: periodStart.toISOString().slice(0, 10),
            endsOn: endsOn.toISOString().slice(0, 10), addendumNumber: input.addendumNumber, attachmentName: attach ? fileName : null },
        } });
        return tx.subscriptionPeriod.create({ data: {
          tenantId: old.tenantId, contractNumber: source.contractNumber, sourceRevisionId: contract.id,
          planId: target.id, planCode: target.code, planName: target.name, listPrice: target.monthlyPrice,
          monthlyPrice, months, discountBps, total, mrr: BigInt(price.mrr),
          equipmentLimit: target.equipmentLimit, userLimit: target.userLimit, branchLimit: target.branchLimit,
          startsOn: periodStart, endsExclusive: periodEndExclusive, primary: true,
        } });
      };
      let revision = base.revision;
      if (currentContract) await tx.tenantContract.update({ where: { id: currentContract.id }, data: { current: false } });
      if (old.effectiveMode === 'IMMEDIATE') {
        await tx.subscriptionPeriod.update({ where: { id: source.id }, data: { terminatedAt: now } });
        currentPeriod = await createRevision(startsOn, source.endsExclusive, source.months, ++revision, !upcoming, !upcoming, true);
        if (upcoming) {
          await tx.subscriptionPeriod.update({ where: { id: upcoming.id }, data: { cancelled: true, terminatedAt: now } });
          futurePeriod = await createRevision(upcoming.startsOn, upcoming.endsExclusive, upcoming.months, ++revision, true, true, false);
        }
      } else {
        if (upcoming) await tx.subscriptionPeriod.update({ where: { id: upcoming.id }, data: { cancelled: true, terminatedAt: now } });
        futurePeriod = await createRevision(startsOn, endExclusive, termMonths, ++revision, true, true, false);
      }
      const applied = old.effectiveMode === 'IMMEDIATE';
      const row = await tx.subscriptionUpgradeRequest.update({ where: { id }, data: {
        status: applied ? 'COMPLETED' : 'APPROVED',
        effectiveOn: startsOn,
        proratedAdjustment: applied ? (() => {
          const fullDays = BigInt(Math.max(1, Math.round((+source.endsExclusive - +source.startsOn) / 86400000)));
          const remaining = BigInt(Math.max(0, Math.round((+source.endsExclusive - +startsOn) / 86400000)));
          const numerator = (BigInt(monthlyPrice) * BigInt(10000 - discountBps) - BigInt(source.monthlyPrice) * BigInt(10000 - source.discountBps)) * BigInt(source.months) * remaining;
          const denominator = 10000n * fullDays;
          return (2n * numerator + denominator) / (2n * denominator);
        })() : 0n,
        addendumNumber: input.addendumNumber, addendumSignedOn: new Date(signedDay + 'T00:00:00.000Z'), appliedAt: now,
        scheduledPeriodId: futurePeriod?.id ?? null, completedPeriodId: currentPeriod?.id,
        reviewedBy: actor.userId, version: { increment: 1 },
      } });
      await this.audit(tx, actor.userId, row, 'UPGRADE_REQUEST_APPLIED', old, 'Đã ghi nhận phụ lục ' + input.addendumNumber + '.');
      return { ...row, proratedAdjustment: row.proratedAdjustment?.toString() ?? null };
    });
  }
  private async change(actor: Principal, id: string, input: ReviewUpgradeDto, tenantId?: string) {
    return this.db.$transaction(async tx => {
      const found = await tx.subscriptionUpgradeRequest.findFirst({ where: { id, tenantId } });
      if (!found) throw notFound('UPGRADE_NOT_FOUND', 'Không tìm thấy đề xuất.');
      await tx.$queryRawUnsafe('SELECT id FROM tenants WHERE id = $1::uuid FOR UPDATE', found.tenantId);
      const old = await tx.subscriptionUpgradeRequest.findUniqueOrThrow({ where: { id } });
      if (old.version !== input.version) throw conflict('UPGRADE_VERSION_CHANGED', 'Đề xuất vừa được cập nhật. Vui lòng tải lại.');
      const valid = old.status === 'PENDING' ? ['PROCESSING','APPROVED','REJECTED','CANCELLED'] :
        old.status === 'PROCESSING' ? ['APPROVED','REJECTED'] :
        old.status === 'APPROVED' ? ['REJECTED','COMPLETED'] : [];
      if (!valid.includes(input.status)) throw conflict('UPGRADE_STATUS_CHANGED', 'Không thể thực hiện ở trạng thái hiện tại.');
      let approvedAt: Date | undefined;
      let effectiveMode: string | undefined;
      let effectiveOn: Date | undefined;
      let agreedMonthlyPrice: number | undefined;
      let agreedDiscountBps: number | undefined;
      let proratedAdjustment: bigint | undefined;
      if (input.status === 'APPROVED') {
        if (!['PENDING','PROCESSING'].includes(old.status) || !input.effectiveMode || !input.effectiveOn ||
            input.agreedMonthlyPrice === undefined || input.agreedDiscountBps === undefined)
          throw unprocessable('UPGRADE_APPROVAL_TERMS_REQUIRED', 'Chọn cách áp dụng, ngày hiệu lực và giá đã thống nhất trước khi duyệt.');
        const current = await this.effective(tx, old.tenantId);
        if (!current || current.id !== old.sourcePeriodId)
          throw conflict('SUBSCRIPTION_CHANGED', 'Kỳ thuê bao đã thay đổi. Tải lại đề xuất trước khi duyệt.');
        const snapshot = old.snapshot as { target?: { code?: string; version?: number; monthlyPrice?: number } };
        await tx.$queryRawUnsafe('SELECT id FROM subscription_plans WHERE id = $1::uuid FOR UPDATE', old.targetPlanId);
        const approvedPlan = await tx.subscriptionPlan.findUnique({ where: { id: old.targetPlanId } });
        if (!approvedPlan || !approvedPlan.active || approvedPlan.version !== snapshot.target?.version)
          throw conflict('UPGRADE_PLAN_CHANGED', 'Gói đích đã thay đổi sau khi gửi đề xuất. Hãy xác nhận lại phiên bản gói trước khi duyệt.');
        const rank = tierRank(snapshot.target?.code ?? '');
        if (!rank || rank <= tierRank(current.planCode))
          throw unprocessable('UPGRADE_TARGET_INVALID', 'Gói đích không còn cao hơn gói đang có hiệu lực.');
        const nowDay = vietnamDay();
        const selectedDay = input.effectiveOn;
        if (input.effectiveMode === 'IMMEDIATE' && selectedDay !== nowDay)
          throw unprocessable('UPGRADE_EFFECTIVE_DATE_INVALID', 'Nâng cấp ngay phải có hiệu lực từ hôm nay.');
        if (input.effectiveMode === 'NEXT_TERM' && selectedDay !== current.endsExclusive.toISOString().slice(0,10))
          throw unprocessable('UPGRADE_EFFECTIVE_DATE_INVALID', 'Kỳ tiếp theo phải bắt đầu đúng ngày hết kỳ hiện tại.');
        const targetNet = BigInt(input.agreedMonthlyPrice) * BigInt(10000-input.agreedDiscountBps);
        const oldNet = BigInt(current.monthlyPrice) * BigInt(10000-current.discountBps);
        let estimate = 0n;
        if(input.effectiveMode==='IMMEDIATE') {
          const remainingDays=Math.max(0,Math.round((+current.endsExclusive-new Date(selectedDay+'T00:00:00Z').getTime())/86400000));
          const totalDays=Math.max(1,Math.round((+current.endsExclusive-+current.startsOn)/86400000));
          const numerator=(targetNet-oldNet)*BigInt(current.months)*BigInt(remainingDays);
          estimate=(2n*numerator+BigInt(10000*totalDays))/(2n*BigInt(10000*totalDays));
        }
        approvedAt=new Date(); effectiveMode=input.effectiveMode; effectiveOn=new Date(selectedDay);
        agreedMonthlyPrice=input.agreedMonthlyPrice; agreedDiscountBps=input.agreedDiscountBps; proratedAdjustment=estimate;
      }
      let completedPeriodId: string | undefined;
      if (input.status === 'COMPLETED') {
        const current = await this.effective(tx, old.tenantId);
        const target = old.snapshot as { target?: { code?: string } };
        const rank = tierRank(target.target?.code ?? '');
        if (!old.appliedAt || !old.addendumNumber || !current || !rank || current.id === old.sourcePeriodId || tierRank(current.planCode) < rank || (old.scheduledPeriodId && current.id !== old.scheduledPeriodId))
          throw unprocessable('UPGRADE_NOT_EFFECTIVE', 'Chỉ ghi nhận hoàn tất khi hợp đồng của gói được đề xuất hoặc cao hơn đã có hiệu lực.');
        completedPeriodId = current.id;
      }
      const row = await tx.subscriptionUpgradeRequest.update({ where: { id }, data: {
        status: input.status, response: input.response, reviewedBy: tenantId ? old.reviewedBy : actor.userId,
        completedPeriodId, approvedAt, effectiveMode, effectiveOn, agreedMonthlyPrice, agreedDiscountBps, proratedAdjustment, version: { increment: 1 },
      } });
      await this.audit(tx, actor.userId, row, 'UPGRADE_REQUEST_' + input.status, old, input.response);
      return { ...row, proratedAdjustment: row.proratedAdjustment?.toString() ?? null };
    });
  }
  private audit(tx: Prisma.TransactionClient, actorId: string, row: { id: string; tenantId: string }, action: string, before?: unknown, reason?: string) {
    return tx.platformAudit.create({ data: { actorId, tenantId: row.tenantId, targetId: row.id, targetType: 'UPGRADE_REQUEST',
      action, before: before ? json(before) : undefined, after: json(row), reason } });
  }
}
