import { batchCommitmentEnd, batchGroupKey, mapBatchSchedule, planningSignature } from './batch-schedule';
import { packageSchedules } from '../packages/package-schedule';
const savedSignature = (plan: { planningInputHash?: string | null; setupInputHash?: string | null }) => plan.planningInputHash ?? plan.setupInputHash ?? null;
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  assertBranchAccess,
  dataScope,
  staffBranchId,
  type Principal,
} from '@pbl6/auth';
import { validChecklist } from '@pbl6/event-contracts';
import {
  DisplayNameLookup,
  ServiceHttpClient,
  toPage,
} from '@pbl6/service-kit';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { calendarDate, dateText } from '../common/calendar';
import { changes, recordHistory } from '../common/audit';
import { lockEquipment } from '../plans/plans.repository';
import { planResponse } from '../plans/plans.service';
import {
  calculateSchedulePreview,
  type ScheduleCalculationResult,
} from './planning.calculator';
import type {
  PlanningQueueQueryDto,
  PlanningScheduleDto,
  PlanningState,
} from './planning.dto';

interface SellerIntakeItem {
  id: string;
  status: string;
  equipmentId: string;
  warrantyPayload?: { endDate?: string } | null;
  importedCommitment?: {
    source?: string;
    batchCode?: string;
    documentNo?: string;
    documentDate?: string;
    policyCode?: string;
    policyVersion?: string;
    warranty?: { status?: string; snapshot?: Record<string, string> };
    maintenance?: { status?: string; snapshot?: Record<string, string> };
  } | null;
  sellerWorkflow?: {
    phase?: 'EXPECTED' | 'WAITING_RECIPIENT' | 'WAITING_HANDOVER' | 'COMPLETED';
    plannedDeliveryDate?: string | null;
    frozen?: {
      handoverDate?: string | null;
      warranty?: { startDate?: string | null; endDate?: string | null };
      maintenance?: {
        status?: string;
        count?: number | null;
        fixedDates?: string[];
        terms?: Record<string, string>;
      };
    };
  } | null;
  equipment?: {
    id: string;
    assetCode: string;
    serialNumber: string;
    displayName?: string | null;
    customerId: string;
    customerSiteId?: string | null;
    status: string;
    handoverDate?: string | null;
    snapshotVersion?: number;
    modelId: string;
    model?: { id: string; code: string; name: string } | null;
  };
}

interface EntitlementsResponse {
  equipmentId: string;
  registrationId?: string | null;
  status?: string | null;
  handoverDate?: string | null;
  warrantyEndDate?: string | null;
  workflow?: SellerIntakeItem['sellerWorkflow'];
  commitment?: SellerIntakeItem['importedCommitment'];
}

interface AssetEquipmentInternal {
  id: string;
  customerId: string;
  customerSiteId: string | null;
  status: string;
  snapshotVersion: number;
  assetCode?: string;
  serialNumber?: string;
  displayName?: string | null;
  handoverDate?: string | null;
  modelId?: string;
}

export function resolvePlanningState(params: {
  maintenanceStatus: string | null;
  plans: { status: string }[];
}): PlanningState {
  const { maintenanceStatus, plans } = params;
  if (plans.some((p) => p.status === 'ACTIVE')) return 'ACTIVE';
  if (plans.some((p) => p.status === 'AWAITING_HANDOVER')) return 'PREPARED';
  if (plans.some((p) => p.status === 'PAUSED' || p.status === 'INACTIVE')) {
    return 'INACTIVE';
  }
  if (maintenanceStatus === 'NO') return 'NO_PACKAGE';
  if (maintenanceStatus === 'UNKNOWN') return 'MISSING_COMMITMENT';
  if (maintenanceStatus === 'YES') return 'WAITING_PLANNING';
  return 'NO_PACKAGE';
}

@Injectable()
export class PlanningService {
  private readonly asset: ServiceHttpClient;
  private readonly organization?: ServiceHttpClient;

  constructor(
    private readonly db: PrismaService,
    config: ConfigService,
    @Optional() private readonly names?: DisplayNameLookup,
  ) {
    this.asset = new ServiceHttpClient({
      name: 'asset-service',
      baseUrl: config.getOrThrow<string>('ASSET_SERVICE_URL'),
    });
    const orgUrl = config.get<string>('ORGANIZATION_SERVICE_URL');
    if (orgUrl) {
      this.organization = new ServiceHttpClient({
        name: 'organization-service',
        baseUrl: orgUrl,
      });
    }
  }

  private async fetchAllSellerIntake(
    p: Principal,
  ): Promise<SellerIntakeItem[]> {
    const items: SellerIntakeItem[] = [];
    for (let page = 1; page <= 20; page++) {
      try {
        const res = await this.asset.get<{
          items: SellerIntakeItem[];
          total: number;
        }>('/seller-intake', {
          accessToken: p.accessToken,
          query: { state: 'ALL', page, pageSize: 100 },
        });
        if (!Array.isArray(res?.items) || res.items.length === 0) break;
        items.push(...res.items);
        if (items.length >= (res.total ?? 0) || res.items.length < 100) break;
      } catch {
        break;
      }
    }
    return items;
  }

