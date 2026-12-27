import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { DataScope } from '@pbl6/auth';
import { scopeWhere } from '@pbl6/auth';
import { enqueueEvent, Events } from '@pbl6/event-contracts';
import { getCorrelationId } from '@pbl6/service-kit';
import {
  Prisma,
  type Equipment,
  type EquipmentHistory,
  type EquipmentModel,
  type Warranty,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { escapeLikePattern } from '../common/search';
import type {
  CreateEquipmentDto,
  EquipmentFilterOptionsQueryDto,
  ListEquipmentQueryDto,
  PatchEquipmentDto,
} from './dto/equipment.dto';
import {
  auditContext,
  changedFields,
  equipmentSnapshot,
  json,
} from '../history/audit';
import { historyVisibility } from '../history/visibility';

const missing = () =>
  new NotFoundException({
    code: 'EQUIPMENT_NOT_FOUND',
    message: 'Equipment not found',
  });

/** PostgreSQL DATE is transported as UTC midnight; no locale conversion on output. */
export const dbDate = (value: string): Date =>
  new Date(`${value}T00:00:00.000Z`);
export const dateString = (value: Date | null): string | null =>
  value?.toISOString().slice(0, 10) ?? null;

export function todayInVietnam(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export type EquipmentDetailRow = Equipment & {
  model: {
    id: string;
    tenantId: string;
    manufacturer: string;
    modelCode: string;
    name: string;
    category: string | null;
    description: string | null;
    status: string;
    createdAt: Date;
    updatedAt: Date;
  };
  qrCodes: { id: string }[];
  registration?: {
    id: string;
    status: string;
    deliveryMethod?: string | null;
    maintenanceProvisioning?: string | null;
  } | null;
};

export type EquipmentListRow = Equipment & {
  warranties: Warranty[];
  model: Pick<
    EquipmentModel,
    'id' | 'manufacturer' | 'modelCode' | 'name' | 'category'
  >;
};

function ownerWhere(
  scope: DataScope,
  query: EquipmentFilterOptionsQueryDto,
): Prisma.EquipmentWhereInput {
  return {
    ...scopeWhere(scope),
    ...(scope.customerId === null && query.customerId
      ? { customerId: query.customerId }
      : {}),
    ...(scope.customerSiteId
      ? { customerSiteId: scope.customerSiteId }
      : query.siteId
        ? { customerSiteId: query.siteId }
        : {}),
  };
}

@Injectable()
export class EquipmentRepository {
  constructor(private readonly prisma: PrismaService) {}
  async customerCounts(tenantId: string, ids: string[]) {
    const today = dbDate(todayInVietnam());
    const where = { tenantId, customerId: { in: ids } };
    const [totals, warranty] = await Promise.all([
      this.prisma.equipment.groupBy({
        by: ['customerId'],
        where,
        _count: true,
      }),
      this.prisma.equipment.groupBy({
        by: ['customerId'],
        where: {
          ...where,
          warranties: {
            some: {
              tenantId,
              status: 'ACTIVE',
              startDate: { lte: today },
              endDate: { gte: today },
            },
          },
        },
        _count: true,
      }),
    ]);
    return Object.fromEntries(
      ids.map((id) => [
        id,
        {
          equipmentCount: totals.find((x) => x.customerId === id)?._count ?? 0,
          inWarranty: warranty.find((x) => x.customerId === id)?._count ?? 0,
        },
      ]),
    );
  }

  filterModels(scope: DataScope, query: EquipmentFilterOptionsQueryDto) {
    // Derive options from visible equipment, never from another customer's catalogue.
    return this.prisma.equipmentModel.findMany({
      where: {
        tenantId: scope.tenantId,
        equipments: { some: ownerWhere(scope, query) },
      },
      select: {
        id: true,
        name: true,
        modelCode: true,
        manufacturerId: true,
        manufacturer: true,
        categoryId: true,
        category: true,
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async list(
    scope: DataScope,
    query: ListEquipmentQueryDto,
  ): Promise<{
    rows: EquipmentListRow[];
    total: number;
    asOfDate: string;
    summary: {
      active: number;
      inService: number;
      outOfService: number;
      retired: number;
      inWarranty: number;
      withoutInstallationDate: number;
    };
  }> {
    // Capture the day once for both filtering and the returned projection.
    const asOfDate = todayInVietnam();
    const date = dbDate(asOfDate);
    const covering: Prisma.WarrantyWhereInput = {
      status: 'ACTIVE',
      startDate: { lte: date },
      endDate: { gte: date },
    };
    const ended: Prisma.WarrantyWhereInput = {
      status: 'ACTIVE',
      endDate: { lt: date },
    };
    const q = query.q?.trim();
    const search = q ? escapeLikePattern(q) : undefined;
    const filterAnd: Prisma.EquipmentWhereInput[] = [];
    if (query.batchCode)
      filterAnd.push({
        registration: {
          is: {
            importedCommitment: {
              path: ['batchCode'],
              equals: query.batchCode,
            },
          },
        },
      });
    if (query.manufacturerId || query.categoryId)
      filterAnd.push({
        model: {
          is: {
            tenantId: scope.tenantId,
            ...(query.manufacturerId
              ? { manufacturerId: query.manufacturerId }
              : {}),
            ...(query.categoryId ? { categoryId: query.categoryId } : {}),
          },
        },
      });
    if (query.handoverFrom || query.handoverTo) {
      filterAnd.push({
        handoverDate: {
          ...(query.handoverFrom ? { gte: dbDate(query.handoverFrom) } : {}),
          ...(query.handoverTo ? { lte: dbDate(query.handoverTo) } : {}),
        },
      });
    }
    if (query.installationFrom || query.installationTo) {
      filterAnd.push({
        installationDate: {
          ...(query.installationFrom
            ? { gte: dbDate(query.installationFrom) }
            : {}),
          ...(query.installationTo
            ? { lte: dbDate(query.installationTo) }
            : {}),
        },
      });
    }
    if (query.purchaseFrom || query.purchaseTo) {
      filterAnd.push({
        purchaseDate: {
          ...(query.purchaseFrom ? { gte: dbDate(query.purchaseFrom) } : {}),
          ...(query.purchaseTo ? { lte: dbDate(query.purchaseTo) } : {}),
        },
      });
    }
    if (query.installationDateMissing === 'YES')
      filterAnd.push({ installationDate: null });
    if (query.installationDateMissing === 'NO')
      filterAnd.push({ installationDate: { not: null } });
    if (query.warranty === 'IN_WARRANTY')
      filterAnd.push({ warranties: { some: covering } });
    if (query.warranty === 'OUT_OF_WARRANTY')
      filterAnd.push({
        warranties: { none: covering },
        AND: [{ warranties: { some: ended } }],
      });
    if (query.warranty === 'NO_WARRANTY')
      filterAnd.push({
        warranties: { none: covering },
        AND: [{ warranties: { none: ended } }],
      });
    if (query.deliveryMethod || query.sellerHandoverStatus)
      filterAnd.push({
        registration: {
          is: {
            ...(query.deliveryMethod
              ? { deliveryMethod: query.deliveryMethod }
              : {}),
            ...(query.sellerHandoverStatus
              ? {
                  importedCommitment: {
                    path: ['sellerHandoverStatus'],
                    equals: query.sellerHandoverStatus,
                  },
                }
              : {}),
          },
        },
      });
    if (query.warrantyEndFrom || query.warrantyEndTo)
      filterAnd.push({
        warranties: {
          some: {
            tenantId: scope.tenantId,
            status: 'ACTIVE',
            startDate: { lte: date },
            endDate: {
              ...(query.warrantyEndFrom
                ? { gte: dbDate(query.warrantyEndFrom) }
                : {}),
              ...(query.warrantyEndTo
                ? { lte: dbDate(query.warrantyEndTo) }
                : {}),
            },
          },
        },
      });
    const where: Prisma.EquipmentWhereInput = {
      ...(query.soldBranchId ? { soldBranchId: query.soldBranchId } : {}),
      ...(query.serviceBranchId
        ? { serviceBranchId: query.serviceBranchId }
        : {}),
      ...(query.registrationStatus === 'NOT_RECORDED'
        ? { registration: { is: null } }
        : query.registrationStatus
          ? { registration: { is: { status: query.registrationStatus } } }
          : {}),
      ...ownerWhere(scope, query),
      ...(query.modelId ? { modelId: query.modelId } : {}),
      ...(query.locationId ? { locationId: query.locationId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.operationalStatus
        ? { operationalStatus: query.operationalStatus }
        : {}),
      ...(search
        ? {
            OR: [
              { assetCode: { contains: search, mode: 'insensitive' } },
              { serialNumber: { contains: search, mode: 'insensitive' } },
              { model: { name: { contains: search, mode: 'insensitive' } } },
              {
                model: { modelCode: { contains: search, mode: 'insensitive' } },
              },
            ],
          }
        : {}),
      ...(filterAnd.length ? { AND: filterAnd } : {}),
    };
    const field = query.sort.startsWith('-') ? query.sort.slice(1) : query.sort;
    const direction = query.sort.startsWith('-') ? 'desc' : 'asc';
    const orderBy: Prisma.EquipmentOrderByWithRelationInput[] = [
      { [field]: direction },
      { id: 'asc' },
    ];
    const withinFilter = (extra: Prisma.EquipmentWhereInput) => ({
      AND: [where, extra],
    });
    const [
      rows,
      total,
      active,
      inService,
      outOfService,
      retired,
      inWarranty,
      withoutInstallationDate,
    ] = await Promise.all([
      this.prisma.equipment.findMany({
        where,
        orderBy,
        include: {
          model: {
            select: {
              id: true,
              manufacturer: true,
              modelCode: true,
              name: true,
              category: true,
            },
          },
          registration: {
            select: {
              id: true,
              status: true,
              deliveryMethod: true,
              maintenanceProvisioning: true,
              importedCommitment: true,
              handoverId: true,
              sellerWorkflow: true,
              policyPreview: true,
            },
          },
          warranties: {
            // A covering period sorts before every ended period. Future and
            // VOID periods never participate, matching warrantyAt(). Bound the
            // relation to one row per equipment, without per-item API calls.
            where: {
              tenantId: scope.tenantId,
              status: 'ACTIVE',
              startDate: { lte: date },
            },
            orderBy: [{ endDate: 'desc' }, { id: 'asc' }],
            take: 1,
          },
        },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.equipment.count({ where }),
      this.prisma.equipment.count({
        where: withinFilter({ status: 'ACTIVE' }),
      }),
      this.prisma.equipment.count({
        where: withinFilter({ status: 'IN_SERVICE' }),
      }),
      this.prisma.equipment.count({
        where: withinFilter({ status: 'OUT_OF_SERVICE' }),
      }),
      this.prisma.equipment.count({
        where: withinFilter({ status: 'RETIRED' }),
      }),
      this.prisma.equipment.count({
        where: withinFilter({ warranties: { some: covering } }),
      }),
      this.prisma.equipment.count({
        where: withinFilter({ installationDate: null }),
      }),
    ]);
    return {
      rows,
      total,
      asOfDate,
      summary: {
        active,
        inService,
        outOfService,
        retired,
        inWarranty,
        withoutInstallationDate,
      },
    };
  }

  findScoped(scope: DataScope, id: string): Promise<Equipment | null> {
    return this.prisma.equipment.findFirst({
      where: {
        ...scopeWhere(scope),
        ...(scope.customerSiteId
          ? { customerSiteId: scope.customerSiteId }
          : {}),
        id,
      },
    });
  }

  async workContext(tenantId: string, ids: string[]) {
    const rows = await this.prisma.equipment.findMany({
      where: { tenantId, id: { in: ids } },
      select: {
        id: true,
        customerId: true,
        customerSiteId: true,
        assetCode: true,
        locationId: true,
        history: {
          where: { tenantId, eventType: 'MOVED' },
          select: { occurredAt: true },
          orderBy: { occurredAt: 'desc' },
          take: 1,
        },
      },
    });
    return rows.map(({ history, ...row }) => ({
      ...row,
      lastMovedAt: history[0]?.occurredAt ?? null,
    }));
  }

  latestMove(tenantId: string, equipmentId: string) {
    return this.prisma.equipmentHistory.findFirst({
      where: { tenantId, equipmentId, eventType: 'MOVED' },
      orderBy: [{ occurredAt: 'desc' }, { id: 'desc' }],
      select: { occurredAt: true },
    });
  }

  locationCounts(scope: DataScope) {
    return this.prisma.equipment.groupBy({
      by: ['locationId'],
      where: { ...scopeWhere(scope), customerSiteId: scope.customerSiteId },
      _count: true,
    });
  }

  findDetail(scope: DataScope, id: string): Promise<EquipmentDetailRow | null> {
    return this.prisma.equipment.findFirst({
      where: {
        ...scopeWhere(scope),
        ...(scope.customerSiteId
          ? { customerSiteId: scope.customerSiteId }
          : {}),
        id,
      },
      include: {
        model: true,
        registration: {
          select: {
            id: true,
            status: true,
            deliveryMethod: true,
            maintenanceProvisioning: true,
            importedCommitment: true,
            handoverId: true,
            sellerWorkflow: true,
            policyPreview: true,
          },
        },
        qrCodes: { where: { revokedAt: null }, select: { id: true }, take: 1 },
      },
    }) as Promise<EquipmentDetailRow | null>;
  }

  async warrantyAt(
    tenantId: string,
    equipmentId: string,
    date: string,
  ): Promise<Warranty | null> {
    const asOf = dbDate(date);
    const covering = await this.prisma.warranty.findFirst({
      where: {
        tenantId,
        equipmentId,
        status: 'ACTIVE',
        startDate: { lte: asOf },
        endDate: { gte: asOf },
      },
      orderBy: [{ endDate: 'desc' }, { id: 'asc' }],
    });
    if (covering) return covering;
    return this.prisma.warranty.findFirst({
      where: { tenantId, equipmentId, status: 'ACTIVE', endDate: { lt: asOf } },
      orderBy: [{ endDate: 'desc' }, { id: 'asc' }],
    });
  }

  async lockActiveModel(
    tx: Prisma.TransactionClient,
    tenantId: string,
    modelId: string,
  ) {
    const models = await tx.$queryRaw<{ status: string }[]>`
      SELECT status FROM equipment_models
      WHERE tenant_id = ${tenantId}::uuid AND id = ${modelId}::uuid
      FOR SHARE`;
    if (!models[0] || models[0].status !== 'ACTIVE')
      throw new UnprocessableEntityException({
        code: models[0] ? 'MODEL_INACTIVE' : 'MODEL_NOT_FOUND',
        message: 'Reference cannot be validated',
      });
  }

  async createWithHistory(
    tenantId: string,
    actorId: string,
    input: CreateEquipmentDto,
    roles: readonly string[] = [],
    transaction?: Prisma.TransactionClient,
  ): Promise<Equipment> {
    const write = async (tx: Prisma.TransactionClient) => {
      // A model may be deactivated after the API's initial check while
      // Organization is called. Hold a shared row lock until registration commits.
      await this.lockActiveModel(tx, tenantId, input.modelId);
      const equipment = await tx.equipment.create({
        data: {
          tenantId,
          modelId: input.modelId,
          soldBranchId: input.soldBranchId ?? null,
          serviceBranchId: input.serviceBranchId ?? null,
          handoverRequired: input.handoverRequired ?? false,
          status: input.handoverRequired ? 'OUT_OF_SERVICE' : 'ACTIVE',
          customerId: input.customerId,
          customerSiteId: input.customerSiteId,
          locationId: input.locationId ?? null,
          assetCode: input.assetCode,
          serialNumber: input.serialNumber,
          displayName: input.displayName?.trim() ?? null,
          description: input.description ?? null,
          technicalSpecifications:
            input.technicalSpecifications ?? Prisma.DbNull,
          commissionedDate: input.commissionedDate
            ? dbDate(input.commissionedDate)
            : null,
          installationDate: input.installationDate
            ? dbDate(input.installationDate)
            : null,
          purchaseDate: input.purchaseDate ? dbDate(input.purchaseDate) : null,
          handoverDate: input.handoverDate ? dbDate(input.handoverDate) : null,
        },
      });
      await tx.equipmentHistory.create({
        data: {
          tenantId,
          equipmentId: equipment.id,
          eventType: 'REGISTERED',
          ...auditContext(equipment, actorId, roles),
          changes: changedFields(
            {},
            {
              modelId: equipment.modelId,
              assetCode: equipment.assetCode,
              serialNumber: equipment.serialNumber,
              customerId: equipment.customerId,
              customerSiteId: equipment.customerSiteId,
              locationId: equipment.locationId,
              displayName: equipment.displayName,
              description: equipment.description,
              technicalSpecifications: equipment.technicalSpecifications,
              installationDate: dateString(equipment.installationDate),
              purchaseDate: dateString(equipment.purchaseDate),
              handoverDate: dateString(equipment.handoverDate),
              commissionedDate: dateString(equipment.commissionedDate),
              status: equipment.status,
              operationalStatus: equipment.operationalStatus,
            },
          ),
        },
      });
      return equipment;
    };
    return transaction ? write(transaction) : this.prisma.$transaction(write);
  }

  async patchWithHistory(
    scope: DataScope,
    id: string,
    actorId: string,
    input: PatchEquipmentDto,
    validatedSiteId?: string,
    roles: readonly string[] = [],
    expectedUpdatedAt?: string,
    sourceBatchId?: string,
    transaction?: Prisma.TransactionClient,
    siteMove?: { branchId: string | null; branchUsers: string[] },
  ): Promise<Equipment> {
    const write = async (tx: Prisma.TransactionClient) => {
      // Serialize concurrent patches before reading old values, including RETIRED.
      await tx.$queryRaw`SELECT id FROM equipments WHERE tenant_id = ${scope.tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const before = await tx.equipment.findFirst({
        where: {
          ...scopeWhere(scope),
          ...(scope.customerSiteId
            ? { customerSiteId: scope.customerSiteId }
            : {}),
          id,
        },
      });
      if (!before) throw missing();
      if (
        expectedUpdatedAt &&
        before.updatedAt.toISOString() !== expectedUpdatedAt
      )
        throw new ConflictException({
          code: 'EQUIPMENT_CHANGED',
          message:
            'Equipment changed after this file was exported; export a fresh update template.',
        });
      const registration = await tx.equipmentRegistration.findFirst({
        where: { tenantId: scope.tenantId, equipmentId: id },
      });
      if (
        siteMove &&
        before.currentHandoverId &&
        (await tx.equipmentHandover.findFirst({
          where: {
            id: before.currentHandoverId,
            equipmentId: id,
            tenantId: scope.tenantId,
            status: { in: ['DRAFT', 'PENDING_CUSTOMER_CONFIRMATION'] },
          },
          select: { id: true },
        }))
      )
        throw new ConflictException({
          code: 'HANDOVER_OPEN',
          message: 'Hồ sơ bàn giao đang chờ hoàn tất.',
        });
      if (registration?.deliveryMethod) {
        if (
          [
            input.handoverDate,
            input.installationDate,
            input.commissionedDate,
          ].some((day) => day && day > todayInVietnam())
        )
          throw new ConflictException({
            code: 'INVALID_ACTUAL_DATE',
            message: 'Actual equipment dates cannot be in the future',
          });
        const dateChanged = [
          'handoverDate',
          'installationDate',
          'commissionedDate',
        ].some((key) => {
          const k = key as
            'handoverDate' | 'installationDate' | 'commissionedDate';
          return input[k] !== undefined && input[k] !== dateString(before[k]);
        });
        if (
          (registration.status === 'PENDING_CUSTOMER_CONFIRMATION' &&
            Object.keys(input).some((key) => {
              const k = key as keyof PatchEquipmentDto;
              const old = before[k as keyof typeof before];
              return input[k] !== (old instanceof Date ? dateString(old) : old);
            })) ||
          (registration.status !== 'DRAFT' && dateChanged)
        )
          throw new ConflictException({
            code: 'REGISTRATION_INPUT_FROZEN',
            message:
              'Submitted registration information is frozen; cancel a pending handover before correcting it',
          });
        if (registration.status !== 'COMPLETED' && input.status === 'ACTIVE')
          throw new ConflictException({
            code: 'REGISTRATION_NOT_COMPLETED',
            message: 'Complete the handover registration first',
          });
        if (
          registration.deliveryMethod === 'STORE' &&
          (input.installationDate || input.commissionedDate)
        )
          throw new ConflictException({
            code: 'STORE_HANDOVER_DATES',
            message:
              'Store handovers do not include installation or commissioning',
          });
      }
      if (before.status === 'RETIRED') {
        throw new ConflictException({
          code: 'EQUIPMENT_RETIRED',
          message: 'Retired equipment cannot be changed',
        });
      }
      if (
        validatedSiteId !== undefined &&
        before.customerSiteId !== validatedSiteId
      ) {
        throw new ConflictException({
          code: 'EQUIPMENT_SITE_CHANGED',
          message: 'Equipment site changed; retry the request',
        });
      }
      const siteId = input.customerSiteId ?? before.customerSiteId;
      const locationId =
        input.locationId !== undefined
          ? input.locationId
          : siteId !== before.customerSiteId
            ? null
            : before.locationId;
      const installationDate =
        input.installationDate !== undefined
          ? input.installationDate
          : dateString(before.installationDate);
      const handoverDate =
        input.handoverDate !== undefined
          ? input.handoverDate
          : dateString(before.handoverDate);
      const purchaseDate =
        input.purchaseDate !== undefined
          ? input.purchaseDate
          : dateString(before.purchaseDate);
      const status = input.status ?? before.status;
      if (
        before.handoverRequired &&
        status === 'ACTIVE' &&
        before.status !== 'ACTIVE'
      ) {
        const acceptance =
          before.currentHandoverId &&
          (await tx.equipmentHandover.findFirst({
            where: {
              id: before.currentHandoverId,
              tenantId: scope.tenantId,
              equipmentId: id,
              customerId: before.customerId,
              status: 'ACTIVATED',
              supersededById: null,
            },
          }));
        if (!acceptance)
          throw new ConflictException({
            code: 'CUSTOMER_ACCEPTANCE_REQUIRED',
            message: 'Current customer acceptance is required',
          });
      }
      const profileBefore = {
        displayName: before.displayName ?? null,
        description: before.description ?? null,
        technicalSpecifications: before.technicalSpecifications ?? null,
        commissionedDate: dateString(before.commissionedDate ?? null),
        installationDate: dateString(before.installationDate),
        purchaseDate: dateString(before.purchaseDate),
        handoverDate: dateString(before.handoverDate),
      };
      const profileAfter = {
        displayName:
          input.displayName !== undefined
            ? (input.displayName?.trim() ?? null)
            : profileBefore.displayName,
        description:
          input.description !== undefined
            ? input.description
            : profileBefore.description,
        technicalSpecifications:
          input.technicalSpecifications !== undefined
            ? input.technicalSpecifications
            : profileBefore.technicalSpecifications,
        commissionedDate:
          input.commissionedDate !== undefined
            ? input.commissionedDate
            : profileBefore.commissionedDate,
        installationDate,
        purchaseDate,
        handoverDate,
      };
      const moved =
        siteId !== before.customerSiteId || locationId !== before.locationId;
      const statusChanged = status !== before.status;
      const detailsChanged =
        Object.keys(changedFields(profileBefore, profileAfter) as object)
          .length > 0;
      const confirmation = input.operationalStatus !== undefined;
      if (!moved && !statusChanged && !detailsChanged && !confirmation)
        return before;
      const after = await tx.equipment.update({
        where: { id, tenantId: scope.tenantId },
        data: {
          customerSiteId: siteId,
          locationId,
          status,
          displayName: profileAfter.displayName,
          description: profileAfter.description,
          technicalSpecifications:
            profileAfter.technicalSpecifications === null
              ? Prisma.DbNull
              : json(profileAfter.technicalSpecifications),
          commissionedDate: profileAfter.commissionedDate
            ? dbDate(profileAfter.commissionedDate)
            : null,
          ...(confirmation
            ? {
                operationalStatus: input.operationalStatus,
                operationalStatusUpdatedAt: new Date(),
                operationalStatusUpdatedBy: actorId,
              }
            : {}),
          snapshotVersion: moved
            ? before.snapshotVersion + 1
            : before.snapshotVersion,
          installationDate:
            installationDate === null ? null : dbDate(installationDate),
          purchaseDate: purchaseDate === null ? null : dbDate(purchaseDate),
          handoverDate: handoverDate === null ? null : dbDate(handoverDate),
        },
      });
      const histories: Prisma.EquipmentHistoryCreateManyInput[] = [];
      const audit = {
        ...auditContext(before, actorId, roles),
        ...(sourceBatchId
          ? {
              context: json({
                ...equipmentSnapshot(before),
                snapshotMoment: 'LOCAL_WRITE',
                source: 'BULK_UPDATE',
                sourceBatchId,
              }),
            }
          : {}),
        reasonInternal: input.reason?.trim() ?? null,
        customerNote: input.customerNote ?? null,
      };
      if (moved)
        histories.push({
          tenantId: scope.tenantId,
          equipmentId: id,
          eventType: 'MOVED',
          createdBy: actorId,
          metadata: {
            fromSiteId: before.customerSiteId,
            toSiteId: siteId,
            fromLocationId: before.locationId,
            toLocationId: locationId,
          },
        });
      if (statusChanged)
        histories.push({
          tenantId: scope.tenantId,
          equipmentId: id,
          eventType: 'STATUS_CHANGED',
          createdBy: actorId,
          metadata: { from: before.status, to: status },
        });
      if (detailsChanged)
        histories.push({
          tenantId: scope.tenantId,
          equipmentId: id,
          eventType: 'DETAILS_UPDATED',
          createdBy: actorId,
          metadata: {
            installationDate: {
              from: dateString(before.installationDate),
              to: installationDate,
            },
            purchaseDate: {
              from: dateString(before.purchaseDate),
              to: purchaseDate,
            },
            handoverDate: {
              from: dateString(before.handoverDate),
              to: handoverDate,
            },
          },
        });
      if (confirmation)
        histories.push({
          tenantId: scope.tenantId,
          equipmentId: id,
          eventType: 'OPERATIONAL_STATUS_CONFIRMED',
          changes: changedFields(
            {
              operationalStatus: before.operationalStatus,
              confirmedAt:
                before.operationalStatusUpdatedAt?.toISOString() ?? null,
            },
            {
              operationalStatus: after.operationalStatus,
              confirmedAt:
                after.operationalStatusUpdatedAt?.toISOString() ?? null,
            },
          ),
        });
      await tx.equipmentHistory.createMany({
        data: histories.map((entry) => ({
          ...entry,
          ...audit,
          changes:
            entry.changes ??
            (entry.eventType === 'MOVED'
              ? changedFields(
                  {
                    customerSiteId: before.customerSiteId,
                    locationId: before.locationId,
                  },
                  { customerSiteId: siteId, locationId },
                )
              : entry.eventType === 'STATUS_CHANGED'
                ? changedFields({ status: before.status }, { status })
                : changedFields(profileBefore, profileAfter)),
        })),
      });
      if (moved)
        await enqueueEvent(tx, Events.EquipmentMoved, {
          tenantId: scope.tenantId,
          aggregateId: after.id,
          correlationId: getCorrelationId(),
          payload: {
            ...(siteMove
              ? { siteMove: { ...siteMove, assetCode: after.assetCode } }
              : {}),
            equipmentId: after.id,
            customerId: after.customerId,
            customerSiteId: after.customerSiteId,
            locationId: after.locationId,
            snapshotVersion: after.snapshotVersion,
            changedAt: after.updatedAt.toISOString(),
          },
        });
      return after;
    };
    return transaction ? write(transaction) : this.prisma.$transaction(write);
  }

  async history(
    scope: DataScope,
    id: string,
    page: number,
    pageSize: number,
  ): Promise<{ rows: EquipmentHistory[]; total: number }> {
    // Check equipment scope before querying history; history has no customer column.
    if (!(await this.findScoped(scope, id))) throw missing();
    const where = {
      tenantId: scope.tenantId,
      equipmentId: id,
      ...historyVisibility(scope.customerId !== null),
    };
    const [rows, total] = await Promise.all([
      this.prisma.equipmentHistory.findMany({
        where,
        orderBy: [{ occurredAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.equipmentHistory.count({ where }),
    ]);
    return { rows, total };
  }
}
