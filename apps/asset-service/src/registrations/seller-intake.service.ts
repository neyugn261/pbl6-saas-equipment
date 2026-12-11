import { importedWarranty } from './seller-terms';
import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { dataScope, scopeWhere, type Principal } from '@pbl6/auth';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { ServiceHttpClient, getCorrelationId } from '@pbl6/service-kit';
import {
  Prisma,
  type Equipment,
  type EquipmentRegistration,
  type EquipmentHandover,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import {
  ORGANIZATION_CLIENT,
  type OrganizationClient,
} from '../organization/organization-client';
import { auditContext, json } from '../history/audit';
import { dateString, todayInVietnam } from '../equipment/equipment.repository';
import { inputHash } from '../model-policies/policy-hash';
import {
  sellerTerms,
  maintenanceCommitment,
  sellerWarrantySnapshot,
  type SellerTerms,
} from './seller-terms';
import {
  type SellerSubmitDto,
  type SellerQueueQuery,
} from './seller-intake.dto';
import {
  invalidInput,
  warrantyChoice,
  type WarrantyChoice,
} from './registration.dto';
type Tx = Prisma.TransactionClient;
type Frozen = {
  schema: 'seller-intake.v1';
  contentVersion: 3;
  registrationId: string;
  registrationVersion: number;
  equipmentId: string;
  customerId: string;
  customerSiteId: string;
  locationId: string | null;
  assetCode: string;
  serialNumber: string;
  name: string;
  model: string;
  sellerName: string;
  customerName: string;
  siteName: string;
  siteAddress: string;
  handoverDate: string | null;
  installationDate?: string | null;
  commissionedDate?: string | null;
  terms: SellerTerms;
  warranty: WarrantyChoice;
  maintenance: ReturnType<typeof maintenanceCommitment>;
  verification: {
    signedDocument: boolean;
    reason: string;
    verifiedBy: string;
    verifiedAt: string;
  };
  hash: string;
};
export type SellerWorkflow = {
  schema: 'seller-intake.v1';
  phase: 'EXPECTED' | 'WAITING_RECIPIENT' | 'WAITING_HANDOVER' | 'COMPLETED';
  responseDays: number;
  plannedDeliveryDate?: string | null;
  frozen: Frozen;
};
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
  async load(p: Principal, id: string, tx: Tx = this.db) {
    const row = await tx.equipmentRegistration.findFirst({
      where: { tenantId: dataScope(p).tenantId, id },
      include: { equipment: { include: { model: true } } },
    });
    if (!row) throw new NotFoundException();
    return row;
  }
  private version(row: EquipmentRegistration, expected: number) {
    if (row.version !== expected)
      throw conflict('Reload the current registration version');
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
          tenantId: dataScope(p).tenantId,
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
  async submit(p: Principal, id: string, dto: SellerSubmitDto) {
    if (
      !p.permissions.has('warranty:manage') ||
      !p.permissions.has('maintenance:manage')
    )
      throw new ForbiddenException();
    const source = await this.load(p, id);
    this.version(source, dto.expectedVersion);
    if (source.status !== 'DRAFT' || source.sellerWorkflow)
      throw conflict('Use dispatch for a frozen waiting registration');
    if (!source.deliveryMethod) invalidInput('Choose STORE or CUSTOMER_SITE');
    const eq = source.equipment;
    const terms = sellerTerms(source.importedCommitment);
    const [customer, site] = await Promise.all([
      this.organization.getCustomer(eq.customerId, p),
      this.organization.getSite(
        eq.customerId,
        eq.customerSiteId,
        eq.locationId ?? undefined,
        p,
      ),
    ]);
    if (
      !customer ||
      customer.status !== 'ACTIVE' ||
      !site ||
      site.siteStatus !== 'ACTIVE'
    )
      invalidInput('Customer/site must be active');
    const actual = dateString(eq.handoverDate);
    if (terms.sellerHandoverStatus === 'PENDING' && actual)
      invalidInput('Cập nhật trạng thái do bên bán ghi nhận trước khi xác nhận ngày giao thực tế.');
    if (terms.sellerHandoverStatus === 'DELIVERED' && !actual)
      invalidInput('Bổ sung ngày giao thực tế từ chứng từ bên bán.');
    if (terms.sellerHandoverStatus === 'DELIVERED' && source.deliveryMethod === 'CUSTOMER_SITE' && !dto.signedDocument)
      invalidInput('Hồ sơ đã giao tại cơ sở cần đối chiếu biên bản ký sẵn trước khi ghi nhận hoàn tất.');
    if (!actual && !dto.plannedDeliveryDate)
      invalidInput('Record an actual or planned delivery date');
    if (actual && actual > todayInVietnam())
      invalidInput('Actual handoverDate cannot be in the future');
    if (
      dto.signedDocument &&
      (!terms.documentNo || !terms.documentDate || !terms.deliveryEvidence)
    )
      invalidInput(
        'Signed evidence requires documentNo, documentDate and deliveryEvidence',
      );
    if (dto.signedDocument && terms.documentDate! > todayInVietnam())
      invalidInput('Signed document cannot be dated in the future');
    const warranty = terms.batchCode ? importedWarranty(terms, {
      handoverDate: actual ?? undefined, purchaseDate: dateString(eq.purchaseDate) ?? undefined,
    }) : warrantyChoice(
      source.warrantyPayload ??
        (source.warrantyDecision === 'NONE'
          ? { mode: 'NONE', reason: source.warrantyReason }
          : { mode: 'UNCONFIRMED' }),
    );
    if (
      !(terms.batchCode && !actual && terms.warranty.status === 'YES' && warranty.mode === 'UNCONFIRMED') && ((terms.warranty.status === 'YES') !==
        ['CREATE', 'KEEP'].includes(warranty.mode) ||
      (terms.warranty.status === 'NO' && warranty.mode !== 'NONE') ||
      (terms.warranty.status === 'UNKNOWN' && warranty.mode !== 'UNCONFIRMED'))
    )
      invalidInput('Reconcile warranty decision with seller terms first');
    if (
      source.maintenanceDecision !==
      (terms.maintenance.status === 'NO' ? 'NONE' : 'UNCONFIRMED')
    )
      invalidInput(
        'Reconcile the seller maintenance choice; finite commitments are planned by Maintenance',
      );
    const maintenance = maintenanceCommitment(terms, actual);
    const orgSite = await this.client('ORGANIZATION').get<{
      name: string;
      address: string;
    }>(`/sites/${eq.customerSiteId}`, { accessToken: p.accessToken });
    const core = {
      schema: 'seller-intake.v1' as const,
      contentVersion: 3 as const,
      registrationId: id,
      registrationVersion: source.version,
      equipmentId: eq.id,
      customerId: eq.customerId,
      customerSiteId: eq.customerSiteId,
      locationId: eq.locationId,
      assetCode: eq.assetCode,
      serialNumber: eq.serialNumber,
      name: eq.displayName ?? eq.model.name,
      model: eq.model.name,
      sellerName: dto.sellerName.trim(),
      customerName: customer.name,
      siteName: orgSite.name,
      siteAddress: orgSite.address,
      handoverDate: actual,
      installationDate: dateString(eq.installationDate),
      commissionedDate: dateString(eq.commissionedDate),
      terms,
      warranty,
      maintenance,
      verification: {
        signedDocument: !!dto.signedDocument,
        reason: dto.reason.trim(),
        verifiedBy: p.userId,
        verifiedAt: new Date().toISOString(),
      },
    };
    const frozen: Frozen = { ...core, hash: inputHash(core) };
    const ready =
      actual && source.deliveryMethod === 'CUSTOMER_SITE' && !dto.signedDocument
        ? await this.readiness(p, eq.customerId)
        : null;
    return this.db.$transaction(
      async (tx) => {
        await this.lock(tx, p, eq.id);
        const row = await this.load(p, id, tx);
        this.version(row, dto.expectedVersion);
        if (
          row.status !== 'DRAFT' ||
          row.sellerWorkflow ||
          row.equipment.updatedAt.getTime() !== eq.updatedAt.getTime()
        )
          throw conflict('Registration/equipment changed; reload');
        const workflow: SellerWorkflow = {
          schema: 'seller-intake.v1',
          frozen,
          plannedDeliveryDate: dto.plannedDeliveryDate ?? null,
          responseDays: dto.responseDays ?? 30,
          phase: !actual
            ? 'EXPECTED'
            : ready && !ready.ready
              ? 'WAITING_RECIPIENT'
              : 'WAITING_HANDOVER',
        };
        const saved = await tx.equipmentRegistration.update({
          where: { id },
          data: {
            sellerWorkflow: json(workflow),
            policyPreview: Prisma.DbNull,
            updatedBy: p.userId,
            version: { increment: 1 },
          },
        });
        await this.audit(tx, row.equipment, p, 'SELLER_TERMS_FROZEN', {
          reason: dto.reason,
          snapshot: frozen,
        });
        if (
          workflow.phase === 'EXPECTED' ||
          workflow.phase === 'WAITING_RECIPIENT'
        )
          return saved;
        return this.send(
          tx,
          saved,
          row.equipment,
          workflow,
          p,
          source.deliveryMethod === 'STORE' || !!dto.signedDocument,
        );
      },
      { timeout: 30000 },
    );
  }
  async dispatch(p: Principal, id: string, expectedVersion: number) {
    const source = await this.load(p, id);
    this.version(source, expectedVersion);
    const workflow = source.sellerWorkflow as unknown as SellerWorkflow | null;
    if (
      !workflow ||
      workflow.phase !== 'WAITING_RECIPIENT' ||
      source.status !== 'DRAFT'
    )
      throw conflict('Only a waiting recipient can be dispatched');
    const ready = await this.readiness(p, source.equipment.customerId);
    if (!ready.ready) return { ...source, readiness: ready };
    return this.db.$transaction(async (tx) => {
      await this.lock(tx, p, source.equipmentId);
      const row = await this.load(p, id, tx);
      this.version(row, expectedVersion);
      return this.send(tx, row, row.equipment, workflow, p, false);
    });
  }
  private async lock(tx: Tx, p: Principal, id: string) {
    await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id=${dataScope(p).tenantId}::uuid AND id=${id}::uuid FOR UPDATE`;
  }
  private async send(
    tx: Tx,
    row: EquipmentRegistration,
    eq: Equipment,
    workflow: SellerWorkflow,
    p: Principal,
    complete: boolean,
  ) {
    if (
      !workflow.frozen.handoverDate ||
      eq.status === 'RETIRED' ||
      eq.status === 'IN_SERVICE'
    )
      throw conflict('Actual delivery and eligible equipment are required');
    const previous = eq.currentHandoverId
      ? await tx.equipmentHandover.findUnique({
          where: { id: eq.currentHandoverId },
        })
      : null;
    if (
      previous &&
      [
        'DRAFT',
        'PENDING_CUSTOMER_CONFIRMATION',
        'ACCEPTED',
        'ACTIVATED',
      ].includes(previous.status)
    )
      throw conflict('Resolve current handover first');
    const now = new Date(),
      id = randomUUID();
    const snapshot = {
      ...workflow.frozen,
      deliveryMethod: row.deliveryMethod,
      condition: workflow.frozen.terms.deliveryEvidence ?? 'Seller workbook',
      notes: '',
      policies: {
        warranty: workflow.frozen.warranty,
        maintenance: workflow.frozen.maintenance,
      },
    };
    const handover = await tx.equipmentHandover.create({
      data: {
        id,
        tenantId: eq.tenantId,
        equipmentId: eq.id,
        customerId: eq.customerId,
        handoverNo: `BG-${id}`,
        createdBy: p.userId,
        snapshot: json(snapshot),
        status: complete ? 'ACTIVATED' : 'PENDING_CUSTOMER_CONFIRMATION',
        submittedAt: now,
        expiresAt: new Date(now.getTime() + workflow.responseDays * 86400000),
        ...(complete
          ? { acceptedBy: p.userId, acceptedAt: now, activatedAt: now }
          : {}),
      },
    });
    if (previous)
      await tx.equipmentHandover.update({
        where: { id: previous.id },
        data: { supersededById: id },
      });
    await tx.equipment.update({
      where: { id: eq.id },
      data: { currentHandoverId: id, status: 'OUT_OF_SERVICE' },
    });
    let saved = await tx.equipmentRegistration.update({
      where: { id: row.id },
      data: {
        status: 'PENDING_CUSTOMER_CONFIRMATION',
        handoverId: id,
        submittedBy: p.userId,
        submittedAt: now,
        sellerWorkflow: json({ ...workflow, phase: 'WAITING_HANDOVER' }),
        version: { increment: 1 },
        updatedBy: p.userId,
      },
    });
    await tx.equipmentHandoverAudit.create({
      data: {
        tenantId: eq.tenantId,
        handoverId: id,
        actorId: p.userId,
        action: complete
          ? workflow.frozen.verification.signedDocument
            ? 'SIGNED_DOCUMENT_VERIFIED'
            : 'STORE_DELIVERY_VERIFIED'
          : 'SUBMITTED',
      },
    });
    if (complete) {
      await this.accept(tx, handover, eq, p, now);
      await tx.equipment.update({
        where: { id: eq.id },
        data: { status: 'ACTIVE' },
      });
      saved = await tx.equipmentRegistration.findUniqueOrThrow({
        where: { id: row.id },
      });
    } else
      await enqueueEvent(tx, Events.EquipmentHandoverChanged, {
        tenantId: eq.tenantId,
        aggregateId: id,
        payload: {
          handoverId: id,
          equipmentId: eq.id,
          customerId: eq.customerId,
          handoverNo: handover.handoverNo,
          assetCode: eq.assetCode,
          status: 'PENDING_CUSTOMER_CONFIRMATION',
          createdBy: p.userId,
          version: 1,
        },
      });
    return saved;
  }
  async accept(
    tx: Tx,
    h: EquipmentHandover,
    eq: Equipment,
    p: Principal,
    now: Date,
  ) {
    const row = await tx.equipmentRegistration.findFirst({
      where: { tenantId: eq.tenantId, equipmentId: eq.id, handoverId: h.id },
    });
    const workflow = row?.sellerWorkflow as unknown as SellerWorkflow | null;
    const frozen = h.snapshot as unknown as Frozen;
    if (
      !row ||
      !workflow ||
      inputHash({ ...workflow.frozen, hash: undefined }) !==
        workflow.frozen.hash ||
      frozen.hash !== workflow.frozen.hash ||
      frozen.registrationId !== row.id ||
      eq.customerId !== frozen.customerId ||
      eq.customerSiteId !== frozen.customerSiteId ||
      eq.locationId !== frozen.locationId ||
      eq.assetCode !== frozen.assetCode ||
      eq.serialNumber !== frozen.serialNumber ||
      dateString(eq.handoverDate) !== frozen.handoverDate ||
      (frozen.installationDate !== undefined && dateString(eq.installationDate) !== frozen.installationDate) ||
      (frozen.commissionedDate !== undefined && dateString(eq.commissionedDate) !== frozen.commissionedDate)
    )
      throw conflict('Submitted seller snapshot changed');
    let warrantyId: string | null = null;
    if (frozen.warranty.mode === 'CREATE') {
      if (
        await tx.warranty.count({
          where: {
            tenantId: eq.tenantId,
            equipmentId: eq.id,
            status: 'ACTIVE',
          },
        })
      )
        throw conflict('Existing warranty must be reconciled');
      warrantyId = (
        await tx.warranty.create({
          data: {
            tenantId: eq.tenantId,
            equipmentId: eq.id,
            startDate: new Date(frozen.warranty.startDate),
            endDate: new Date(frozen.warranty.endDate),
            warrantyType: frozen.warranty.warrantyType,
            terms: frozen.warranty.terms,
            policySnapshot: json(sellerWarrantySnapshot(frozen.terms, row.id, frozen.warranty.startDate, frozen.warranty.endDate)),
          },
        })
      ).id;
    } else if (frozen.warranty.mode === 'KEEP') {
      const warranty = await tx.warranty.findFirst({
        where: {
          id: frozen.warranty.warrantyId,
          tenantId: eq.tenantId,
          equipmentId: eq.id,
          status: 'ACTIVE',
        },
      });
      if (!warranty) throw conflict('Warranty no longer available');
      warrantyId = warranty.id;
    } else if (
      await tx.warranty.count({
        where: { tenantId: eq.tenantId, equipmentId: eq.id, status: 'ACTIVE' },
      })
    )
      throw conflict('Unexpected warranty; reconcile before acceptance');
    await tx.equipmentRegistration.update({
      where: { id: row.id },
      data: {
        status: 'COMPLETED',
        warrantyId,
        completedAt: now,
        completedBy: p.userId,
        updatedBy: p.userId,
        sellerWorkflow: json({ ...workflow, phase: 'COMPLETED' }),
        version: { increment: 1 },
      },
    });
    await this.audit(tx, eq, p, 'SELLER_HANDOVER_COMPLETED', {
      handoverId: h.id,
      snapshot: frozen,
    });
    await enqueueEvent(tx, Events.SellerEquipmentHandoverCompleted, {
      tenantId: eq.tenantId,
      aggregateId: row.id,
      correlationId: getCorrelationId(),
      payload: {
        registrationId: row.id,
        equipmentId: eq.id,
        assetCode: eq.assetCode,
        customerId: eq.customerId,
        customerSiteId: eq.customerSiteId,
        effectiveDate: frozen.handoverDate!,
        commitmentVersion: frozen.registrationVersion,
        handoverStatus: 'COMPLETED',
        snapshot: frozen as unknown as Record<string, unknown>,
      },
    });
  }
  async reopen(tx: Tx, h: EquipmentHandover) {
    await tx.equipmentRegistration.updateMany({
      where: {
        tenantId: h.tenantId,
        handoverId: h.id,
        status: 'PENDING_CUSTOMER_CONFIRMATION',
        sellerWorkflow: { not: Prisma.DbNull },
      },
      data: {
        status: 'DRAFT',
        sellerWorkflow: Prisma.DbNull,
        submittedAt: null,
        submittedBy: null,
        version: { increment: 1 },
      },
    });
  }
  async unfreeze(p: Principal, id: string, expected: number, reason: string) {
    return this.db.$transaction(async (tx) => {
      const source = await this.load(p, id, tx);
      await this.lock(tx, p, source.equipmentId);
      const row = await this.load(p, id, tx);
      this.version(row, expected);
      if (row.status !== 'DRAFT' || !row.sellerWorkflow)
        throw conflict('Only an unsent frozen receipt can be reopened');
      await this.audit(tx, row.equipment, p, 'SELLER_RECEIPT_REOPENED', {
        reason,
        prior: row.sellerWorkflow,
      });
      return tx.equipmentRegistration.update({
        where: { id },
        data: {
          sellerWorkflow: Prisma.DbNull,
          updatedBy: p.userId,
          version: { increment: 1 },
        },
      });
    });
  }
  async entitlements(p: Principal, equipmentId: string) {
    const eq = await this.db.equipment.findFirst({
      where: { ...scopeWhere(dataScope(p)), id: equipmentId },
      include: { registration: true },
    });
    if (
      !eq ||
      (p.userType === 'CUSTOMER' && eq.registration?.status !== 'COMPLETED')
    )
      throw new NotFoundException();
    const row = eq.registration;
    const sellerImport = row?.status === 'COMPLETED' && !row.handoverId && row.importedCommitment && p.userType === 'TENANT_STAFF';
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
      where: { tenantId: dataScope(p).tenantId, equipment: { customerId }, importedCommitment: { not: Prisma.DbNull } },
      select: { importedCommitment: true },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    const latest = rows.find(row => (row.importedCommitment as unknown as SellerTerms).customerAdmin);
    return { imported: rows.length > 0, customerAdmin: (latest?.importedCommitment as unknown as SellerTerms | undefined)?.customerAdmin ?? null };
  }
  async queue(p: Principal, q: SellerQueueQuery) {
    const rows = await this.db.equipmentRegistration.findMany({
      where: {
        tenantId: dataScope(p).tenantId,
        importedCommitment: { not: Prisma.DbNull },
        ...(q.customerId ? { equipment: { customerId: q.customerId } } : {}),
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
  async receipts(p: Principal, customerId: string, documentNo?: string) {
    const scope = dataScope(p);
    if (scope.customerId && scope.customerId !== customerId)
      throw new NotFoundException();
    const rows = await this.db.equipmentHandover.findMany({
      where: { tenantId: scope.tenantId, customerId, status: { not: 'DRAFT' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const items = rows.filter(
      (row) =>
        (row.snapshot as Record<string, unknown>).contentVersion === 3 &&
        (!documentNo ||
          (row.snapshot as unknown as Frozen).terms.documentNo === documentNo),
    );
    return {
      customerId,
      documentNo: documentNo ?? null,
      items: items.map((row) => ({
        id: row.id,
        version: row.version,
        status: row.status,
        snapshot: row.snapshot,
      })),
      portalPath: '/portal/equipment',
      instructions:
        'Đăng nhập portal bằng tài khoản đã được cấp. Customer Admin mở Bàn giao để đồng ý hoặc từ chối đúng phiên bản; Customer User mở Thiết bị để báo sự cố.',
    };
  }
  private audit(
    tx: Tx,
    eq: Equipment,
    p: Principal,
    eventType: string,
    changes: unknown,
  ) {
    return tx.equipmentHistory.create({
      data: {
        tenantId: eq.tenantId,
        equipmentId: eq.id,
        eventType,
        referenceType: 'EQUIPMENT_REGISTRATION',
        ...auditContext(eq, p.userId, p.roles),
        changes: json(changes),
      },
    });
  }
}