  private async resolveSiteDefaultBranches(
    p: Principal,
    pairs: { customerId: string; customerSiteId: string }[],
  ): Promise<Map<string, string | null>> {
    const result = new Map<string, string | null>();
    if (!this.organization || !pairs.length) return result;
    const unique = [
      ...new Map(
        pairs.map((pair) => [
          `${pair.customerId}:${pair.customerSiteId}`,
          pair,
        ]),
      ).values(),
    ];
    await Promise.all(
      unique.map(async ({ customerId, customerSiteId }) => {
        try {
          const site = await this.organization!.get<{
            defaultServicingBranchId?: string | null;
          }>(`/internal/customers/${customerId}/sites/${customerSiteId}`, {
            accessToken: p.accessToken,
          });
          result.set(
            `${customerId}:${customerSiteId}`,
            site?.defaultServicingBranchId ?? null,
          );
        } catch {
          result.set(`${customerId}:${customerSiteId}`, null);
        }
      }),
    );
    return result;
  }

  private async assertValidBranch(p: Principal, branchId: string) {
    assertBranchAccess(p, branchId);
    if (!this.organization) return;
    let branch: { id: string; status: string } | null = null;
    try {
      branch = await this.organization.get<{ id: string; status: string }>(
        `/internal/branches/${branchId}`,
        { accessToken: p.accessToken },
      );
    } catch {
      throw new ServiceUnavailableException({
        code: 'ORGANIZATION_UNAVAILABLE',
        message: 'Không thể xác thực chi nhánh phụ trách từ Organization Service',
      });
    }
    if (!branch || branch.status !== 'ACTIVE') {
      throw new BadRequestException({
        code: 'BRANCH_NOT_ACTIVE',
        message: 'Chi nhánh phụ trách không tồn tại hoặc không hoạt động',
      });
    }
  }

