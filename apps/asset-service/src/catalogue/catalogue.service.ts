import {
  BadRequestException,
  ConflictException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { requireTenantId, type Principal } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import {
  validMaintenancePackage,
  type MaintenancePackageBody,
} from '@pbl6/event-contracts';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client.js';
import { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import {
  planWorkbookCatalog,
  saveWorkbookModel,
  workbookModelKey,
} from '../registrations/workbook-catalog';
import { importedWarranty, sellerTerms } from '../registrations/seller-terms';
import { inputHash } from '../model-policies/policy-hash';
import type { BulkRow } from '../registrations/bulk.dto';
import type { CatalogueRowDto, CatalogueResolveRowDto } from './catalogue.dto';
import type { CreateEquipmentDto } from '../equipment/dto/equipment.dto';
import type { EquipmentRepository } from '../equipment/equipment.repository';

function bad(message: string): never {
  throw new BadRequestException({
    code: 'CATALOGUE_VALIDATION_FAILED',
    message,
  });
}
const modelFields = [
  'manufacturerCode',
  'manufacturerName',
  'categoryCode',
  'categoryName',
  'modelCode',
  'modelName',
] as const;
type SelectedPackage = {
  id: string;
  code: string;
  revision: number;
  body: MaintenancePackageBody;
};
export type PackageResolutionCache = Map<string, Promise<SelectedPackage>>;
export function checkedCatalogueWarranty(raw: Record<string, unknown>) {
  const allowed = [
    'status',
    'startBasis',
    'durationMonths',
    'scope',
    'coveredCauses',
    'exclusions',
    'customerTerms',
  ];
  if (
    Object.keys(raw).some((key) => !allowed.includes(key)) ||
    Object.values(raw).some((value) => typeof value !== 'string')
  )
    bad('Điều khoản bảo hành có trường không hợp lệ.');
  if (!['YES', 'NO'].includes(String(raw.status)))
    bad('Bảo hành danh mục phải là YES hoặc NO.');
  if (
    raw.status === 'YES' &&
    (!['HANDOVER', 'PURCHASE'].includes(String(raw.startBasis)) ||
      !/^\d+$/.test(String(raw.durationMonths)) ||
      Number(raw.durationMonths) < 1 ||
      Number(raw.durationMonths) > 1200)
  )
    bad('Bổ sung mốc HANDOVER/PURCHASE và thời hạn bảo hành 1–1200 tháng.');
  if (JSON.stringify(raw).length > 20000) bad('Điều khoản bảo hành quá dài.');
  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [key, String(value).trim()]),
  );
}
@Injectable()
export class CatalogueService {
  constructor(
    private readonly db: PrismaService,
    private readonly models: EquipmentModelRepository,
    private readonly config: ConfigService,
  ) {}
  private client(timeoutMs = 5000) {
    const baseUrl = this.config.get<string>('MAINTENANCE_SERVICE_URL');
    if (!baseUrl)
      throw new ServiceUnavailableException({
        code: 'MAINTENANCE_NOT_CONFIGURED',
        message: 'Chưa cấu hình dịch vụ bảo trì.',
      });
    return new ServiceHttpClient({
      name: 'maintenance-service',
      baseUrl,
      timeoutMs,
    });
  }
  async list(p: Principal, modelId?: string, page = 1) {
    const tenantId = requireTenantId(p),
      where = { tenantId, isCurrent: true, ...(modelId ? { modelId } : {}) };
    const [items, total] = await Promise.all([
      this.db.catalogueWarranty.findMany({
        where,
        include: {
          model: { select: { name: true, modelCode: true } },
        },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        take: 50,
        skip: (page - 1) * 50,
      }),
      this.db.catalogueWarranty.count({ where }),
    ]);
    return { items, total, page, pageSize: 50 };
  }
  async import(p: Principal, rows: CatalogueRowDto[], preview = false) {
    const tenantId = requireTenantId(p);
    rows.forEach((row) => checkedCatalogueWarranty(row.warranty));
    const declarations = rows.map((row, i) => ({
      sourceRow: i + 2,
      modelCatalog: Object.fromEntries(
        modelFields.flatMap((key) =>
          row[key] === undefined ? [] : [[key, row[key]]],
        ),
      ),
    }));
    const validate = async (db: Prisma.TransactionClient | PrismaService) => {
      const decisions = await planWorkbookCatalog(db, tenantId, declarations);
      const errors: { row: number; message: string }[] = [];
      const modelKeys = new Set<string>(),
        policies = new Map<string, string>();
      for (const [index, row] of rows.entries()) {
        const decision = decisions[index],
          model = workbookModelKey(row);
        if (!decision || 'error' in decision)
          errors.push({
            row: index + 2,
            message:
              decision && 'error' in decision
                ? decision.error.message
                : 'Thiếu model.',
          });
        if (modelKeys.has(model))
          errors.push({
            row: index + 2,
            message:
              'Mỗi model chỉ khai báo một chính sách bảo hành trong file.',
          });
        modelKeys.add(model);
        const policyKey = `${model}:${row.policyCode}:${row.policyVersion}`,
          body = inputHash(checkedCatalogueWarranty(row.warranty));
        if (policies.has(policyKey) && policies.get(policyKey) !== body)
          errors.push({
            row: index + 2,
            message: 'Cùng model/mã/phiên bản bảo hành có nội dung khác nhau.',
          });
        policies.set(policyKey, body);
        if (decision && 'plan' in decision && decision.plan.modelId) {
          const modelId = decision.plan.modelId;
          const existing = await db.catalogueWarranty.findFirst({
            where: {
              tenantId,
              modelId,
              code: row.policyCode,
              revision: row.policyVersion,
            },
          });
          if (existing && inputHash(existing.body) !== body)
            errors.push({
              row: index + 2,
              message:
                'Phiên bản bảo hành đã có nội dung khác. Nhập phiên bản mới.',
            });
          if (existing && !existing.isCurrent)
            errors.push({
              row: index + 2,
              message:
                'Phiên bản bảo hành đã được thay thế. Dùng phiên bản mới.',
            });
        }
      }
      return { decisions, errors };
    };
    if (preview) {
      const { errors } = await validate(this.db);
      return { valid: !errors.length, count: rows.length, errors };
    }
    return this.db.$transaction(
      async (tx) => {
        const lock = `bulk-import:${tenantId}`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))::text`;
        const { decisions, errors } = await validate(tx);
        if (errors.length)
          throw new BadRequestException({
            code: 'CATALOGUE_VALIDATION_FAILED',
            message: 'Sửa các dòng lỗi trước khi nhập.',
            errors,
          });
        const modelIds = new Map<string, string>();
        let created = 0;
        for (const [index, row] of rows.entries()) {
          const decision = decisions[index];
          if (!decision || !('plan' in decision)) bad('Không xác định model.');
          const key = workbookModelKey(row);
          const modelId =
            modelIds.get(key) ??
            (
              await saveWorkbookModel(
                tx,
                this.models,
                p,
                tenantId,
                decision.plan,
              )
            ).modelId;
          modelIds.set(key, modelId);
          const policyKey = {
            tenantId_modelId_code_revision: {
              tenantId,
              modelId,
              code: row.policyCode,
              revision: row.policyVersion,
            },
          };
          const warranty = await tx.catalogueWarranty.upsert({
            where: policyKey,
            update: {},
            create: {
              tenantId,
              modelId,
              code: row.policyCode,
              revision: row.policyVersion,
              body: checkedCatalogueWarranty(row.warranty),
              createdBy: p.userId,
            },
          });
          if (!warranty.isCurrent) {
            await tx.catalogueWarranty.updateMany({
              where: { tenantId, modelId, isCurrent: true },
              data: { isCurrent: false },
            });
            await tx.catalogueWarranty.update({
              where: { id: warranty.id },
              data: { isCurrent: true },
            });
            created++;
          }
        }
        return {
          valid: true,
          imported: created,
          existing: rows.length - created,
          models: modelIds.size,
        };
      },
      { timeout: 180000 },
    );
  }
  async resolveWorkbook(p: Principal, rows: CatalogueResolveRowDto[]) {
    const packages: PackageResolutionCache = new Map();
    const decisions = await planWorkbookCatalog(
      this.db,
      requireTenantId(p),
      rows.map((row) => ({
        modelCatalog: Object.fromEntries(
          modelFields.flatMap((key) =>
            row[key] === undefined ? [] : [[key, row[key]]],
          ),
        ),
      })),
    );
    const output: {
      row: number;
      valid: boolean;
      message?: string;
      modelId?: string;
      serviceCommitment?: Record<string, unknown>;
    }[] = [];
    for (const [index, source] of rows.entries()) {
      try {
        const decision = decisions[index];
        if (!decision || !('plan' in decision) || !decision.plan.modelId)
          bad('Model chưa có. Nhập danh mục thiết bị và bảo hành trước.');
        const row = await this.resolveRow(
          p,
          {
            modelId: decision.plan.modelId,
            assetCode: '',
            serialNumber: source.serialNumber,
            purchaseDate: source.purchaseDate,
            handoverDate: source.handoverDate,
            serviceCommitment: {
              source: 'SELLER_WORKBOOK',
              batchCode: 'PREVIEW',
              warranty: { status: 'UNKNOWN' },
              maintenance: {
                status: source.maintenancePackageCode ? 'YES' : 'NO',
                snapshot: {
                  packageCode: source.maintenancePackageCode ?? '',
                  packageRevision: source.maintenancePackageRevision ?? '',
                },
              },
            },
          },
          packages,
        );
        output.push({
          row: source.sourceRow,
          valid: true,
          modelId: row.modelId,
          serviceCommitment: row.serviceCommitment,
        });
      } catch (error) {
        output.push({
          row: source.sourceRow,
          valid: false,
          message:
            error instanceof Error
              ? error.message
              : 'Không đối chiếu được danh mục.',
        });
      }
    }
    return { rows: output };
  }
  async resolveRow(
    p: Principal,
    row: BulkRow,
    packages: PackageResolutionCache = new Map(),
  ): Promise<BulkRow> {
    const tenantId = requireTenantId(p);
    const device = await this.db.catalogueDevice.findFirst({
      where: {
        tenantId,
        modelId: row.modelId,
        serialNumber: { equals: row.serialNumber.trim(), mode: 'insensitive' },
      },
      include: { warranty: true },
    });
    if (!row.modelId) bad('Chưa xác định model thiết bị.');
    const incoming = { ...sellerTerms(row.serviceCommitment) };
    // Identifiers come from our model policy or frozen record, never from a file.
    delete incoming.catalogueDeviceId;
    delete incoming.catalogueWarrantyId;
    if (!incoming.batchCode?.trim())
      bad('Bổ sung mã lô khi tiếp nhận thiết bị từ danh mục.');
    // A re-import must use the previously frozen package even after it is retired.
    if (device?.equipmentId) {
      const existing = await this.db.equipmentRegistration.findFirst({
        where: { tenantId, equipmentId: device.equipmentId },
      });
      if (existing?.importedCommitment) {
        const frozen = sellerTerms(existing.importedCommitment);
        if (
          (incoming.maintenance.snapshot?.packageCode ?? '') !==
            (frozen.maintenance.snapshot?.packageCode ?? '') ||
          (incoming.maintenance.snapshot?.packageRevision &&
            incoming.maintenance.snapshot.packageRevision !==
              frozen.maintenance.snapshot?.packageRevision)
        )
          bad('Thiết bị đã tiếp nhận với gói khác.');
        const commitment = {
          ...incoming,
          ...(frozen.catalogueDeviceId
            ? { catalogueDeviceId: frozen.catalogueDeviceId }
            : {}),
          ...(frozen.catalogueWarrantyId
            ? { catalogueWarrantyId: frozen.catalogueWarrantyId }
            : {}),
          policyCode: frozen.policyCode,
          policyVersion: frozen.policyVersion,
          warranty: frozen.warranty,
          maintenance: frozen.maintenance,
        };
        return {
          ...row,
          modelId: device.modelId,
          serviceCommitment: commitment,
          warranty: { ...importedWarranty(commitment, row) },
        };
      }
    }
    const modelPolicy = await this.db.catalogueWarranty.findFirst({
      where: { tenantId, modelId: row.modelId, isCurrent: true },
    });
    if (!modelPolicy)
      bad('Model chưa có chính sách bảo hành. Nhập file danh mục model trước.');
    const warranty = checkedCatalogueWarranty(
        modelPolicy.body as Record<string, unknown>,
      ),
      { status, ...snapshot } = warranty;
    let maintenance: {
      status: 'YES' | 'NO';
      snapshot?: Record<string, string>;
    } = { status: 'NO' };
    const code = incoming.maintenance.snapshot?.packageCode;
    if (incoming.maintenance.status === 'YES' && !code)
      bad('Bổ sung mã gói bảo trì bên bán đã chọn.');
    if (code) {
      const revision = incoming.maintenance.snapshot?.packageRevision;
      const cacheKey = `${row.modelId}:${code.trim().toUpperCase()}:${revision ?? ''}`;
      if (!packages.has(cacheKey))
        packages.set(
          cacheKey,
          this.client().request<SelectedPackage>(
            'POST',
            '/maintenance-packages/resolve',
            {
              accessToken: p.accessToken,
              body: {
                modelId: row.modelId,
                code,
                ...(revision ? { revision: Number(revision) } : {}),
              },
            },
          ),
        );
      const selected = await packages.get(cacheKey)!;
      if (
        !validMaintenancePackage(selected.body) ||
        selected.code !== code.trim().toUpperCase()
      )
        bad('Dữ liệu gói bảo trì không hợp lệ.');
      const body = selected.body;
      maintenance = {
        status: 'YES',
        snapshot: {
          packageId: selected.id,
          packageCode: selected.code,
          packageRevision: String(selected.revision),
          packageBody: JSON.stringify(body),
          scope: body.name,
          durationMonths: String(body.durationMonths),
          countBasis: 'PER_EQUIPMENT',
          maintenanceCount: String(body.occurrenceCount),
          frequencyUnit: body.frequencyUnit,
          frequencyValue: String(body.frequencyValue),
          price: body.price,
          currency: body.currency,
        },
      };
    }
    const commitment = {
      ...incoming,
      catalogueWarrantyId: modelPolicy.id,
      policyCode: modelPolicy.code,
      policyVersion: modelPolicy.revision,
      warranty: { status: status as 'YES' | 'NO', snapshot },
      maintenance,
    };
    if (JSON.stringify(commitment).length > 100000)
      bad('Gói và chính sách vượt giới hạn 100 KB.');
    return {
      ...row,
      modelId: row.modelId,
      serviceCommitment: commitment,
      warranty: { ...importedWarranty(commitment, row) },
    };
  }
  async claim(
    tx: Prisma.TransactionClient,
    tenantId: string,
    deviceId: string,
    equipmentId: string,
  ) {
    const updated = await tx.catalogueDevice.updateMany({
      where: {
        tenantId,
        id: deviceId,
        OR: [{ equipmentId: null }, { equipmentId }],
      },
      data: { equipmentId },
    });
    if (updated.count !== 1)
      throw new ConflictException({
        code: 'CATALOGUE_DEVICE_TAKEN',
        message: 'Serial đã được tiếp nhận cho thiết bị khác.',
      });
  }
  async claimModelPolicy(
    tx: Prisma.TransactionClient,
    tenantId: string,
    modelId: string,
    serialNumber: string,
    warrantyId: string,
    equipmentId: string,
  ) {
    const policy = await tx.catalogueWarranty.findFirst({
      where: { id: warrantyId, tenantId, modelId, isCurrent: true },
    });
    if (!policy)
      bad('Chính sách model đã thay đổi. Kiểm tra lại file bàn giao.');
    const existing = await tx.catalogueDevice.findFirst({
      where: {
        tenantId,
        modelId,
        serialNumber: { equals: serialNumber.trim(), mode: 'insensitive' },
      },
    });
    if (existing) {
      if (existing.warrantyId !== warrantyId)
        bad('Serial đã gắn với phiên bản bảo hành khác.');
      await this.claim(tx, tenantId, existing.id, equipmentId);
    } else
      await tx.catalogueDevice.create({
        data: {
          tenantId,
          modelId,
          serialNumber: serialNumber.trim(),
          warrantyId,
          equipmentId,
        },
      });
  }
  async assertRegistered(
    p: Principal,
    modelId: string,
    _serialNumber?: string,
  ) {
    const policy = await this.db.catalogueWarranty.findFirst({
      where: { tenantId: requireTenantId(p), modelId, isCurrent: true },
    });
    if (!policy)
      bad('Model chưa có chính sách bảo hành. Nhập file danh mục model trước.');
    return policy;
  }
  async createEquipment(
    p: Principal,
    input: CreateEquipmentDto,
    repository: EquipmentRepository,
  ) {
    const device = await this.assertRegistered(
      p,
      input.modelId,
      input.serialNumber,
    );
    return this.db.$transaction(async (tx) => {
      const equipment = await repository.createWithHistory(
        requireTenantId(p),
        p.userId,
        input,
        p.roles,
        tx,
      );
      await this.claimModelPolicy(
        tx,
        requireTenantId(p),
        input.modelId,
        input.serialNumber,
        device.id,
        equipment.id,
      );
      return equipment;
    });
  }
  async provision(p: Principal, registrations: { equipmentId: string }[]) {
    if (!registrations.length) return { status: 'READY', planned: 0 };
    if (!p.permissions.has('maintenance:manage'))
      return {
        status: 'PENDING',
        message: 'Cần người có quyền quản lý bảo trì để lập lịch.',
      };
    try {
      return await this.client(180000).request(
        'POST',
        '/planning/imported-packages',
        {
          accessToken: p.accessToken,
          body: {
            equipmentIds: [
              ...new Set(registrations.map((row) => row.equipmentId)),
            ],
          },
        },
      );
    } catch {
      return {
        status: 'PENDING',
        message:
          'Đã lưu thiết bị và gói. Chưa kết nối được dịch vụ bảo trì; mở Bảo trì để tiếp tục theo nhóm.',
      };
    }
  }
}
