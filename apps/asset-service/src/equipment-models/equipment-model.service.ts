import { EquipmentCatalogService } from './equipment-catalog.service';
import { Injectable, NotFoundException } from '@nestjs/common';
import { dataScope, type Principal } from '@pbl6/auth';
import { toPage, type Page } from '@pbl6/service-kit';
import type { CreateEquipmentModelDto } from './dto/create-equipment-model.dto';
import type { ListEquipmentModelsQueryDto } from './dto/list-equipment-models-query.dto';
import type { UpdateEquipmentModelDto } from './dto/update-equipment-model.dto';
import {
  EquipmentModelRepository,
  type EquipmentModelWithCount,
} from './equipment-model.repository';

export interface EquipmentModelResponse {
  id: string;
  manufacturer: string;
  manufacturerId: string | null;
  manufacturerCode: string | null;
  manufacturerName: string | null;
  modelCode: string;
  name: string;
  category: string | null;
  categoryId: string | null;
  categoryCode: string | null;
  categoryName: string | null;
  taxonomyReviewRequired: boolean;
  description: string | null;
  status: string;
  equipmentCount: number;
  createdAt: string;
  updatedAt: string;
}

function toResponse(row: EquipmentModelWithCount): EquipmentModelResponse {
  return {
    id: row.id,
    manufacturer: row.manufacturer,
    manufacturerId: row.manufacturerId,
    manufacturerCode: row.manufacturerRef?.code ?? null,
    manufacturerName: row.manufacturerRef?.name ?? null,
    modelCode: row.modelCode,
    name: row.name,
    category: row.category,
    categoryId: row.categoryId,
    categoryCode: row.categoryRef?.code ?? null,
    categoryName: row.categoryRef?.name ?? null,
    taxonomyReviewRequired: Boolean(row.manufacturerRef?.reviewRequired || row.categoryRef?.reviewRequired),
    description: row.description,
    status: row.status,
    equipmentCount: row._count.equipments,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

@Injectable()
export class EquipmentModelService {
  constructor(
    private readonly repository: EquipmentModelRepository,
    private readonly catalog: EquipmentCatalogService,
  ) {}

  async detail(p: Principal, id: string) {
    const row = await this.repository.findScopedWithCount(
      dataScope(p).tenantId,
      id,
    );
    if (!row)
      throw new NotFoundException({
        code: 'MODEL_NOT_FOUND',
        message: 'Model not found',
      });
    return toResponse(row);
  }
  async list(
    principal: Principal,
    query: ListEquipmentModelsQueryDto,
  ): Promise<Page<EquipmentModelResponse>> {
    const { tenantId } = dataScope(principal);
    const { rows, total } = await this.repository.list(tenantId, query);
    return toPage(rows.map(toResponse), total, query);
  }

  async create(
    principal: Principal,
    input: CreateEquipmentModelDto,
  ): Promise<EquipmentModelResponse> {
    const { tenantId } = dataScope(principal);
    const [manufacturer, category] = await Promise.all([
      this.catalog.resolveManufacturer(principal, {
        code: input.manufacturerCode,
        name: input.manufacturer,
      }),
      this.catalog.resolveCategory(principal, {
        code: input.categoryCode,
        name: input.category,
      }),
    ]);
    return toResponse(
      await this.repository.create(
        tenantId,
        input,
        { manufacturerId: manufacturer.id, categoryId: category.id },
        principal.userId,
        principal.roles,
      ),
    );
  }

  async update(
    principal: Principal,
    id: string,
    input: UpdateEquipmentModelDto,
  ): Promise<EquipmentModelResponse> {
    const { tenantId } = dataScope(principal);
    if (!(await this.repository.findScoped(tenantId, id))) {
      throw new NotFoundException({
        code: 'MODEL_NOT_FOUND',
        message: 'Model not found',
      });
    }
    return toResponse(
      await this.repository.update(
        tenantId,
        id,
        input,
        principal.userId,
        principal.roles,
      ),
    );
  }
}