  async queue(p: Principal, q: PlanningQueueQueryDto) {
    const tenantId = dataScope(p).tenantId;
    const callerBranch = staffBranchId(p);
    if (q.branchId) {
      assertBranchAccess(p, q.branchId);
    }

    const [intakeRows, commitments, plans] = await Promise.all([
      this.fetchAllSellerIntake(p),
      this.db.maintenanceCommitment.findMany({
        where: { tenantId },
        include: { plans: true },
      }),
      this.db.maintenancePlan.findMany({
        where: { tenantId },
        orderBy: [{ createdAt: 'desc' }],
      }),
    ]);

    const commitmentByReg = new Map(
      commitments.map((c) => [c.registrationId.toLowerCase(), c]),
    );
    const commitmentByEq = new Map(
      commitments.map((c) => [c.equipmentId.toLowerCase(), c]),
    );
    const plansByEq = new Map<string, typeof plans>();
    for (const plan of plans) {
      const key = plan.equipmentId.toLowerCase();
      const list = plansByEq.get(key) ?? [];
      list.push(plan);
      plansByEq.set(key, list);
    }

    // Also include commitments received via event even if caller didn't have equipment:manage
    const seenEquipments = new Set<string>();
    const rawEntries: {
      registrationId: string;
      equipmentId: string;
      assetCode: string | null;
      serialNumber: string | null;
      equipmentName: string | null;
      modelId: string | null;
      modelCode: string | null;
      modelName: string | null;
      customerId: string;
      customerSiteId: string | null;
      handoverPhase: string;
      handoverCompleted: boolean;
      effectiveDate: string | null;
      endDate: string | null;
      warrantyEndDate: string | null;
      maintenanceStatus: string | null;
      maintenanceCount: number | null;
      fixedDates: string[];
      frequencyUnit: string | null;
      frequencyValue: number | null;
      scope: string | null;
      batchCode: string | null;
      maintenanceTerms: Record<string, string>;
      documentNo: string | null;
      appendix: string | null;
      commitmentBranchId: string | null;
      plans: typeof plans;
    }[] = [];

    for (const item of intakeRows) {
      const eq = item.equipment;
      if (!eq) continue;
      const eqKey = eq.id.toLowerCase();
      if (seenEquipments.has(eqKey)) continue;
      seenEquipments.add(eqKey);

      const c =
        commitmentByReg.get(item.id.toLowerCase()) ??
        commitmentByEq.get(eqKey) ??
        null;
      const eqPlans = plansByEq.get(eqKey) ?? [];
      const frozen = item.sellerWorkflow?.frozen;
      const maintTerm = item.importedCommitment?.maintenance;
      const maintSnap = maintTerm?.snapshot ?? frozen?.maintenance?.terms ?? {};
      const maintStatus =
        c?.maintenanceStatus ?? maintTerm?.status ?? frozen?.maintenance?.status ?? null;

      const fixedRaw =
        (Array.isArray(c?.fixedDates) ? c!.fixedDates.map(String) : null) ??
        frozen?.maintenance?.fixedDates ??
        (maintSnap.fixedDates
          ? maintSnap.fixedDates
              .split(/[,;\n]/)
              .map((s) => s.trim())
              .filter(Boolean)
          : []);
      const count =
        c?.maintenanceCount ??
        frozen?.maintenance?.count ??
        (maintSnap.maintenanceCount ? Number(maintSnap.maintenanceCount) : null);

      const handoverCompleted =
        c?.handoverCompleted === true || item.status === 'COMPLETED';
      const handoverPhase = handoverCompleted
        ? 'COMPLETED'
        : (item.sellerWorkflow?.phase ?? 'EXPECTED');
      const effectiveDate =
        maintSnap.effectiveDate ??
        (c?.handoverDate ? dateText(c.handoverDate) : null) ??
        frozen?.handoverDate ??
        (eq.handoverDate ? eq.handoverDate.slice(0, 10) : null);

      rawEntries.push({
        registrationId: item.id,
        equipmentId: eq.id,
        assetCode: eq.assetCode ?? null,
        serialNumber: eq.serialNumber ?? null,
        equipmentName: eq.displayName ?? eq.model?.name ?? null,
        modelId: eq.modelId ?? null,
        modelCode: eq.model?.code ?? null,
        modelName: eq.model?.name ?? null,
        customerId: eq.customerId,
        customerSiteId: eq.customerSiteId ?? null,
        handoverPhase,
        handoverCompleted,
        effectiveDate,
        endDate: maintSnap.endDate ?? null,
        warrantyEndDate: frozen?.warranty?.endDate ?? item.warrantyPayload?.endDate ?? null,
        maintenanceStatus: maintStatus,
        maintenanceCount: Number.isFinite(count) ? count : null,
        fixedDates: [...new Set(fixedRaw)].sort(),
        frequencyUnit: maintSnap.frequencyUnit ?? null,
        frequencyValue: maintSnap.frequencyValue
          ? Number(maintSnap.frequencyValue)
          : null,
        scope: maintSnap.scope ?? null,
        batchCode: item.importedCommitment?.batchCode ?? null,
        maintenanceTerms: maintSnap,
        documentNo: item.importedCommitment?.documentNo ?? null,
        appendix: maintSnap.appendix ?? null,
        commitmentBranchId:
          c?.branchId ?? eqPlans.find((p) => p.branchId)?.branchId ?? null,
        plans: eqPlans,
      });
    }

    // Add any commitments only in maintenance_db (when asset queue omitted them)
    for (const c of commitments) {
      const eqKey = c.equipmentId.toLowerCase();
      if (seenEquipments.has(eqKey)) continue;
      seenEquipments.add(eqKey);
      const eqPlans = plansByEq.get(eqKey) ?? c.plans ?? [];
      const snap = (c.sourceSnapshot ?? {}) as Record<string, unknown>;
      const terms = (snap.terms ?? {}) as Record<string, unknown>;
      const maintTerms = (terms.maintenance ?? {}) as Record<string, unknown>;
      const maintSnap = (maintTerms.snapshot ?? {}) as Record<string, string>;
      rawEntries.push({
        registrationId: c.registrationId,
        equipmentId: c.equipmentId,
        assetCode: (snap.assetCode as string) ?? null,
        serialNumber: (snap.serialNumber as string) ?? null,
        equipmentName: (snap.name as string) ?? null,
        modelId: null,
        modelCode: null,
        modelName: (snap.model as string) ?? null,
        customerId: c.customerId,
        customerSiteId: c.customerSiteId,
        handoverPhase: c.handoverCompleted ? 'COMPLETED' : 'WAITING_HANDOVER',
        handoverCompleted: c.handoverCompleted,
        effectiveDate: c.handoverDate ? dateText(c.handoverDate) : null,
        endDate: maintSnap.endDate ?? null,
        warrantyEndDate:
          ((snap.warranty as Record<string, unknown>)?.endDate as string) ??
          null,
        maintenanceStatus: c.maintenanceStatus,
        maintenanceCount: c.maintenanceCount,
        fixedDates: Array.isArray(c.fixedDates)
          ? [...new Set(c.fixedDates.map(String))].sort()
          : [],
        frequencyUnit: maintSnap.frequencyUnit ?? null,
        frequencyValue: maintSnap.frequencyValue
          ? Number(maintSnap.frequencyValue)
          : null,
        scope: maintSnap.scope ?? null,
        batchCode: (terms.batchCode as string) ?? null,
        maintenanceTerms: maintSnap,
        documentNo: (terms.documentNo as string) ?? null,
        appendix: maintSnap.appendix ?? null,
        commitmentBranchId:
          c.branchId ?? eqPlans.find((pl) => pl.branchId)?.branchId ?? null,
        plans: eqPlans,
      });
    }

    // Resolve site default branch for rows lacking branchId
    const sitePairs = rawEntries
      .filter((e) => !e.commitmentBranchId && e.customerSiteId)
      .map((e) => ({
        customerId: e.customerId,
        customerSiteId: e.customerSiteId!,
      }));
    const siteBranches = await this.resolveSiteDefaultBranches(p, sitePairs);

    const selectedBranch = callerBranch ?? q.branchId;
    const enriched = rawEntries.map((entry) => {
      const siteDefaultBranchId = entry.customerSiteId
        ? (siteBranches.get(`${entry.customerId}:${entry.customerSiteId}`) ??
          null)
        : null;
      const branchId = entry.commitmentBranchId ?? siteDefaultBranchId;
      const visiblePlans = selectedBranch
        ? entry.plans.filter((plan) => plan.branchId?.toLowerCase() === selectedBranch.toLowerCase())
        : entry.plans;
      const planningState = resolvePlanningState({
        maintenanceStatus: entry.maintenanceStatus,
        plans: visiblePlans,
      });
      return {
        ...entry,
        batchGroupKey: batchGroupKey(entry.customerId, entry.modelId, entry.batchCode, entry.maintenanceTerms, entry.registrationId, entry.customerSiteId),
        branchId,
        planningState,
        planCount: visiblePlans.length,
        plans: visiblePlans.map(planResponse),
      };
    }).filter((row) => !selectedBranch || row.branchId?.toLowerCase() === selectedBranch.toLowerCase());

    // Apply filters
    const search = q.q?.trim().toLowerCase() ?? '';
    const filtered = enriched.filter((row) => {
      // Default view hides NO_PACKAGE unless specifically asked for ALL or NO_PACKAGE
      if (!q.planningState && row.planningState === 'NO_PACKAGE') return false;
      if (
        q.planningState &&
        q.planningState !== 'ALL' &&
        row.planningState !== q.planningState
      )
        return false;
      if (q.customerId && row.customerId.toLowerCase() !== q.customerId.toLowerCase())
        return false;
      if (
        q.customerSiteId &&
        row.customerSiteId?.toLowerCase() !== q.customerSiteId.toLowerCase()
      )
        return false;
      if (q.modelId && row.modelId?.toLowerCase() !== q.modelId.toLowerCase())
        return false;
      if (q.handoverPhase && row.handoverPhase !== q.handoverPhase) return false;
      if (q.batchCode && row.batchCode?.toUpperCase() !== q.batchCode.trim().toUpperCase()) return false;
      if (q.batchGroupKey && row.batchGroupKey !== q.batchGroupKey) return false;
      if (search) {
        const hay = [
          row.assetCode,
          row.serialNumber,
          row.equipmentName,
          row.modelName,
          row.documentNo,
          row.batchCode,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    // Order waiting planning first
    const rank: Record<PlanningState, number> = {
      WAITING_PLANNING: 1,
      PREPARED: 2,
      MISSING_COMMITMENT: 3,
      ACTIVE: 4,
      INACTIVE: 5,
      NO_PACKAGE: 6,
      ALL: 99,
    };
    filtered.sort((a, b) => rank[a.planningState] - rank[b.planningState]);

    const paged = filtered.slice((q.page - 1) * q.pageSize, q.page * q.pageSize);
    const [customers, sites, branches] = await Promise.all([
      this.names
        ?.lookup(
          'customers',
          paged.map((r) => r.customerId),
          p,
        )
        .catch(() => undefined),
      this.names
        ?.lookup(
          'sites',
          paged.map((r) => r.customerSiteId),
          p,
        )
        .catch(() => undefined),
      this.names
        ?.lookup(
          'branches',
          paged.map((r) => r.branchId),
          p,
        )
        .catch(() => undefined),
    ]);

    const finalItems = paged.map((row) => ({
      ...row,
      packageCode: row.maintenanceTerms.packageCode ?? null,
      packageRevision: row.maintenanceTerms.packageRevision ?? null,
      customerName: customers?.get(row.customerId.toLowerCase())?.name ?? null,
      customerSiteName: row.customerSiteId
        ? (sites?.get(row.customerSiteId.toLowerCase())?.name ?? null)
        : null,
      branchName: row.branchId
        ? (branches?.get(row.branchId.toLowerCase())?.name ?? null)
        : null,
    }));

    const groups = new Map<string, typeof filtered>();
    for (const row of filtered) groups.set(row.batchGroupKey, [...(groups.get(row.batchGroupKey) ?? []), row]);
    const batchGroups = [...groups.entries()].map(([key, members]) => ({
      key, batchCode: members[0].batchCode, modelId: members[0].modelId, modelName: members[0].modelName,
      customerId: members[0].customerId, count: members.length, items: members.map(row => ({ ...row, packageCode: row.maintenanceTerms.packageCode ?? null, packageRevision: row.maintenanceTerms.packageRevision ?? null, customerName: customers?.get(row.customerId.toLowerCase())?.name ?? null, customerSiteName: row.customerSiteId ? sites?.get(row.customerSiteId.toLowerCase())?.name ?? null : null })),
    }));
    return {
      groups: batchGroups.slice((q.page - 1) * q.pageSize, q.page * q.pageSize),
      groupTotal: batchGroups.length,
      ...toPage(finalItems, filtered.length, q),
      counts: {
        waitingPlanning: enriched.filter(
          (r) =>
            r.planningState === 'WAITING_PLANNING',
        ).length,
        prepared: enriched.filter(
          (r) =>
            r.planningState === 'PREPARED',
        ).length,
        missingCommitment: enriched.filter(
          (r) =>
            r.planningState === 'MISSING_COMMITMENT',
        ).length,
        active: enriched.filter(
          (r) =>
            r.planningState === 'ACTIVE',
        ).length,
      },
    };
  }

  async equipmentContext(p: Principal, equipmentId: string) {
    const tenantId = dataScope(p).tenantId;
    const callerBranch = staffBranchId(p);
    const [entitlements, commitment, plans] = await Promise.all([
      this.asset
        .get<EntitlementsResponse>(
          `/equipment/${equipmentId}/service-entitlements`,
          { accessToken: p.accessToken },
        )
        .catch(() => null),
      this.db.maintenanceCommitment.findFirst({
        where: { tenantId, equipmentId },
        orderBy: [{ updatedAt: 'desc' }],
      }),
      this.db.maintenancePlan.findMany({
        where: { tenantId, equipmentId, ...(callerBranch ? { branchId: callerBranch } : {}) },
        orderBy: [{ createdAt: 'desc' }],
      }),
    ]);

    if (commitment?.branchId) assertBranchAccess(p, commitment.branchId);
    const maintStatus =
      commitment?.maintenanceStatus ??
      entitlements?.commitment?.maintenance?.status ??
      entitlements?.workflow?.frozen?.maintenance?.status ??
      null;
    const maintSnap =
      entitlements?.commitment?.maintenance?.snapshot ??
      entitlements?.workflow?.frozen?.maintenance?.terms ??
      {};
    const planningState = resolvePlanningState({
      maintenanceStatus: maintStatus,
      plans,
    });

    const fixedRaw =
      (Array.isArray(commitment?.fixedDates)
        ? commitment!.fixedDates.map(String)
        : null) ??
      entitlements?.workflow?.frozen?.maintenance?.fixedDates ??
      (maintSnap.fixedDates
        ? maintSnap.fixedDates
            .split(/[,;\n]/)
            .map((s) => s.trim())
            .filter(Boolean)
        : []);
    const count =
      commitment?.maintenanceCount ??
      entitlements?.workflow?.frozen?.maintenance?.count ??
      (maintSnap.maintenanceCount ? Number(maintSnap.maintenanceCount) : null);

    const branchId =
      commitment?.branchId ?? plans.find((pl) => pl.branchId)?.branchId ?? null;
    const branchMap = branchId
      ? await this.names
          ?.lookup('branches', [branchId], p)
          .catch(() => undefined)
      : undefined;

    return {
      equipmentId,
      registrationId:
        commitment?.registrationId ?? entitlements?.registrationId ?? null,
      planningState,
      handoverCompleted:
        commitment?.handoverCompleted ?? entitlements?.status === 'COMPLETED',
      handoverPhase:
        commitment?.handoverCompleted || entitlements?.status === 'COMPLETED'
          ? 'COMPLETED'
          : (entitlements?.workflow?.phase ?? null),
      branchId,
      branchName: branchId
        ? (branchMap?.get(branchId.toLowerCase())?.name ?? null)
        : null,
      commitment: {
        batchCode: entitlements?.commitment?.batchCode ?? null,
        packageCode: maintSnap.packageCode ?? null, packageRevision: maintSnap.packageRevision ?? null,
        price: maintSnap.price ?? null, currency: maintSnap.currency ?? null,
        maintenanceStatus: maintStatus,
        maintenanceCount: Number.isFinite(count) ? count : null,
        fixedDates: [...new Set(fixedRaw)].sort(),
        frequencyUnit: maintSnap.frequencyUnit ?? null,
        frequencyValue: maintSnap.frequencyValue
          ? Number(maintSnap.frequencyValue)
          : null,
        effectiveDate:
          (commitment?.handoverDate ? dateText(commitment.handoverDate) : null) ??
          maintSnap.effectiveDate ??
          entitlements?.workflow?.frozen?.handoverDate ?? entitlements?.handoverDate ??
          null,
        endDate: maintSnap.endDate ?? null,
        warrantyEndDate:
          entitlements?.workflow?.frozen?.warranty?.endDate ?? entitlements?.warrantyEndDate ?? null,
        scope: maintSnap.scope ?? null,
        customerTerms: maintSnap.customerTerms ?? null,
        appendix: maintSnap.appendix ?? null,
        documentNo: entitlements?.commitment?.documentNo ?? null,
      },
      plans: plans.map(planResponse),
    };
  }

  private async resolveTargetData(
    p: Principal,
    tenantId: string,
    dto: PlanningScheduleDto,
  ) {
    if (!dto.name.trim()) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Tên kế hoạch không được để trống',
      });
    }
    if (!validChecklist(dto.checklist)) {
      throw new BadRequestException({
        code: 'INVALID_CHECKLIST',
        message: 'Danh sách checklist công việc không hợp lệ',
      });
    }
    await this.assertValidBranch(p, dto.branchId);

    const uniqueTargets = [
      ...new Map(
        dto.items.map((item) => [item.equipmentId.toLowerCase(), item]),
      ).values(),
    ];

    const resolvedItems: {
      equipmentId: string;
      registrationId: string | null;
      equipment: AssetEquipmentInternal;
      handoverCompleted: boolean;
      maintenanceStatus: string | null;
      warrantyEndDate: string | null;
      effectiveDate: string | null;
      commitmentEndDate: string | null;
      fixedDatesFromCommitment: string[];
      maintenanceCountFromCommitment: number | null;
      snapshot: unknown;
      schedule: PlanningScheduleDto;
      inputSignature: string;
      preview: ScheduleCalculationResult;
    }[] = [];

    for (const target of uniqueTargets) {
      const [eq, ent, localCommitment, existingPlans] = await Promise.all([
        this.asset.get<AssetEquipmentInternal>(
          `/internal/equipment/${target.equipmentId}`,
          { accessToken: p.accessToken },
        ),
        this.asset
          .get<EntitlementsResponse>(
            `/equipment/${target.equipmentId}/service-entitlements`,
            { accessToken: p.accessToken },
          )
          .catch(() => null),
        this.db.maintenanceCommitment.findFirst({
          where: { tenantId, equipmentId: target.equipmentId },
          orderBy: [{ updatedAt: 'desc' }],
        }),
        this.db.maintenancePlan.findMany({
          where: {
            tenantId,
            equipmentId: target.equipmentId,
            status: { in: ['ACTIVE', 'AWAITING_HANDOVER', 'PAUSED'] },
          },
        }),
      ]);

      if (localCommitment?.branchId) assertBranchAccess(p, localCommitment.branchId);
      if (!eq || !eq.customerId || eq.status === 'RETIRED') {
        throw new BadRequestException({
          code: 'EQUIPMENT_NOT_ELIGIBLE',
          message: `Thiết bị ${target.equipmentId} không tồn tại hoặc đã ngừng sử dụng`,
        });
      }

      const handoverCompleted =
        localCommitment?.handoverCompleted === true ||
        ent?.status === 'COMPLETED';
      const maintStatus =
        localCommitment?.maintenanceStatus ??
        ent?.commitment?.maintenance?.status ??
        ent?.workflow?.frozen?.maintenance?.status ??
        null;
      const sourceTerms = ent?.commitment ?? ((localCommitment?.sourceSnapshot as Record<string, unknown> | null)?.terms as SellerIntakeItem['importedCommitment']);
      const maintSnap = sourceTerms?.maintenance?.snapshot ?? ent?.workflow?.frozen?.maintenance?.terms ?? {};
      const effectiveDate =
        maintSnap.effectiveDate ??
        (localCommitment?.handoverDate
          ? dateText(localCommitment.handoverDate)
          : null) ??
        ent?.workflow?.frozen?.handoverDate ?? ent?.handoverDate ??
        (eq.handoverDate ? eq.handoverDate.slice(0, 10) : null);
      const warrantyEndDate =
        ent?.workflow?.frozen?.warranty?.endDate ??
        ent?.warrantyEndDate ??
        maintSnap.warrantyEndDate ??
        null;
      const commitmentEndDate = batchCommitmentEnd(maintSnap, effectiveDate);

      if (target.registrationId && ent?.registrationId && target.registrationId.toLowerCase() !== ent.registrationId.toLowerCase())
        throw new BadRequestException({ code: 'REGISTRATION_MISMATCH', message: 'Hồ sơ không thuộc thiết bị đã chọn.' });
      const sourceMaintenance = sourceTerms?.maintenance?.snapshot ?? maintSnap;
      const sourceBatchCode = sourceTerms?.batchCode;
      const groupKey = batchGroupKey(eq.customerId, eq.modelId, sourceBatchCode, sourceMaintenance,
        ent?.registrationId ?? localCommitment?.registrationId ?? eq.id, eq.customerSiteId);
      if (dto.batchGroupKey && dto.batchGroupKey !== groupKey)
        throw new BadRequestException({ code: 'BATCH_GROUP_MISMATCH', message: 'Thiết bị khác lô/model hoặc khác điều khoản. Tải lại nhóm trước khi lập lịch.' });
      if ((sourceBatchCode || dto.useImportedSchedule) && maintStatus !== 'YES')
        throw new BadRequestException({ code: 'MISSING_COMMITMENT', message: 'Chưa có cam kết bảo trì hợp lệ cho nhóm này.' });
      const schedules = sourceMaintenance.packageBody
        ? packageSchedules(dto, sourceMaintenance.packageBody, effectiveDate)
        : [sourceBatchCode || dto.useImportedSchedule ? mapBatchSchedule(dto, sourceMaintenance, effectiveDate) : dto];
      const signatures = new Set(schedules.map(planningSignature));
      for (const schedule of schedules) {
      const signature = planningSignature(schedule);
      let preview = calculateSchedulePreview({
        dto: schedule,
        handoverCompleted,
        effectiveDate,
        commitmentEndDate,
        warrantyEndDate,
      });

      if (maintStatus === 'NO') {
        preview = {
          ...preview,
          errorCode: 'NO_MAINTENANCE_ENTITLEMENT',
          error: 'Thiết bị không có gói bảo trì trong cam kết bàn giao',
        };
      } else if (maintStatus === 'UNKNOWN') {
        preview = {
          ...preview,
          errorCode: 'MISSING_COMMITMENT',
          error: 'Thiết bị đang thiếu dữ liệu cam kết bảo trì, cần đối chiếu trước khi lập lịch',
        };
      } else if (existingPlans.some(plan => !savedSignature(plan) || !signatures.has(savedSignature(plan)!))) {
        preview = {
          ...preview,
          errorCode: 'PLAN_ALREADY_EXISTS',
          error: 'Thiết bị đã có kế hoạch bảo trì đang chạy hoặc đã chuẩn bị',
        };
      }

      const fixedRaw =
        (Array.isArray(localCommitment?.fixedDates)
          ? localCommitment!.fixedDates.map(String)
          : null) ??
        ent?.workflow?.frozen?.maintenance?.fixedDates ??
        (sourceMaintenance.fixedDates?.split(/[,;\n]/).map(s => s.trim()).filter(Boolean) ?? []);
      const count =
        localCommitment?.maintenanceCount ??
        ent?.workflow?.frozen?.maintenance?.count ??
        (sourceMaintenance.maintenanceCount ? Number(sourceMaintenance.maintenanceCount) : null);

      resolvedItems.push({
        equipmentId: eq.id,
        registrationId:
          target.registrationId ??
          localCommitment?.registrationId ??
          ent?.registrationId ??
          null,
        equipment: eq,
        handoverCompleted,
        maintenanceStatus: maintStatus,
        warrantyEndDate,
        effectiveDate,
        commitmentEndDate,
        fixedDatesFromCommitment: fixedRaw,
        maintenanceCountFromCommitment: count,
        schedule,
        inputSignature: signature,
        snapshot: ent?.workflow?.frozen ?? localCommitment?.sourceSnapshot ?? (ent?.commitment ? { terms: ent.commitment } : null),
        preview,
      });
      }
    }

    return resolvedItems;
  }

  async importedPackages(p: Principal, equipmentIds: string[], requestedBranch?: string) {
    const branchId = requestedBranch ?? staffBranchId(p);
    if (!branchId) return { status: 'WAITING_BRANCH', planned: 0, pending: equipmentIds.length, message: 'Chọn chi nhánh trong Bảo trì để hoàn tất lập lịch theo nhóm.' };
    await this.assertValidBranch(p, branchId);
    let planned = 0; const pending: { equipmentId: string; message: string }[] = [];
    for (const equipmentId of new Set(equipmentIds)) {
      try {
        const ent = await this.asset.get<EntitlementsResponse>(`/equipment/${equipmentId}/service-entitlements`, { accessToken: p.accessToken });
        if (!ent.commitment?.maintenance?.snapshot?.packageBody) continue;
        const result = await this.commit(p, { branchId, items: [{ equipmentId, ...(ent.registrationId ? { registrationId: ent.registrationId } : {}) }],
          name: 'Bảo trì theo gói đã chọn', sourceMode: 'CUSTOM_COMMITMENT', useImportedSchedule: true, scheduleMode: 'RECURRING', checklist: [] });
        planned += result.committed;
      } catch (error) { pending.push({ equipmentId, message: error instanceof Error ? error.message : 'Chưa lập được lịch.' }); }
    }
    return { status: pending.length ? 'PENDING' : 'READY', planned, pending };
  }

  async preview(p: Principal, dto: PlanningScheduleDto) {
    const tenantId = dataScope(p).tenantId;
    const resolved = await this.resolveTargetData(p, tenantId, dto);
    return {
      branchId: dto.branchId,
      scheduleMode: resolved[0]?.schedule.scheduleMode ?? dto.scheduleMode,
      valid: resolved.every((r) => !r.preview.error),
      items: resolved.map((r) => ({
        equipmentId: r.equipmentId,
        registrationId: r.registrationId,
        assetCode: r.equipment.assetCode ?? null,
        serialNumber: r.equipment.serialNumber ?? null,
        handoverCompleted: r.handoverCompleted,
        effectiveDate: r.effectiveDate,
        endDate: r.preview.endDate,
        expectedPlanStatus: r.preview.expectedPlanStatus,
        occurrences: r.preview.occurrences,
        errorCode: r.preview.errorCode,
        error: r.preview.error,
        planName: r.schedule.name,
        checklist: r.schedule.checklist,
      })),
    };
  }

  async commit(p: Principal, dto: PlanningScheduleDto) {
    const tenantId = dataScope(p).tenantId;
    const resolved = await this.resolveTargetData(p, tenantId, dto);
    const invalidItem = resolved.find((r) => r.preview.error);
    if (invalidItem) {
      throw new BadRequestException({
        code: invalidItem.preview.errorCode ?? 'PLANNING_VALIDATION_FAILED',
        message: invalidItem.preview.error ?? 'Dữ liệu lập lịch không hợp lệ',
        items: resolved.map((r) => ({
          equipmentId: r.equipmentId,
          serialNumber: r.equipment.serialNumber ?? null,
          errorCode: r.preview.errorCode,
          error: r.preview.error,
        })),
      });
    }

    return this.db.$transaction(async (tx) => {
      const createdPlans = [];
      const allowedHashes = new Map<string, Set<string>>();
      for (const item of resolved) {
        const hashes = allowedHashes.get(item.equipmentId) ?? new Set<string>();
        hashes.add(item.inputSignature); allowedHashes.set(item.equipmentId, hashes);
      }
      for (const item of [...resolved].sort((a, b) => a.equipmentId.localeCompare(b.equipmentId))) {
        const schedule = item.schedule;
        const inputSignature = item.inputSignature;
        await lockEquipment(tx, tenantId, item.equipmentId);

        // Ensure equipment_snapshot exists
        const existingSnap = await tx.equipmentSnapshot.findUnique({
          where: {
            tenantId_equipmentId: {
              tenantId,
              equipmentId: item.equipmentId,
            },
          },
        });
        if (
          !existingSnap ||
          existingSnap.snapshotVersion < item.equipment.snapshotVersion
        ) {
          await tx.equipmentSnapshot.upsert({
            where: {
              tenantId_equipmentId: {
                tenantId,
                equipmentId: item.equipmentId,
              },
            },
            create: {
              tenantId,
              equipmentId: item.equipmentId,
              customerId: item.equipment.customerId,
              customerSiteId: item.equipment.customerSiteId,
              snapshotVersion: item.equipment.snapshotVersion,
              changedAt: new Date(),
            },
            update: {
              customerId: item.equipment.customerId,
              customerSiteId: item.equipment.customerSiteId,
              snapshotVersion: item.equipment.snapshotVersion,
              changedAt: new Date(),
            },
          });
        }

        const regId = item.registrationId ?? item.equipmentId;
        const planStatus = item.preview.expectedPlanStatus;
        const planningStatus =
          planStatus === 'ACTIVE' ? 'ACTIVE' : 'PREPARED';

        let commitment = await tx.maintenanceCommitment.findUnique({
          where: {
            tenantId_registrationId: {
              tenantId,
              registrationId: regId,
            },
          },
          include: { plans: true },
        });

        if (commitment) {
          if (commitment.branchId) assertBranchAccess(p, commitment.branchId);
          const matchingPlan = commitment.plans.find(
            (pl) =>
              savedSignature(pl) === inputSignature &&
              ['ACTIVE', 'AWAITING_HANDOVER'].includes(pl.status),
          );
          if (matchingPlan) {
            assertBranchAccess(p, matchingPlan.branchId);
            createdPlans.push(planResponse(matchingPlan));
            continue;
          }
          if (
            commitment.plans.some((pl) =>
              ['ACTIVE', 'AWAITING_HANDOVER', 'PAUSED'].includes(pl.status) &&
              (!savedSignature(pl) || !allowedHashes.get(item.equipmentId)?.has(savedSignature(pl)!)),
            )
          ) {
            throw new ConflictException({
              code: 'PLAN_ALREADY_EXISTS',
              message: `Thiết bị ${item.equipment.serialNumber ?? item.equipmentId} đã có kế hoạch bảo trì`,
            });
          }
          commitment = await tx.maintenanceCommitment.update({
            where: { id: commitment.id },
            data: {
              branchId: dto.branchId,
              scheduleLocked: true,
              lockedBy: p.userId,
              lockedAt: new Date(),
              planningStatus,
            },
            include: { plans: true },
          });
        } else {
          commitment = await tx.maintenanceCommitment.create({
            data: {
              tenantId,
              registrationId: regId,
              equipmentId: item.equipmentId,
              customerId: item.equipment.customerId,
              customerSiteId: item.equipment.customerSiteId,
              branchId: dto.branchId,
              commitmentVersion: 1,
              maintenanceStatus:
                item.maintenanceStatus &&
                ['YES', 'NO', 'UNKNOWN'].includes(item.maintenanceStatus)
                  ? item.maintenanceStatus
                  : 'YES',
              planningStatus,
              handoverCompleted: item.handoverCompleted,
              handoverDate: item.effectiveDate
                ? calendarDate(item.effectiveDate)
                : null,
              scheduleLocked: true,
              lockedBy: p.userId,
              lockedAt: new Date(),
              maintenanceCount: item.maintenanceCountFromCommitment,
              fixedDates: item.fixedDatesFromCommitment.length
                ? (item.fixedDatesFromCommitment as unknown as Prisma.InputJsonValue)
                : Prisma.DbNull,
              sourceSnapshot: item.snapshot
                ? (item.snapshot as Prisma.InputJsonValue)
                : Prisma.DbNull,
            },
            include: { plans: true },
          });
        }

        const calc = item.preview;
        const plan = await tx.maintenancePlan.create({
          data: {
            tenantId,
            equipmentId: item.equipmentId,
            customerId: item.equipment.customerId,
            customerSiteId: item.equipment.customerSiteId,
            snapshotVersion: item.equipment.snapshotVersion,
            branchId: dto.branchId,
            scheduleMode: schedule.scheduleMode,
            maxOccurrences: calc.maxOccurrences,
            fixedDates: calc.fixedDates
              ? (calc.fixedDates as unknown as Prisma.InputJsonValue)
              : Prisma.DbNull,
            commitmentId: commitment.id,
            policyVersionId: schedule.modelPolicyRevisionId ?? null,
            checklist: schedule.checklist as unknown as Prisma.InputJsonValue,
            name: schedule.name.trim(),
            description: schedule.description?.trim() ?? null,
            frequencyUnit:
              schedule.scheduleMode === 'FIXED_DATES' ? 'DAY' : schedule.frequencyUnit!,
            frequencyValue:
              schedule.scheduleMode === 'FIXED_DATES' ? 1 : schedule.frequencyValue!,
            termMode: calc.termMode === 'UNLIMITED' && calc.endDate ? 'COMMITMENT' : calc.termMode,
            termYears: calc.termYears,
            endDate: calc.endDate ? calendarDate(calc.endDate) : null,
            anchorDate: calendarDate(calc.anchorDate),
            nextDueDate: calendarDate(calc.firstDueDate),
            status: planStatus,
            planningInputHash: inputSignature,
          },
        });

        await recordHistory(
          tx,
          plan,
          planStatus === 'ACTIVE'
            ? 'PLAN_CREATED_AND_ACTIVATED'
            : 'SCHEDULE_PREPARED',
          changes(
            {},
            {
              name: plan.name,
              branchId: plan.branchId,
              scheduleMode: plan.scheduleMode,
              maxOccurrences: plan.maxOccurrences,
              fixedDates: plan.fixedDates,
              nextDueDate: dateText(plan.nextDueDate),
              status: plan.status,
            },
          ),
          { actorId: p.userId, roles: p.roles },
        );

        createdPlans.push(planResponse(plan));
      }
      return {
        committed: createdPlans.length,
        plans: createdPlans,
      };
    }, { timeout: 180000 });
  }
}
