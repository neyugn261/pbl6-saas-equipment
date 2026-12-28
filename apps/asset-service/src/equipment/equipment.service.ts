import { assertEquipmentDestination, equipmentScope } from './equipment-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { assertInScope, type Principal } from '@pbl6/auth';
import {
  DisplayNameLookup,
  toPage,
  type DisplayName,
  type Page,
} from '@pbl6/service-kit';
import type {
  Equipment,
  Prisma,
  EquipmentModel,
  Warranty,
} from '../generated/prisma/client.js';
import { historyResponse } from '../history/history.service';
import { CatalogueService } from '../catalogue/catalogue.service';
import { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import {
  ORGANIZATION_CLIENT,
  type OrganizationClient,
  type SiteRef,
} from '../organization/organization-client';
import type {
  CreateEquipmentDto,
  EquipmentFilterOptionsQueryDto,
  HistoryQueryDto,
  ListEquipmentQueryDto,
  PatchEquipmentDto,
} from './dto/equipment.dto';
import {
  dateString,
  EquipmentRepository,
  todayInVietnam,
} from './equipment.repository';

export interface WarrantyStatusResponse {
  equipmentId: string;
  date: string;
  result: 'NO_WARRANTY' | 'IN_WARRANTY' | 'OUT_OF_WARRANTY';
  warrantyId: string | null;
  endDate: string | null;
  policyVersionId: string | null;
  policySnapshot: Warranty['policySnapshot'] | null;
}

export interface EquipmentListSummary {
  active: number;
  inService: number;
  outOfService: number;
  retired: number;
  inWarranty: number;
  withoutInstallationDate: number;
}

export interface EquipmentListModel {
  id: string;
  manufacturer: string;
  modelCode: string;
  name: string;
  category: string | null;
}

export type EquipmentDisplayReference = Pick<DisplayName, 'name'> & {
  code?: string;
  address?: string;
};

function displayReference(
  row: DisplayName | undefined,
): EquipmentDisplayReference | null {
  if (!row || !row.name.trim()) return null;
  return {
    name: row.name,
    ...(row.code ? { code: row.code } : {}),
    ...(row.address ? { address: row.address } : {}),
  };
}

type RegistrationContext = {
  sellerWorkflow?: unknown;
  policyPreview?: unknown;
  id: string;
  status: string;
  deliveryMethod?: string | null;
  importedCommitment?: unknown;
};
type SellerImportSummary = {
  deliveryMethod?: string | null;
  handoverStatus?: 'DELIVERED' | 'PENDING';
  documentNo?: string;
  documentDate?: string;
  warrantyStatus: string;
  maintenanceStatus: string;
  maintenanceCount?: string;
  maintenanceDates?: string;
};

function sellerImportSummary(
  registration: RegistrationContext | null | undefined,
): SellerImportSummary | undefined {
  const terms = registration?.importedCommitment as
    import('../registrations/seller-terms').SellerTerms | null | undefined;
  if (terms?.source !== 'SELLER_WORKBOOK') return undefined;
  return {
    deliveryMethod: registration?.deliveryMethod,
    handoverStatus: terms.sellerHandoverStatus,
    documentNo: terms.documentNo,
    documentDate: terms.documentDate,
    warrantyStatus: terms.warranty?.status ?? 'UNKNOWN',
    maintenanceStatus: terms.maintenance?.status ?? 'UNKNOWN',
    maintenanceCount: terms.maintenance?.snapshot?.maintenanceCount,
    maintenanceDates: terms.maintenance?.snapshot?.fixedDates,
  };
}

export interface EquipmentResponse {
  soldBranchId?: string | null;
  serviceBranchId?: string | null;
  pendingReceipt?: boolean;
  batchCode?: string | null;
  maintenanceChoice?: {
    status: string;
    packageCode?: string;
    packageRevision?: string;
    name?: string;
    frequencyValue?: string;
    frequencyUnit?: string;
  };
  displayName: string | null;
  description: string | null;
  technicalSpecifications: Equipment['technicalSpecifications'];
  commissionedDate: string | null;
  operationalStatus: string;
  operationalStatusUpdatedAt: string | null;
  operationalStatusUpdatedBy: string | null;
  registrationStatus?: string;
  registrationId?: string | null;
  sellerImport?: SellerImportSummary;
  id: string;
  modelId: string;
  customerId: string;
  customerSiteId: string;
  locationId: string | null;
  assetCode: string;
  serialNumber: string;
  installationDate: string | null;
  purchaseDate: string | null;
  handoverDate: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export function equipmentResponse(
  row: Equipment & { registration?: RegistrationContext | null },
  customer = false,
): EquipmentResponse {
  const terms = row.registration?.importedCommitment as
    import('../registrations/seller-terms').SellerTerms | undefined;
  const imported = terms?.source === 'SELLER_WORKBOOK' ? terms : undefined;
  const maintenance = imported?.maintenance;
  return {
    ...(!customer
      ? { soldBranchId: row.soldBranchId, serviceBranchId: row.serviceBranchId }
      : {}),
    pendingReceipt:
      imported?.sellerHandoverStatus === 'PENDING' &&
      row.status === 'OUT_OF_SERVICE' &&
      !row.handoverDate &&
      row.registration?.status === 'DRAFT' &&
      !!row.registration.deliveryMethod &&
      !row.registration.sellerWorkflow &&
      !row.registration.policyPreview,
    batchCode: imported?.batchCode ?? null,
    ...(maintenance
      ? {
          maintenanceChoice: {
            status: maintenance.status,
            packageCode: maintenance.snapshot?.packageCode,
            packageRevision: maintenance.snapshot?.packageRevision,
            name: maintenance.snapshot?.scope,
            frequencyValue: maintenance.snapshot?.frequencyValue,
            frequencyUnit: maintenance.snapshot?.frequencyUnit,
          },
        }
      : {}),
    ...(!customer && 'registration' in row
      ? {
          registrationStatus: row.registration?.status ?? 'NOT_RECORDED',
          registrationId: row.registration?.id ?? null,
          sellerImport: sellerImportSummary(row.registration),
        }
      : {}),
    displayName: row.displayName ?? null,
    description: row.description ?? null,
    technicalSpecifications: row.technicalSpecifications ?? null,
    commissionedDate: dateString(row.commissionedDate ?? null),
    operationalStatus: row.operationalStatus ?? 'UNKNOWN',
    operationalStatusUpdatedAt:
      row.operationalStatusUpdatedAt?.toISOString() ?? null,
    operationalStatusUpdatedBy: customer
      ? null
      : (row.operationalStatusUpdatedBy ?? null),
    id: row.id,
    modelId: row.modelId,
    customerId: row.customerId,
    customerSiteId: row.customerSiteId,
    locationId: row.locationId,
    assetCode: row.assetCode,
    serialNumber: row.serialNumber,
    installationDate: dateString(row.installationDate),
    purchaseDate: dateString(row.purchaseDate),
    handoverDate: dateString(row.handoverDate),
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function modelResponse(row: EquipmentModel) {
  return {
    id: row.id,
    manufacturer: row.manufacturer,
    modelCode: row.modelCode,
    name: row.name,
    category: row.category,
    description: row.description,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function invalidReference(code: string): never {
  throw new UnprocessableEntityException({
    code,
    message: 'Reference cannot be validated',
  });
}

@Injectable()
export class EquipmentService {
  constructor(
    private readonly repository: EquipmentRepository,
    private readonly models: EquipmentModelRepository,
    @Inject(ORGANIZATION_CLIENT)
    private readonly organization: OrganizationClient,
    @Optional() private readonly names?: DisplayNameLookup,
    @Optional() private readonly catalogue?: CatalogueService,
  ) {}

  async filterOptions(
    principal: Principal,
    query: EquipmentFilterOptionsQueryDto,
  ) {
    return {
      models: await this.repository.filterModels(equipmentScope(principal), query),
    };
  }

  async list(
    principal: Principal,
    query: ListEquipmentQueryDto,
  ): Promise<
    Page<
      EquipmentResponse & {
        warranty: WarrantyStatusResponse;
        model: EquipmentListModel;
        customerDisplay: EquipmentDisplayReference | null;
        siteDisplay: EquipmentDisplayReference | null;
        locationDisplay: EquipmentDisplayReference | null;
      }
    > & {
      locationCounts?: Record<string, number>;
      summary: EquipmentListSummary;
    }
  > {
    if (
      principal.customerSiteId &&
      ((query.siteId && query.siteId !== principal.customerSiteId) ||
        (query.customerId && query.customerId !== principal.customerId))
    )
      throw new ForbiddenException();
    if (
      principal.userType === 'CUSTOMER' &&
      (query.registrationStatus ||
        query.deliveryMethod ||
        query.sellerHandoverStatus)
    )
      throw new ForbiddenException({
        code: 'FORBIDDEN',
        message: 'Registration progress filters are staff-only',
      });
    if (
      (query.warrantyEndFrom &&
        query.warrantyEndTo &&
        query.warrantyEndFrom > query.warrantyEndTo) ||
      (query.handoverFrom &&
        query.handoverTo &&
        query.handoverFrom > query.handoverTo) ||
      (query.installationFrom &&
        query.installationTo &&
        query.installationFrom > query.installationTo) ||
      (query.purchaseFrom &&
        query.purchaseTo &&
        query.purchaseFrom > query.purchaseTo)
    ) {
      throw new BadRequestException({
        code: 'INVALID_DATE_RANGE',
        message: 'Date range start must be on or before its end',
      });
    }
    const { rows, total, asOfDate, summary } = await this.repository.list(
      equipmentScope(principal),
      query,
    );
    const [customers, sites, locations] = this.names
      ? await Promise.all([
          principal.customerSiteId
            ? new Map<string, DisplayName>()
            : this.names.lookup(
                'customers',
                rows.map((row) => row.customerId),
                principal,
              ),
          this.names.lookup(
            'sites',
            rows.map((row) => row.customerSiteId),
            principal,
          ),
          this.names.lookup(
            'locations',
            rows.map((row) => row.locationId),
            principal,
          ),
        ])
      : [new Map(), new Map(), new Map()];
    const branchNames =
      this.names && principal.userType === 'TENANT_STAFF'
        ? await this.names.lookup(
            'branches',
            rows.flatMap((row) => [row.soldBranchId, row.serviceBranchId]),
            principal,
          )
        : new Map<string, DisplayName>();
    const page = toPage(
      rows.map((row) => ({
        ...equipmentResponse(row, principal.userType === 'CUSTOMER'),
        ...(principal.userType === 'TENANT_STAFF'
          ? {
              soldBranchDisplay: row.soldBranchId
                ? displayReference(
                    branchNames.get(row.soldBranchId.toLowerCase()),
                  )
                : null,
              serviceBranchDisplay: row.serviceBranchId
                ? displayReference(
                    branchNames.get(row.serviceBranchId.toLowerCase()),
                  )
                : null,
            }
          : {}),
        model: {
          id: row.model.id,
          manufacturer: row.model.manufacturer,
          modelCode: row.model.modelCode,
          name: row.model.name,
          category: row.model.category,
        },
        customerDisplay: displayReference(
          customers.get(row.customerId.toLowerCase()),
        ),
        siteDisplay: displayReference(
          sites.get(row.customerSiteId.toLowerCase()),
        ),
        locationDisplay: row.locationId
          ? displayReference(locations.get(row.locationId.toLowerCase()))
          : null,
        warranty: this.warrantyResponse(
          row.id,
          asOfDate,
          row.warranties[0] ?? null,
        ),
      })),
      total,
      query,
    );
    const counts = principal.customerSiteId
      ? await this.repository.locationCounts(equipmentScope(principal))
      : [];
    return {
      ...page,
      summary,
      ...(principal.customerSiteId
        ? {
            locationCounts: Object.fromEntries(
              counts.map((c) => [c.locationId ?? 'unassigned', c._count]),
            ),
          }
        : {}),
    };
  }

  private async effectiveBranch(p: Principal, id: string | null | undefined) {
    if (!id) return null;
    if (!this.organization.getBranch) return id;
    const branch = await this.organization.getBranch(id, p);
    return branch?.status === 'ACTIVE' ? id : null;
  }
  customerCounts(p: Principal, ids: string[]) {
    return this.repository.customerCounts(equipmentScope(p), ids);
  }
  async create(
    principal: Principal,
    input: CreateEquipmentDto,
  ): Promise<EquipmentResponse> {
    await this.validateCreate(principal, input);
    if (this.catalogue)
      return equipmentResponse(
        await this.catalogue.createEquipment(principal, input, this.repository),
      );
    const { tenantId } = equipmentScope(principal);
    return equipmentResponse(
      await this.repository.createWithHistory(
        tenantId,
        principal.userId,
        input,
        principal.roles,
      ),
    );
  }

  async validateCreate(
    principal: Principal,
    input: CreateEquipmentDto,
  ): Promise<SiteRef> {
    const { tenantId } = equipmentScope(principal);
    const model = await this.models.findScoped(tenantId, input.modelId);
    if (!model) invalidReference('MODEL_NOT_FOUND');
    if (model.status !== 'ACTIVE') invalidReference('MODEL_INACTIVE');
    if (this.catalogue)
      await this.catalogue.assertRegistered(
        principal,
        input.modelId,
        input.serialNumber,
      );
    return this.validateCreateDetails(principal, input);
  }

  async validateCreateDetails(
    principal: Principal,
    input: Omit<CreateEquipmentDto, 'modelId'>,
  ): Promise<SiteRef> {
    if (
      principal.userType === 'TENANT_STAFF' &&
      principal.branchId &&
      !input.soldBranchId
    )
      input.soldBranchId = principal.branchId;
    for (const id of [input.soldBranchId, input.serviceBranchId].filter(
      (x): x is string => !!x,
    )) {
      if (id === principal.branchId) continue;
      const branch = await this.organization.getBranch?.(id, principal);
      if (!branch || branch.status !== 'ACTIVE')
        invalidReference('BRANCH_NOT_ACTIVE');
      if (
        principal.branchId &&
        !principal.roles.includes('TENANT_ADMIN') &&
        id !== principal.branchId
      )
        invalidReference('BRANCH_OUT_OF_SCOPE');
    }
    await this.validateCustomer(input.customerId, principal);
    const site = await this.validateSite(
      input.customerId,
      input.customerSiteId,
      input.locationId,
      principal,
    );
    assertEquipmentDestination(principal, input.customerSiteId, input);
    if (input.displayName !== undefined && !input.displayName.trim())
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Display name cannot be blank',
      });
    if (input.purchaseDate && input.purchaseDate > todayInVietnam())
      throw new BadRequestException({
        code: 'INVALID_PURCHASE_DATE',
        message: 'Purchase date cannot be in the future',
      });
    return site;
  }

  async move(p: Principal, id: string, locationId: string) {
    const scope = equipmentScope(p);
    if (!scope.customerId) throw new ForbiddenException();
    const equipment = assertInScope(
      scope,
      await this.repository.findScoped(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    scope.customerSiteId ??= equipment.customerSiteId;
    const site = await this.organization.getSite(
      scope.customerId,
      scope.customerSiteId,
      locationId,
      p,
    );
    if (
      !site ||
      site.customerId !== scope.customerId ||
      site.siteId !== scope.customerSiteId ||
      site.siteStatus !== 'ACTIVE' ||
      site.locationId !== locationId
    )
      return invalidReference('INVALID_LOCATION');
    await this.repository.patchWithHistory(
      scope,
      id,
      p.userId,
      { locationId },
      site.siteId,
      p.roles,
      undefined,
      undefined,
      undefined,
      {
        branchId: site.defaultServicingBranchId,
        branchUsers: site.branchUsers ?? [],
      },
    );
    return this.detail(p, id);
  }

  async detail(principal: Principal, id: string) {
    const scope = equipmentScope(principal);
    const row = assertInScope(
      scope,
      await this.repository.findDetail(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    const date = todayInVietnam();
    const warranty = await this.repository.warrantyAt(scope.tenantId, id, date);
    const locations =
      row.locationId && this.names
        ? await this.names.lookup('locations', [row.locationId], principal)
        : null;
    const latest = !scope.customerId
      ? await this.repository.latestMove(scope.tenantId, id)
      : null;
    return {
      locationDisplay: displayReference(
        locations?.get(row.locationId?.toLowerCase() ?? ''),
      ),
      ...(!scope.customerId ? { lastMovedAt: latest?.occurredAt ?? null } : {}),
      ...equipmentResponse(row, principal.userType === 'CUSTOMER'),
      model: modelResponse(row.model as EquipmentModel),
      warranty: this.warrantyResponse(id, date, warranty),
      hasActiveQr: row.qrCodes.length > 0,
    };
  }

  async warrantyStatus(
    principal: Principal,
    id: string,
    date = todayInVietnam(),
  ) {
    const scope = equipmentScope(principal);
    assertInScope(
      scope,
      await this.repository.findScoped(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    const warranty = await this.repository.warrantyAt(scope.tenantId, id, date);
    return this.warrantyResponse(id, date, warranty);
  }

  private warrantyResponse(
    equipmentId: string,
    date: string,
    warranty: Warranty | null,
  ): WarrantyStatusResponse {
    const result = !warranty
      ? 'NO_WARRANTY'
      : dateString(warranty.startDate)! <= date &&
          date <= dateString(warranty.endDate)!
        ? 'IN_WARRANTY'
        : 'OUT_OF_WARRANTY';
    return {
      equipmentId,
      date,
      result,
      warrantyId: warranty?.id ?? null,
      endDate: warranty ? dateString(warranty.endDate) : null,
      policyVersionId: warranty?.policyVersionId ?? null,
      policySnapshot: warranty?.policySnapshot ?? null,
    };
  }

  async patch(
    principal: Principal,
    id: string,
    input: PatchEquipmentDto,
    expectedUpdatedAt?: string,
    sourceBatchId?: string,
    transaction?: Prisma.TransactionClient,
  ): Promise<EquipmentResponse> {
    if (
      Object.entries(input).every(
        ([key, value]) =>
          value === undefined || key === 'reason' || key === 'customerNote',
      )
    ) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'At least one equipment field is required',
      });
    }
    if (input.displayName != null && !input.displayName.trim())
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Display name cannot be blank',
      });
    if (input.operationalStatus !== undefined && !input.reason?.trim()) {
      throw new BadRequestException({
        code: 'REASON_REQUIRED',
        message: 'An operational confirmation requires a reason',
      });
    }
    if (Object.values(input).every((value) => value === undefined)) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'At least one equipment field is required',
      });
    }
    const scope = equipmentScope(principal);
    const before = assertInScope(
      scope,
      await this.repository.findScoped(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    if (before.status === 'RETIRED') {
      throw new ConflictException({
        code: 'EQUIPMENT_RETIRED',
        message: 'Retired equipment cannot be changed',
      });
    }
    if (input.purchaseDate && input.purchaseDate > todayInVietnam())
      throw new BadRequestException({
        code: 'INVALID_PURCHASE_DATE',
        message: 'Purchase date cannot be in the future',
      });
    // Skip Organization on date/status-only patches. A changed site with no
    // location clears the old location; a non-null location is checked at its effective site.
    if (input.customerSiteId !== undefined || input.locationId !== undefined) {
      await this.validateSite(
        before.customerId,
        input.customerSiteId ?? before.customerSiteId,
        input.locationId ?? undefined,
        principal,
      );
    }
    if (input.customerSiteId) assertEquipmentDestination(principal, input.customerSiteId, before);
    // A location-only PATCH was validated against this site. Detect a site
    // change between the Organization lookup and the locked database write.
    const validatedSiteId =
      input.customerSiteId === undefined && input.locationId != null
        ? before.customerSiteId
        : undefined;
    return equipmentResponse(
      await this.repository.patchWithHistory(
        scope,
        id,
        principal.userId,
        input,
        validatedSiteId,
        principal.roles,
        expectedUpdatedAt,
        sourceBatchId,
        transaction,
      ),
    );
  }

  async validateBulkPatch(
    principal: Principal,
    id: string,
    input: PatchEquipmentDto,
    expectedUpdatedAt: string,
  ) {
    const scope = equipmentScope(principal);
    const before = assertInScope(
      scope,
      await this.repository.findScoped(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    if (before.updatedAt.toISOString() !== expectedUpdatedAt)
      throw new ConflictException({
        code: 'EQUIPMENT_CHANGED',
        message:
          'Equipment changed after this file was exported; export a fresh update template.',
      });
    if (before.status === 'RETIRED')
      throw new ConflictException({
        code: 'EQUIPMENT_RETIRED',
        message: 'Retired equipment cannot be changed',
      });
    if (input.purchaseDate && input.purchaseDate > todayInVietnam())
      throw new BadRequestException({
        code: 'INVALID_PURCHASE_DATE',
        message: 'Purchase date cannot be in the future',
      });
    if (input.customerSiteId !== undefined || input.locationId !== undefined)
      await this.validateSite(
        before.customerId,
        input.customerSiteId ?? before.customerSiteId,
        input.locationId ?? undefined,
        principal,
      );
    if (input.customerSiteId) assertEquipmentDestination(principal, input.customerSiteId, before);
    return { id: before.id, assetCode: before.assetCode };
  }

  workContext(p: Principal, ids: string[]) {
    return this.repository.workContext(equipmentScope(p).tenantId, ids);
  }

  async reference(principal: Principal, id: string) {
    const scope = equipmentScope(principal);
    const row = assertInScope(
      scope,
      await this.repository.findDetail(scope, id),
      'EQUIPMENT_NOT_FOUND',
    );
    const site = await this.organization.getSite(
      row.customerId,
      row.customerSiteId,
      undefined,
      principal,
    );
    return {
      ...(principal.customerSiteId
        ? {
            equipmentName: [row.model.name, row.assetCode, row.serialNumber]
              .filter(Boolean)
              .join(' · '),
          }
        : {}),
      defaultServicingBranchId: await this.effectiveBranch(
        principal,
        row.serviceBranchId ??
          site?.defaultServicingBranchId ??
          row.soldBranchId,
      ),
      id: row.id,
      modelId: row.modelId,
      customerId: row.customerId,
      customerSiteId: row.customerSiteId,
      locationId: row.locationId,
      status: row.status,
      assetCode: row.assetCode,
      snapshotVersion: row.snapshotVersion,
      serviceSetupPending:
        !!row.registration?.deliveryMethod &&
        (row.registration.status !== 'COMPLETED' ||
          row.registration.maintenanceProvisioning === 'PENDING'),
    };
  }

  async history(principal: Principal, id: string, query: HistoryQueryDto) {
    const { rows, total } = await this.repository.history(
      equipmentScope(principal),
      id,
      query.page,
      query.pageSize,
    );
    return toPage(
      rows.map((row) =>
        historyResponse(row, principal.userType === 'CUSTOMER'),
      ),
      total,
      query,
    );
  }

  private async validateCustomer(
    customerId: string,
    principal: Principal,
  ): Promise<void> {
    const customer = await this.organization.getCustomer(customerId, principal);
    if (!customer || customer.id !== customerId) {
      invalidReference('CUSTOMER_NOT_FOUND');
    }
  }

  private async validateSite(
    customerId: string,
    siteId: string,
    locationId: string | undefined,
    principal: Principal,
  ): Promise<SiteRef> {
    const site = await this.organization.getSite(
      customerId,
      siteId,
      undefined,
      principal,
    );
    if (!site || site.customerId !== customerId || site.siteId !== siteId) {
      invalidReference('SITE_NOT_OF_CUSTOMER');
    }
    if (locationId !== undefined) {
      const located = await this.organization.getSite(
        customerId,
        siteId,
        locationId,
        principal,
      );
      if (
        !located ||
        located.customerId !== customerId ||
        located.siteId !== siteId ||
        located.locationId !== locationId
      ) {
        invalidReference('LOCATION_NOT_IN_SITE');
      }
    }
    return site;
  }
}
