import { Injectable } from '@nestjs/common';
import { type EquipmentModel, Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service';
import { escapeLikePattern } from '../common/search';
import type { CreateEquipmentModelDto } from './dto/create-equipment-model.dto';
import type { ListEquipmentModelsQueryDto } from './dto/list-equipment-models-query.dto';
import type { UpdateEquipmentModelDto } from './dto/update-equipment-model.dto';
import { changedFields } from '../history/audit';

const includeEquipmentCount = {
  _count: { select: { equipments: true } },
  manufacturerRef: true,
  categoryRef: true,
} satisfies Prisma.EquipmentModelInclude;
export type EquipmentModelWithCount = Prisma.EquipmentModelGetPayload<{
  include: typeof includeEquipmentCount;
}>;

@Injectable()
export class EquipmentModelRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    tenantId: string,
    query: ListEquipmentModelsQueryDto,
  ): Promise<{ rows: EquipmentModelWithCount[]; total: number }> {
    const q = query.q?.trim();
    const search = q ? escapeLikePattern(q) : undefined;
    const where: Prisma.EquipmentModelWhereInput = {
      tenantId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.manufacturerId ? { manufacturerId: query.manufacturerId } : {}),
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(search
        ? {
            OR: [
              { manufacturer: { contains: search, mode: 'insensitive' } },
              { category: { contains: search, mode: 'insensitive' } },
              { modelCode: { contains: search, mode: 'insensitive' } },
              { name: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const field = query.sort.startsWith('-') ? query.sort.slice(1) : query.sort;
    const direction = query.sort.startsWith('-') ? 'desc' : 'asc';
    const orderBy: Prisma.EquipmentModelOrderByWithRelationInput[] = [
      { [field]: direction },
      { id: 'asc' },
    ];
    const [rows, total] = await Promise.all([
      this.prisma.equipmentModel.findMany({
        where,
        include: includeEquipmentCount,
        orderBy,
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.equipmentModel.count({ where }),
    ]);
    return { rows, total };
  }

  findScoped(tenantId: string, id: string): Promise<EquipmentModel | null> {
    return this.prisma.equipmentModel.findFirst({ where: { tenantId, id } });
  }

  findScopedWithCount(
    tenantId: string,
    id: string,
  ): Promise<EquipmentModelWithCount | null> {
    return this.prisma.equipmentModel.findFirst({
      where: { tenantId, id },
      include: includeEquipmentCount,
    });
  }

  create(
    tenantId: string,
    input: CreateEquipmentModelDto,
    taxonomy: { manufacturerId: string; categoryId: string },
    actorId?: string,
    roles: readonly string[] = [],
    transaction?: Prisma.TransactionClient,
  ): Promise<EquipmentModelWithCount> {
    const create = async (tx: Prisma.TransactionClient) => {
      const row = await tx.equipmentModel.create({
        include: includeEquipmentCount,
        data: {
          tenantId,
          manufacturer: input.manufacturer,
          manufacturerId: taxonomy.manufacturerId,
          modelCode: input.modelCode,
          name: input.name,
          category: input.category ?? null,
          categoryId: taxonomy.categoryId,
          description: input.description ?? null,
        },
      });
      await tx.equipmentModelHistory.create({
        data: {
          tenantId,
          modelId: row.id,
          eventType: 'MODEL_CREATED',
          actorId: actorId ?? null,
          actorRoles: [...roles],
          changes: changedFields(
            {},
            {
              manufacturer: row.manufacturer,
              manufacturerId: row.manufacturerId,
              modelCode: row.modelCode,
              name: row.name,
              category: row.category,
              categoryId: row.categoryId,
              description: row.description,
              status: row.status,
            },
          ),
        },
      });
      return row;
    };
    return transaction ? create(transaction) : this.prisma.$transaction(create);
  }

  update(
    tenantId: string,
    id: string,
    input: UpdateEquipmentModelDto,
    actorId?: string,
    roles: readonly string[] = [],
  ): Promise<EquipmentModelWithCount> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM equipment_models WHERE tenant_id = ${tenantId}::uuid AND id = ${id}::uuid FOR UPDATE`;
      const before = await tx.equipmentModel.findUniqueOrThrow({
        where: { id, tenantId },
      });
      const row = await tx.equipmentModel.update({
        where: { id, tenantId },
        include: includeEquipmentCount,
        data: { status: input.status },
      });
      const changes = changedFields(
        { status: before.status },
        { status: row.status },
      );
      if (Object.keys(changes as object).length)
        await tx.equipmentModelHistory.create({
          data: {
            tenantId,
            modelId: id,
            eventType: 'MODEL_UPDATED',
            actorId: actorId ?? null,
            actorRoles: [...roles],
            changes,
          },
        });
      return row;
    });
  }
}
