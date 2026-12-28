import { equipmentScope, equipmentWhere } from '../equipment/equipment-scope';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { type Principal } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import {
  ORGANIZATION_CLIENT,
  type OrganizationClient,
} from '../organization/organization-client';
import { dateString } from '../equipment/equipment.repository';
import type { SellerTerms } from './seller-terms';
import type { SellerQueueQuery } from './seller-intake.dto';
type SellerWorkflow = { phase: string };
const conflict = (message: string) =>
  new ConflictException({ code: 'SELLER_INTAKE_CONFLICT', message });
@Injectable()
export class SellerIntakeService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
    @Inject(ORGANIZATION_CLIENT)
    private readonly organization: OrganizationClient,
  ) {}
  private client(service: 'IDENTITY' | 'ORGANIZATION') {
    return new ServiceHttpClient({
      name: `${service.toLowerCase()}-service`,
      baseUrl: this.config.getOrThrow<string>(`${service}_SERVICE_URL`),
    });
  }
  async resolve(p: Principal, rows: Record<string, unknown>[]) {
    const text = (row: Record<string, unknown>, field: string) =>
      typeof row[field] === 'string' ? row[field].trim() : '';
    const unique = (items: string[]) => [...new Set(items.filter(Boolean))];
    const references = await this.client('ORGANIZATION').request<{
      customers: { id: string; code: string }[];
      sites: { id: string; customerCode: string; code: string }[];
      locations: {
        id: string;
        customerCode: string;
        siteCode: string;
        code: string;
      }[];
    }>('POST', '/lookups/batch', {
      accessToken: p.accessToken,
      body: {
        customerCodes: unique(rows.map((row) => text(row, 'customerCode'))),
        sites: [
          ...new Map(
            rows.map((row) => [
              `${text(row, 'customerCode')}\0${text(row, 'siteCode')}`,
              {
                customerCode: text(row, 'customerCode'),
                code: text(row, 'siteCode'),
              },
            ]),
          ).values(),
        ],
        ...(rows.some((row) => text(row, 'locationCode'))
          ? {
              locations: rows
                .filter((row) => text(row, 'locationCode'))
                .map((row) => ({
                  customerCode: text(row, 'customerCode'),
                  code: text(row, 'siteCode'),
                  locationCode: text(row, 'locationCode'),
                })),
            }
          : {}),
      },
    });
    const results = [],
      errors = [];
    for (const [index, row] of rows.entries()) {
      const customer = references.customers.find(
        (item) => item.code === text(row, 'customerCode'),
      );
      const site = references.sites.find(
        (item) =>
          item.customerCode === text(row, 'customerCode') &&
          item.code === text(row, 'siteCode'),
      );
      const location = references.locations.find(
        (item) =>
          item.customerCode === text(row, 'customerCode') &&
          item.siteCode === text(row, 'siteCode') &&
          item.code === text(row, 'locationCode'),
      );
      const data = (row.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data : {}) as Record<string, unknown>;
      const catalog = data.modelCatalog;
      const models = catalog ? [] : await this.db.equipmentModel.findMany({
        where: {
          tenantId: equipmentScope(p).tenantId,
          status: 'ACTIVE',
          modelCode: text(row, 'modelCode'),
          manufacturerRef: {
            code: text(row, 'manufacturerCode'),
            reviewRequired: false,
          },
          categoryRef: {
            code: text(row, 'categoryCode'),
            reviewRequired: false,
          },
        },
        take: 2,
      });
      if (
        !customer ||
        !site ||
        (!catalog && models.length !== 1) ||
        (text(row, 'locationCode') && !location)
      ) {
        errors.push({
          row: Number(row.sourceRow) || index + 2,
          sheet: 'Thiết bị bàn giao',
          column:
            'customerCode,siteCode,locationCode,manufacturerCode,categoryCode,modelCode',
          valid: false,
          classification: 'MISSING_INFORMATION',
          message:
            'Không ánh xạ được mã nghiệp vụ duy nhất trong phạm vi tenant/customer.',
          suggestion:
            'Đối chiếu catalog và dữ liệu Organization, giữ đúng mã rồi nhập lại.',
        });
        continue;
      }
      results.push({
        ...data,
        sheet: 'Thiết bị bàn giao',
        sourceRow: Number(row.sourceRow) || index + 2,
        ...(catalog ? {} : { modelId: models[0].id }),
        customerId: customer.id,
        customerSiteId: site.id,
        ...(location ? { locationId: location.id } : {}),
      });
    }
    return { rows: results, errors };
  }
  async readiness(p: Principal, customerId: string) {
    if (!(await this.organization.getCustomer(customerId, p)))
      throw new NotFoundException();
    if (!p.permissions.has('user:read'))
      return {
        state: 'ADMIN_REVIEW_REQUIRED',
        ready: false,
        recipientIds: [] as string[],
      };
    const org = this.client('ORGANIZATION'),
      identity = this.client('IDENTITY');
    const memberships = await org.get<{ userId: string; status: string }[]>(
      `/customers/${customerId}/memberships`,
      { accessToken: p.accessToken },
    );
    const recipients: string[] = [];
    let invited = false,
      missingMembership = false;
    for (const membership of memberships) {
      const user = await identity.get<{
        id: string;
        tenantId: string;
        userType: string;
        status: string;
        roles: string[];
      }>(`/internal/users/${membership.userId}`, {
        accessToken: p.accessToken,
      });
      const sameAdmin =
        user.id === membership.userId &&
        user.tenantId === p.tenantId &&
        user.userType === 'CUSTOMER' &&
        user.roles.includes('CUSTOMER_ADMIN');
      if (sameAdmin && user.status === 'INVITED') invited = true;
      if (
        sameAdmin &&
        user.status === 'ACTIVE' &&
        membership.status !== 'ACTIVE'
      )
        missingMembership = true;
      if (
        membership.status === 'ACTIVE' &&
        user.id === membership.userId &&
        user.tenantId === p.tenantId &&
        user.userType === 'CUSTOMER' &&
        user.status === 'ACTIVE' &&
        user.roles.includes('CUSTOMER_ADMIN')
      )
        recipients.push(user.id);
    }
    if (recipients.length)
      return { state: 'READY', ready: true, recipientIds: recipients };
    const contacts = await org.get<{ email: string | null }[]>(
      `/customers/${customerId}/contacts`,
      { accessToken: p.accessToken },
    );
    const emails = new Set(
      contacts.map((c) => c.email?.toLowerCase()).filter(Boolean),
    );
    for (const status of ['ACTIVE', 'INVITED']) {
      for (let page = 1; ; page++) {
        const users = await identity.get<{
          items: { id: string; email: string }[];
          total: number;
        }>('/internal/users', {
          accessToken: p.accessToken,
          query: {
            role: 'CUSTOMER_ADMIN',
            userType: 'CUSTOMER',
            status,
            page,
            pageSize: 200,
          },
        });
        if (users.items.some((user) => emails.has(user.email.toLowerCase()))) {
          if (status === 'INVITED') invited = true;
          else missingMembership = true;
        }
        if (page * 200 >= users.total) break;
        if (page >= 100)
          throw conflict(
            'Directory exceeds reconciliation limit; narrow the customer contacts',
          );
      }
    }
    return {
      state: missingMembership
        ? 'MISSING_MEMBERSHIP'
        : invited
          ? 'INVITED_PENDING_ACTIVATION'
          : 'MISSING_RECIPIENT',
      ready: false,
      recipientIds: recipients,
    };
  }
  async entitlements(p: Principal, equipmentId: string) {
    const eq = await this.db.equipment.findFirst({
      where: { ...equipmentWhere(equipmentScope(p)), id: equipmentId },
      include: { registration: true },
    });
    if (
      !eq ||
      (p.userType === 'CUSTOMER' && eq.registration?.status !== 'COMPLETED')
    )
      throw new NotFoundException();
    const row = eq.registration;
    const sellerImport = row?.status === 'COMPLETED' && row.importedCommitment && p.userType === 'TENANT_STAFF';
    const importedWarranty = sellerImport ? row.warrantyPayload as { endDate?: string } | null : null;
    return {
      equipmentId,
      registrationId: row?.id,
      status: row?.status,
      workflow: row?.sellerWorkflow ?? null,
      ...(sellerImport ? { handoverDate: dateString(eq.handoverDate), warrantyEndDate: importedWarranty?.endDate ?? null } : {}),
      commitment:
        p.userType === 'CUSTOMER' ? null : (row?.importedCommitment ?? null),
    };
  }
  async importedRepresentative(p: Principal, customerId: string) {
    if (!(await this.organization.getCustomer(customerId, p))) throw new NotFoundException();
    const rows = await this.db.equipmentRegistration.findMany({
      where: { tenantId: equipmentScope(p).tenantId, equipment: { ...equipmentWhere(equipmentScope(p)), customerId }, importedCommitment: { not: Prisma.DbNull } },
      select: { importedCommitment: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    const latest = rows.find(row => (row.importedCommitment as unknown as SellerTerms).customerAdmin);
    return { imported: rows.length > 0, customerAdmin: (latest?.importedCommitment as unknown as SellerTerms | undefined)?.customerAdmin ?? null };
  }
  async queue(p: Principal, q: SellerQueueQuery) {
    const rows = await this.db.equipmentRegistration.findMany({
      where: {
        tenantId: equipmentScope(p).tenantId,
        importedCommitment: { not: Prisma.DbNull },
        equipment: { ...equipmentWhere(equipmentScope(p)), customerId: q.customerId },
      },
      include: { equipment: { include: { model: true } } },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    const matches = rows.filter((row) => {
      const w = row.sellerWorkflow as unknown as SellerWorkflow | null,
        t = row.importedCommitment as unknown as SellerTerms;
      return q.state === 'UNKNOWN_WARRANTY'
        ? t.warranty.status === 'UNKNOWN'
        : q.state === 'WAITING_PLANNING'
          ? row.status === 'COMPLETED' && t.maintenance.status === 'YES'
          : q.state === 'WAITING_RECIPIENT'
            ? w?.phase === 'WAITING_RECIPIENT'
            : true;
    });
    const tasks = new Map<
      string,
      {
        customerId: string;
        count: number;
        registrationIds: string[];
        href: string;
        customerAdmin?: SellerTerms['customerAdmin'];
      }
    >();
    for (const row of matches) {
      const admin = (row.importedCommitment as unknown as SellerTerms).customerAdmin;
      if (
        (row.sellerWorkflow as unknown as SellerWorkflow | null)?.phase !==
        'WAITING_RECIPIENT' && q.state !== 'ACCOUNT_CANDIDATES'
      )
        continue;
      const c = row.equipment.customerId,
        task = tasks.get(c) ?? {
          customerId: c,
          count: 0,
          registrationIds: [],
          href: `/customers/${c}`,
        };
      task.count++;
      task.registrationIds.push(row.id);
      if (admin && !task.customerAdmin) task.customerAdmin = admin;
      tasks.set(c, task);
    }
    return {
      total: matches.length,
      page: q.page,
      pageSize: q.pageSize,
      items: matches.slice((q.page - 1) * q.pageSize, q.page * q.pageSize),
      accountTasks: [...tasks.values()],
    };
  }
}
