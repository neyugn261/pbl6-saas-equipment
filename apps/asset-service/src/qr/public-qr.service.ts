import { equipmentScope, equipmentWhere } from '../equipment/equipment-scope';
import {
  ConflictException,
  ServiceUnavailableException,
  BadRequestException,
  HttpException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import { assertBranchAccess, dataScope, type Principal } from '@pbl6/auth';
import { ServiceHttpClient, toPage, toSkipTake } from '@pbl6/service-kit';
import { PrismaService } from '../prisma/prisma.service';
import {
  EquipmentRepository,
  todayInVietnam,
} from '../equipment/equipment.repository';
import {
  ORGANIZATION_CLIENT,
  type OrganizationClient,
} from '../organization/organization-client';
import { inputHash } from '../model-policies/policy-hash';
import { auditContext } from '../history/audit';
import {
  type InquiryDecision,
  type InquiryQuery,
  type PublicInquiryInput,
} from './public-qr.dto';

const missing = () =>
  new NotFoundException({
    code: 'PUBLIC_QR_UNAVAILABLE',
    message: 'This public QR is unavailable',
  });
const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
function types(model: { category: string | null; name: string }) {
  const groups: [RegExp, string[]][] = [
    [/điều h[oò]a|máy lạnh/i, ['Không làm lạnh', 'Chảy nước']],
    [/tủ lạnh|tủ đông/i, ['Không làm lạnh', 'Đóng tuyết']],
    [/máy giặt/i, ['Không vắt', 'Không xả nước']],
    [/lọc nước/i, ['Không ra nước', 'Nước có mùi lạ']],
    [/nóng lạnh|nước nóng/i, ['Không làm nóng', 'Rò nước']],
    [/tivi|ti vi/i, ['Mất hình', 'Mất tiếng']],
    [/quạt/i, ['Không quay', 'Gió yếu']],
  ];
  return [
    ...(groups.find(([r]) => r.test(model.category + ' ' + model.name))?.[1] ??
      []),
    'Không hoạt động',
    'Tiếng ồn bất thường',
    'Có khói hoặc rò điện',
    'Sự cố khác',
  ];
}
const openInquiryStatuses = ['NEW', 'ACKNOWLEDGED'] as const;
const normalizeDescription = (value: string) =>
  value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi-VN');
@Injectable()
export class PublicQrService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    private readonly equipment: EquipmentRepository,
    @Inject(ORGANIZATION_CLIENT)
    private readonly organization: OrganizationClient,
  ) {}
  private sign(value: string) {
    return createHmac(
      'sha256',
      this.config.getOrThrow<string>('JWT_ACCESS_SECRET'),
    )
      .update(`pbl6.public-qr-intake.v1:${value}`)
      .digest('base64url');
  }
  async settings(p: Principal, id: string) {
    const eq = await this.db.equipment.findFirst({
      where: { ...equipmentWhere(equipmentScope(p)), id },
    });
    if (!eq) throw missing();
    const site = await this.organization.getSite(
      eq.customerId,
      eq.customerSiteId,
      eq.locationId ?? undefined,
      p,
    );
    if (!site) throw missing();
    const responsible =
      eq.serviceBranchId ?? site.defaultServicingBranchId ?? eq.soldBranchId;
    assertBranchAccess(p, responsible);
    const qr = await this.db.equipmentQrCode.findFirst({
      where: { tenantId: eq.tenantId, equipmentId: id, revokedAt: null },
    });
    const enabled =
      !!qr?.publicEnabled &&
      qr.publicEquipmentVersion === eq.snapshotVersion &&
      eq.status !== 'RETIRED';
    const branchId = site.siteStatus === 'ACTIVE' ? responsible : null;
    return {
      enabled,
      hasQr: !!qr,
      eligible: eq.status !== 'RETIRED',
      routingReady: !!branchId,
      acceptingInquiries:
        enabled && !!branchId && qr?.publicBranchId === branchId,
      name: eq.displayName ?? eq.assetCode,
      publicUrl: qr
        ? new URL(
            `portal/qr/${qr.token}`,
            this.config
              .getOrThrow<string>('ASSET_QR_PORTAL_BASE_URL')
              .replace(/\/?$/, '/'),
          ).toString()
        : null,
    };
  }
  async setting(p: Principal, id: string, enabled: boolean) {
    const tenantId = dataScope(p).tenantId;
    const eq = await this.db.equipment.findFirst({
      where: { ...equipmentWhere(equipmentScope(p)), id },
    });
    if (!eq || eq.status === 'RETIRED') throw missing();
    const site = await this.organization.getSite(
      eq.customerId,
      eq.customerSiteId,
      eq.locationId ?? undefined,
      p,
    );
    if (!site) throw missing();
    const responsible =
      eq.serviceBranchId ?? site.defaultServicingBranchId ?? eq.soldBranchId;
    assertBranchAccess(p, responsible);
    const qr = await this.db.equipmentQrCode.findFirst({
      where: { tenantId, equipmentId: id, revokedAt: null },
    });
    if (!qr) throw missing();
    const updated = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id=${tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
      const current = await tx.equipment.findFirst({
        where: {
          ...equipmentWhere(equipmentScope(p)),
          id,
          serviceBranchId: eq.serviceBranchId,
          snapshotVersion: eq.snapshotVersion,
          status: { not: 'RETIRED' },
        },
      });
      if (!current)
        throw new ConflictException({
          code: 'EQUIPMENT_CHANGED',
          message: 'Reload equipment before enabling public access',
        });
      const changed = await tx.equipmentQrCode.updateMany({
        where: { id: qr.id, tenantId, revokedAt: null },
        data: {
          publicEnabled: enabled,
          publicBranchId:
            enabled && site.siteStatus === 'ACTIVE' ? responsible : null,
          publicEquipmentVersion: eq.snapshotVersion,
        },
      });
      if (!changed.count) throw missing();
      await tx.equipmentHistory.create({
        data: {
          tenantId,
          equipmentId: id,
          eventType: enabled ? 'PUBLIC_QR_ENABLED' : 'PUBLIC_QR_DISABLED',
          referenceType: 'QR_CODE',
          referenceId: qr.id,
          ...auditContext(current, p.userId, p.roles),
          changes: {
            publicEnabled: { before: qr.publicEnabled, after: enabled },
          },
        },
      });
      return {
        enabled,
        publicUrl: enabled
          ? new URL(
              `portal/qr/${qr.token}`,
              this.config
                .getOrThrow<string>('ASSET_QR_PORTAL_BASE_URL')
                .replace(/\/?$/, '/'),
            ).toString()
          : null,
      };
    });
    return updated;
  }
  private async load(token: string) {
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw missing();
    const qr = await this.db.equipmentQrCode.findFirst({
      where: { token, revokedAt: null, publicEnabled: true },
      include: { equipment: { include: { model: true } } },
    });
    if (
      !qr ||
      qr.equipment.status === 'RETIRED' ||
      qr.publicEquipmentVersion !== qr.equipment.snapshotVersion
    )
      throw missing();
    return qr;
  }
  async lookup(token: string, browserId?: string) {
    const qr = await this.load(token),
      day = todayInVietnam();
    const warranty = await this.equipment.warrantyAt(
      qr.tenantId,
      qr.equipmentId,
      day,
    );
    const cooldowns: Record<string, number> = {};
    if (browserId && /^[a-f0-9-]{36}$/i.test(browserId)) {
      const browserHash = digest(qr.equipmentId + browserId);
      const filter = {
        browserHash,
        createdAt: { gt: new Date(Date.now() - 900000) },
      };
      const rows = await this.db.publicQrInquiry.findMany({
        where: {
          tenantId: qr.tenantId,
          equipmentId: qr.equipmentId,
          OR: [filter, { reports: { some: filter } }],
        },
        select: {
          issueType: true,
          browserHash: true,
          createdAt: true,
          reports: { where: filter, select: { createdAt: true } },
        },
      });
      for (const row of rows)
        if (row.issueType) {
          const last = Math.max(
            row.browserHash === browserHash ? row.createdAt.getTime() : 0,
            ...row.reports.map((r) => r.createdAt.getTime()),
          );
          cooldowns[row.issueType] = Math.max(
            cooldowns[row.issueType] ?? 0,
            last + 900000 - Date.now(),
          );
        }
    }
    return {
      ...(browserId ? { cooldowns } : {}),
      issueTypes: types(qr.equipment.model),
      openIssues: qr.publicBranchId
        ? (
            await this.db.publicQrInquiry.findMany({
              where: {
                tenantId: qr.tenantId,
                equipmentId: qr.equipmentId,
                customerId: qr.equipment.customerId,
                customerSiteId: qr.equipment.customerSiteId,
                branchId: qr.publicBranchId,
                status: 'NEW',
                issueType: {
                  in: types(qr.equipment.model).filter(
                    (t) => t !== 'Sự cố khác',
                  ),
                },
              },
              select: { issueType: true },
              distinct: ['issueType'],
            })
          ).map((r) => r.issueType)
        : [],
      name: qr.equipment.model.name,
      model: qr.equipment.model.modelCode,
      warrantyStatus: !warranty
        ? 'NO_WARRANTY'
        : warranty.endDate.toISOString().slice(0, 10) >= day
          ? 'IN_WARRANTY'
          : 'OUT_OF_WARRANTY',
      ...(qr.publicBranchId
        ? this.inquiryForm(qr.id)
        : { formToken: null, formExpiresAt: null }),
      notice:
        'Warranty eligibility is assessed after verification; submitting this form does not create a Work Order.',
    };
  }
  private inquiryForm(qrId: string) {
    const expiresAt = Date.now() + 15 * 60 * 1000;
    const body = Buffer.from(
      JSON.stringify({
        qrId,
        exp: expiresAt,
        nonce: randomBytes(24).toString('base64url'),
      }),
    ).toString('base64url');
    return {
      formToken: `${body}.${this.sign(body)}`,
      formExpiresAt: new Date(expiresAt).toISOString(),
    };
  }
  async track(token: string, code: string) {
    const qr = await this.load(token);
    const tokenHash = digest(code);
    const row = await this.db.publicQrInquiry.findFirst({
      where: {
        tenantId: qr.tenantId,
        equipmentId: qr.equipmentId,
        OR: [{ tokenHash }, { reports: { some: { tokenHash } } }],
      },
      select: { issueType: true, status: true, resolvedAt: true },
    });
    if (!row) throw missing();
    return row;
  }
  async inquire(token: string, input: PublicInquiryInput) {
    const qr = await this.load(token);
    if (!qr.publicBranchId) throw missing();
    const [body, signature, extra] = input.formToken.split('.');
    const expected = this.sign(body ?? ''),
      actual = signature ?? '';
    if (
      extra ||
      !/^[A-Za-z0-9_-]+$/.test(body ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/.test(actual) ||
      !timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
    )
      throw missing();
    let decoded: { qrId: string; exp: number; nonce: string };
    try {
      decoded = JSON.parse(Buffer.from(body, 'base64url').toString());
    } catch {
      throw missing();
    }
    if (
      decoded.qrId !== qr.id ||
      !Number.isSafeInteger(decoded.exp) ||
      typeof decoded.nonce !== 'string'
    )
      throw missing();
    if (
      input.issueType &&
      (!types(qr.equipment.model).includes(input.issueType) || !input.browserId)
    )
      throw new BadRequestException();
    const browserHash = input.browserId
      ? digest(qr.equipmentId + input.browserId)
      : null;
    if (input.action && (!input.issueType || !input.browserId))
      throw new BadRequestException();
    if (input.action === 'CONFIRM') {
      if (input.contactName || input.contactPhone || input.description)
        throw new BadRequestException();
      input.description = 'Xác nhận cùng gặp sự cố';
    }
    const code =
      'QR-' +
      digest(this.sign('receipt:' + input.formToken))
        .slice(0, 16)
        .toUpperCase()
        .match(/.{4}/g)!
        .join('-');
    const receipt = (id: string) => ({
      reference: input.action ? code : id,
      status: 'PENDING_VERIFICATION',
    });
    const tokenHash = input.action ? digest(code) : digest(input.formToken),
      requestHash = inputHash({
        ...(input.action ? { action: input.action } : {}),
        ...(input.issueType ? { issueType: input.issueType } : {}),
        contactName: input.contactName,
        contactPhone: input.contactPhone,
        description: input.description,
      });
    return this.db.$transaction(async (tx) => {
      // Same lock order as revoke/rotation; a form cannot create an inquiry after revocation commits.
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id=${qr.tenantId}::uuid AND id=${qr.equipmentId}::uuid FOR UPDATE`;
      const active = await tx.equipmentQrCode.findFirst({
        where: { id: qr.id, publicEnabled: true, revokedAt: null },
        include: { equipment: true },
      });
      if (
        !active?.publicBranchId ||
        active.equipment.status === 'RETIRED' ||
        active.equipment.snapshotVersion !== active.publicEquipmentVersion
      )
        throw missing();
      const existing = await tx.publicQrInquiry.findUnique({
        where: { tokenHash },
      });
      if (existing) {
        if (existing.requestHash !== requestHash)
          throw new ConflictException({
            code: 'FORM_ALREADY_SUBMITTED',
            message: 'This form was already used',
          });
        return receipt(existing.id);
      }
      const replay = await tx.publicQrReport.findUnique({
        where: { tokenHash },
      });
      if (replay) {
        if (replay.requestHash !== requestHash)
          throw new ConflictException('Form already used');
        return receipt(replay.id);
      }
      if (decoded.exp < Date.now() || decoded.exp > Date.now() + 16 * 60 * 1000)
        throw missing();
      const scope = {
        tenantId: qr.tenantId,
        equipmentId: qr.equipmentId,
        customerId: active.equipment.customerId,
        customerSiteId: active.equipment.customerSiteId,
      };
      if (browserHash) {
        const createdAt = { gt: new Date(Date.now() - 900000) };
        if (
          await tx.publicQrInquiry.findFirst({
            where: {
              ...scope,
              issueType: input.issueType ?? null,
              OR: [
                { browserHash, createdAt },
                { reports: { some: { browserHash, createdAt } } },
              ],
            },
          })
        )
          throw new HttpException(
            { code: 'QR_BROWSER_WAIT', message: 'Please wait 15 minutes' },
            429,
          );
      }
      if (input.issueType && input.issueType !== 'Sự cố khác') {
        const group = await tx.publicQrInquiry.findFirst({
          where: {
            ...scope,
            branchId: active.publicBranchId,
            issueType: input.issueType,
            status: 'NEW',
          },
        });
        if (group) {
          const report = await tx.publicQrReport.create({
            data: {
              inquiryId: group.id,
              browserHash,
              tokenHash,
              requestHash,
              description: input.description,
              contactName: input.contactName,
              contactPhone: input.contactPhone,
            },
          });
          return receipt(report.id);
        }
      }
      if (input.action === 'DETAILS' || input.action === 'CONFIRM')
        throw new ConflictException({
          code: 'QR_GROUP_CLOSED',
          message: 'Reload QR',
        });
      // Anonymous QR reports do not have an account identity. Treat the same
      // normalized description for the same equipment as one open report.
      // The equipment lock above makes this check safe for concurrent submits.
      const openReports = await tx.publicQrInquiry.findMany({
        where: {
          ...scope,
          branchId: active.publicBranchId,
          issueType: input.issueType ?? null,
          status: { in: input.issueType ? ['NEW'] : [...openInquiryStatuses] },
        },
        select: { id: true, description: true },
        take: 25,
        orderBy: { createdAt: 'desc' },
      });
      const duplicate = openReports.find(
        (row) =>
          normalizeDescription(row.description) ===
          normalizeDescription(input.description),
      );
      if (duplicate)
        throw new ConflictException({
          code: 'PUBLIC_QR_DUPLICATE_OPEN_INQUIRY',
          message: 'This equipment already has the same open report',
        });
      const created = await tx.publicQrInquiry.create({
        data: {
          ...scope,
          branchId: active.publicBranchId,
          browserHash,
          issueType: input.issueType,
          tokenHash,
          requestHash,
          contactName: input.contactName,
          contactPhone: input.contactPhone,
          description: input.description,
        },
      });
      return receipt(created.id);
    });
  }
  async list(p: Principal, query: InquiryQuery) {
    const where = {
      ...this.reviewScope(p),
      ...(query.siteId ? { AND: [{ customerSiteId: query.siteId }] } : {}),
      status: query.status,
    };
    const [rows, total] = await this.db.$transaction([
      this.db.publicQrInquiry.findMany({
        where,
        include: {
          equipment: { select: { assetCode: true, displayName: true } },
          reports: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              description: true,
              contactName: true,
              contactPhone: true,
              createdAt: true,
            },
          },
        },
        ...toSkipTake(query),
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      }),
      this.db.publicQrInquiry.count({ where }),
    ]);
    const since = new Date(Date.now() - 3600000);
    const recent = await this.db.publicQrInquiry.findMany({
      where: {
        ...where,
        status: undefined,
        OR: [
          { createdAt: { gte: since } },
          { reports: { some: { createdAt: { gte: since } } } },
        ],
        equipmentId: { in: rows.map((r) => r.equipmentId) },
      },
      select: {
        equipmentId: true,
        createdAt: true,
        _count: {
          select: { reports: { where: { createdAt: { gte: since } } } },
        },
      },
    });
    const counts = new Map<string, number>();
    for (const r of recent)
      counts.set(
        r.equipmentId,
        (counts.get(r.equipmentId) ?? 0) +
          r._count.reports +
          Number(r.createdAt >= since),
      );
    return toPage(
      rows.map(
        ({
          branchId: _branch,
          tenantId: _tenant,
          customerId: _customer,
          tokenHash: _tokenHash,
          requestHash: _requestHash,
          browserHash: _browser,
          ...row
        }) => ({
          ...row,
          reportCount: 1 + row.reports.length,
          reviewSpam: (counts.get(row.equipmentId) ?? 0) > 10,
        }),
      ),
      total,
      query,
    );
  }
  private reviewScope(p: Principal) {
    const { tenantId, customerId, customerSiteId } = dataScope(p);
    if (
      p.userType !== 'CUSTOMER' ||
      !customerId ||
      !p.permissions.has('issue_report:review') ||
      !(
        p.roles.includes('CUSTOMER_ADMIN') ||
        (p.roles.includes('CUSTOMER_SITE_MANAGER') && customerSiteId)
      )
    )
      throw new ForbiddenException();
    return {
      tenantId,
      customerId,
      customerSiteId,
      equipment: { customerId, customerSiteId },
    };
  }

  async forwardContext(p: Principal, id: string) {
    const row = await this.db.publicQrInquiry.findFirst({
      where: { ...this.reviewScope(p), id, status: 'FORWARDING' },
      select: {
        equipmentId: true,
        customerSiteId: true,
        issueType: true,
        resolutionNote: true,
        forwardPriority: true,
      },
    });
    if (!row) throw new NotFoundException();
    return row;
  }

  async decide(p: Principal, id: string, input: InquiryDecision) {
    const where = { ...this.reviewScope(p), id };
    const forwarding = input.status === 'FORWARD';
    const row = await this.db.$transaction(async (tx) => {
      const initial = await tx.publicQrInquiry.findFirst({ where });
      if (!initial) throw new NotFoundException();
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id=${where.tenantId}::uuid AND id=${initial.equipmentId}::uuid FOR UPDATE`;
      const current = await tx.publicQrInquiry.findFirst({ where });
      if (!current) throw new NotFoundException();
      if (forwarding && ['FORWARDING', 'FORWARDED'].includes(current.status))
        return current;
      if (
        current.status !== 'NEW' &&
        !(
          current.status === 'ACKNOWLEDGED' &&
          (forwarding || input.status === 'CLOSED_INTERNAL')
        )
      )
        throw new ConflictException({
          code: 'INQUIRY_ALREADY_HANDLED',
          message: 'Báo lỗi đã được xử lý. Hãy cập nhật danh sách.',
        });
      return tx.publicQrInquiry.update({
        where: { id },
        data: {
          status: forwarding ? 'FORWARDING' : input.status,
          resolutionNote: input.note,
          forwardPriority: forwarding ? input.priority : null,
          resolvedBy: p.userId,
          resolvedAt: new Date(),
        },
      });
    });
    if (!forwarding || row.serviceRequestId)
      return { id, status: row.status, serviceRequestId: row.serviceRequestId };
    try {
      const client = new ServiceHttpClient({
        name: 'service-request-service',
        baseUrl: this.config.getOrThrow<string>('SERVICE_REQUEST_SERVICE_URL'),
      });
      const result = await client.post<{ serviceRequestId: string }>(
        '/issue-reports/public-qr/' + id + '/forward',
        {},
        { accessToken: p.accessToken },
      );
      if (!result.serviceRequestId) throw new Error('Missing service request');
      await this.db.publicQrInquiry.updateMany({
        where: { ...where, status: 'FORWARDING' },
        data: {
          status: 'FORWARDED',
          serviceRequestId: result.serviceRequestId,
          resolvedAt: new Date(),
        },
      });
      return {
        id,
        status: 'FORWARDED',
        serviceRequestId: result.serviceRequestId,
      };
    } catch {
      throw new ServiceUnavailableException(
        'Chưa xác nhận được kết quả chuyển. Mở mục Chờ chuyển để thử lại cùng hồ sơ.',
      );
    }
  }
}
