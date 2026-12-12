import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { requireTenantId, type Principal } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { validMaintenancePackage } from '@pbl6/event-contracts';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '../generated/prisma/client.js';

@Injectable()
export class PackagesService {
  private readonly asset: ServiceHttpClient;
  constructor(
    private readonly db: PrismaService,
    config: ConfigService,
  ) {
    this.asset = new ServiceHttpClient({
      name: 'asset-service',
      baseUrl: config.getOrThrow('ASSET_SERVICE_URL'),
    });
  }
  async list(p: Principal, modelId: string) {
    return {
      items: await this.db.maintenancePackage.findMany({
        where: { tenantId: requireTenantId(p), modelId },
        orderBy: [{ code: 'asc' }, { revision: 'desc' }],
        take: 500,
      }),
    };
  }
  async coverage(p: Principal) {
    const rows = await this.db.maintenancePackage.findMany({
      where: { tenantId: requireTenantId(p), status: 'ACTIVE' },
      select: { modelId: true },
      distinct: ['modelId'],
    });
    return { modelIds: rows.map((row) => row.modelId) };
  }
  async resolve(
    p: Principal,
    modelId: string,
    code: string,
    revision?: number,
  ) {
    const row = await this.db.maintenancePackage.findFirst({
      where: {
        tenantId: requireTenantId(p),
        modelId,
        code: code.trim().toUpperCase(),
        ...(revision === undefined ? {} : { revision }),
        status: 'ACTIVE',
      },
    });
    if (!row || !validMaintenancePackage(row.body))
      throw new NotFoundException({
        code: 'PACKAGE_NOT_AVAILABLE',
        message: 'Gói không tồn tại, đã ngừng áp dụng hoặc không thuộc model.',
      });
    return row;
  }
  async create(
    p: Principal,
    modelId: string,
    code: string,
    body: Record<string, unknown>,
    expectedRevision: number,
  ) {
    if (!validMaintenancePackage(body))
      throw new BadRequestException({
        code: 'INVALID_PACKAGE',
        message:
          'Kiểm tra thời hạn, chu kỳ, số lần, giá VND và kế hoạch. Mỗi kỳ phải thuộc đúng một kế hoạch có checklist.',
      });
    const model = await this.asset.get<{ id: string; status: string }>(
      `/equipment-models/${modelId}`,
      { accessToken: p.accessToken },
    );
    if (
      model.id.toLowerCase() !== modelId.toLowerCase() ||
      model.status !== 'ACTIVE'
    )
      throw new BadRequestException({
        code: 'MODEL_INACTIVE',
        message: 'Model không hoạt động.',
      });
    const tenantId = requireTenantId(p),
      normalizedCode = code.trim().toUpperCase();
    return this.db.$transaction(async (tx) => {
      const lock = `package:${tenantId}:${modelId}:${normalizedCode}`;
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lock},0))::text`;
      const last = await tx.maintenancePackage.findFirst({
        where: { tenantId, modelId, code: normalizedCode },
        orderBy: { revision: 'desc' },
      });
      if ((last?.revision ?? 0) !== expectedRevision)
        throw new ConflictException({
          code: 'PACKAGE_VERSION_CONFLICT',
          message: 'Gói đã thay đổi. Tải lại trước khi lưu phiên bản mới.',
        });
      await tx.maintenancePackage.updateMany({
        where: { tenantId, modelId, code: normalizedCode, status: 'ACTIVE' },
        data: { status: 'RETIRED' },
      });
      const row = await tx.maintenancePackage.create({
        data: {
          tenantId,
          modelId,
          code: normalizedCode,
          revision: expectedRevision + 1,
          createdBy: p.userId,
          body: body as Prisma.InputJsonValue,
        },
      });
      await tx.modelPolicyAudit.create({
        data: {
          tenantId,
          modelId,
          revisionId: row.id,
          actorId: p.userId,
          action: 'PACKAGE_CREATED',
          payload: { code: row.code, revision: row.revision, body: row.body },
        },
      });
      return row;
    });
  }
  async retire(p: Principal, id: string) {
    const tenantId = requireTenantId(p);
    return this.db.$transaction(async (tx) => {
      const row = await tx.maintenancePackage.findFirst({
        where: { tenantId, id, status: 'ACTIVE' },
      });
      if (!row)
        throw new NotFoundException({
          code: 'PACKAGE_NOT_AVAILABLE',
          message: 'Gói không hoạt động.',
        });
      const result = await tx.maintenancePackage.updateMany({
        where: { tenantId, id, status: 'ACTIVE' },
        data: { status: 'RETIRED' },
      });
      if (result.count)
        await tx.modelPolicyAudit.create({
          data: {
            tenantId,
            modelId: row.modelId,
            revisionId: id,
            actorId: p.userId,
            action: 'PACKAGE_RETIRED',
            payload: { code: row.code, revision: row.revision },
          },
        });
      return { retired: true };
    });
  }
}
