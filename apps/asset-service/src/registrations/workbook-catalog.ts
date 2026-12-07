import type { Principal } from '@pbl6/auth';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import type { Prisma } from '../generated/prisma/client';
import { changedFields } from '../history/audit';
import { WorkbookModelInput } from './bulk.dto';

type CatalogDb = Pick<Prisma.TransactionClient, 'equipmentManufacturer' | 'equipmentCategory' | 'equipmentModel'>;
type CatalogDeclaration = { sourceRow?: number; modelCatalog?: Record<string, unknown> };
type CatalogError = { column: string; message: string; classification: 'MISSING_INFORMATION' | 'CONFLICT' };
type CatalogItem = { id: string; code: string; name: string; status: string; reviewRequired: boolean; legacyName: string | null };
type CatalogPlan = {
  input: WorkbookModelInput;
  modelId?: string;
  linkModel: boolean;
  createManufacturer: boolean;
  createCategory: boolean;
};
type CatalogDecision = { plan: CatalogPlan } | { error: CatalogError } | null;
export type CatalogEntry = { id: string; code: string; name: string };
type CatalogSave = {
  modelId: string;
  manufacturer?: CatalogEntry;
  category?: CatalogEntry;
  model?: CatalogEntry;
  linkedModel?: CatalogEntry;
};

const relevantColumns = ['manufacturerCode', 'manufacturerName', 'categoryCode', 'categoryName', 'modelCode', 'modelName'] as const;
const normalized = (value?: string | null) => value?.trim().normalize('NFC').toLowerCase();
const sameName = (left?: string | null, right?: string | null) => !!left && !!right && normalized(left) === normalized(right);
export const workbookModelKey = (input: WorkbookModelInput) => `${input.manufacturerCode}\0${normalized(input.modelCode)}`;
const legacyAlias = (item: CatalogItem) => item.code.startsWith('LEGACY-') && !item.reviewRequired && !!item.legacyName;
const unclassified = (item?: CatalogItem | null) =>
  item?.code === 'LEGACY-UNCLASSIFIED' || (item?.code === 'UNCLASSIFIED' && item.reviewRequired);

function problem(column: string, message: string, classification: CatalogError['classification'] = 'CONFLICT') {
  return { error: { column, message, classification } };
}

function inspectItem(
  item: CatalogItem | undefined,
  code: string,
  name: string | undefined,
  column: 'manufacturer' | 'category',
  label: string,
) {
  if (!item) {
    return name ? null : problem(`${column}Name`, `Bổ sung tên ${label} để tạo mã ${code}.`, 'MISSING_INFORMATION');
  }
  if (item.status !== 'ACTIVE' || item.reviewRequired) {
    return problem(`${column}Code`, `Mã ${label} ${code} đã ngừng dùng hoặc đang chờ đối chiếu.`);
  }
  return name && !sameName(item.name, name)
    ? problem(`${column}Name`, `Mã ${label} ${code} đang có tên «${item.name}» trong danh mục.`)
    : null;
}

export async function planWorkbookCatalog(db: CatalogDb, tenantId: string, rows: CatalogDeclaration[]): Promise<CatalogDecision[]> {
  const parsed = rows.map(row => {
    if (!row.modelCatalog) return null;
    const raw = row.modelCatalog;
    const values = Object.fromEntries(relevantColumns.flatMap(column => {
      const value = raw[column];
      return typeof value === 'string' ? [[column, value.trim()]] : value === undefined ? [] : [[column, value]];
    }));
    const input = plainToInstance(WorkbookModelInput, values);
    const invalid = validateSync(input);
    if (invalid.length) {
      return problem(invalid.map(item => item.property).join(','), 'Kiểm tra các trường mã và tên danh mục theo mẫu.', 'MISSING_INFORMATION');
    }
    input.manufacturerCode = input.manufacturerCode.toUpperCase();
    input.categoryCode = input.categoryCode.toUpperCase();
    return { input };
  });
  const entries = parsed.flatMap(row => row && 'input' in row ? [row.input] : []);
  if (!entries.length) return parsed.map(row => row && 'error' in row ? row : null);

  const namesByBrand = new Map<string, Set<string>>();
  const namesByType = new Map<string, Set<string>>();
  const namesByModel = new Map<string, Set<string>>();
  const typesByModel = new Map<string, Set<string>>();
  const codesByNamedModel = new Map<string, Set<string>>();
  function record(map: Map<string, Set<string>>, key: string, value: string | undefined) {
    if (!value) return;
    const values = map.get(key) ?? new Set<string>();
    values.add(value);
    map.set(key, values);
  }
  for (const input of entries) {
    const key = workbookModelKey(input);
    record(namesByBrand, input.manufacturerCode, normalized(input.manufacturerName));
    record(namesByType, input.categoryCode, normalized(input.categoryName));
    record(namesByModel, key, normalized(input.modelName));
    record(typesByModel, key, input.categoryCode);
    if (input.manufacturerName) {
      record(codesByNamedModel, `${normalized(input.manufacturerName)}\0${normalized(input.modelCode)}`, input.manufacturerCode);
    }
  }
  const [brands, types, models] = await Promise.all([
    db.equipmentManufacturer.findMany({ where: { tenantId, code: { in: [...new Set(entries.map(row => row.manufacturerCode))] } } }),
    db.equipmentCategory.findMany({ where: { tenantId, code: { in: [...new Set(entries.map(row => row.categoryCode))] } } }),
    db.equipmentModel.findMany({
      where: { tenantId, modelCode: { in: [...new Set(entries.map(row => row.modelCode))], mode: 'insensitive' } },
      include: { manufacturerRef: true, categoryRef: true },
    }),
  ]);
  const brandByCode = new Map(brands.map(row => [row.code, row]));
  const typeByCode = new Map(types.map(row => [row.code, row]));
  const modelsByCode = new Map<string | undefined, typeof models>();
  for (const model of models) {
    const code = normalized(model.modelCode);
    const matches = modelsByCode.get(code) ?? [];
    matches.push(model);
    modelsByCode.set(code, matches);
  }
  const decisions = parsed.map<CatalogDecision>(row => {
    if (!row || !('input' in row)) return row;
    const input = row.input;
    const key = workbookModelKey(input);
    if ((namesByBrand.get(input.manufacturerCode)?.size ?? 0) > 1) {
      return problem('manufacturerCode,manufacturerName', 'Cùng mã hãng có nhiều tên khác nhau trong file.');
    }
    if ((namesByType.get(input.categoryCode)?.size ?? 0) > 1) {
      return problem('categoryCode,categoryName', 'Cùng mã loại có nhiều tên khác nhau trong file.');
    }
    if ((typesByModel.get(key)?.size ?? 0) > 1 || (namesByModel.get(key)?.size ?? 0) > 1) {
      return problem('manufacturerCode,categoryCode,modelCode,modelName', 'Cùng hãng và mã model có loại hoặc tên khác nhau trong file.');
    }
    const brand = brandByCode.get(input.manufacturerCode);
    const type = typeByCode.get(input.categoryCode);
    const itemError = inspectItem(brand, input.manufacturerCode, input.manufacturerName, 'manufacturer', 'hãng')
      ?? inspectItem(type, input.categoryCode, input.categoryName, 'category', 'loại thiết bị');
    if (itemError) return itemError;
    const namedModel = `${normalized(brand?.name ?? input.manufacturerName)}\0${normalized(input.modelCode)}`;
    if ((codesByNamedModel.get(namedModel)?.size ?? 0) > 1) {
      return problem('manufacturerCode,modelCode', 'Cùng tên hãng và model có nhiều mã hãng trong file.');
    }
    const candidates = (modelsByCode.get(normalized(input.modelCode)) ?? []).filter(model =>
      model.manufacturerRef?.code === input.manufacturerCode ||
      sameName(model.manufacturerRef?.name ?? model.manufacturer, brand?.name ?? input.manufacturerName));
    if (candidates.length > 1) return problem('manufacturerCode,modelCode', 'Có nhiều model trùng mã trong hãng này. Cần đối chiếu danh mục.');
    const model = candidates[0];
    if (!model && !input.modelName) return problem('modelName', `Bổ sung tên để tạo model ${input.modelCode}.`, 'MISSING_INFORMATION');
    let linkModel = false;
    if (model) {
      if (model.status !== 'ACTIVE') return problem('modelCode', `Model ${model.modelCode} đã ngừng dùng.`);
      if (input.modelName && !sameName(model.name, input.modelName)) {
        return problem('modelName', `Model ${model.modelCode} đang có tên «${model.name}» trong danh mục.`);
      }
      const legacyBrand = !model.manufacturerRef || legacyAlias(model.manufacturerRef);
      const legacyType = !model.categoryRef || legacyAlias(model.categoryRef) || unclassified(model.categoryRef);
      const previousCategory = model.categoryRef?.legacyName ?? model.category;
      const unnamedType = !previousCategory || unclassified(model.categoryRef);
      const matchesType = model.categoryRef?.code === input.categoryCode ||
        (legacyType && (unnamedType || sameName(previousCategory, type?.name ?? input.categoryName)));
      if ((!legacyBrand && model.manufacturerRef?.code !== input.manufacturerCode) || !matchesType) {
        const actual = [model.manufacturerRef?.code, model.categoryRef?.code, model.modelCode].filter(Boolean).join(' / ');
        return problem('manufacturerCode,categoryCode,modelCode', `Model đã có bộ mã ${actual}. Đối chiếu mã hãng và loại trong file.`);
      }
      linkModel = model.manufacturerRef?.code !== input.manufacturerCode || model.categoryRef?.code !== input.categoryCode;
    }
    return { plan: { input, ...(model ? { modelId: model.id } : {}), linkModel, createManufacturer: !brand, createCategory: !type } };
  });
  const hierarchyByModel = new Map<string, Set<string>>();
  for (const decision of decisions) {
    if (!decision || !('plan' in decision) || !decision.plan.modelId) continue;
    const { modelId, input } = decision.plan;
    record(hierarchyByModel, modelId, `${input.manufacturerCode}\0${input.categoryCode}`);
  }
  return decisions.map(decision => {
    if (!decision || !('plan' in decision) || !decision.plan.modelId) return decision;
    return (hierarchyByModel.get(decision.plan.modelId)?.size ?? 0) > 1
      ? problem('manufacturerCode,categoryCode,modelCode', 'Cùng model có nhiều bộ mã hãng và loại trong file.')
      : decision;
  });
}

export async function saveWorkbookModel(
  tx: Prisma.TransactionClient,
  repository: EquipmentModelRepository,
  principal: Principal,
  tenantId: string,
  plan: CatalogPlan,
): Promise<CatalogSave> {
  const { input, modelId, linkModel } = plan;
  const brandKey = { tenantId_code: { tenantId, code: input.manufacturerCode } };
  const typeKey = { tenantId_code: { tenantId, code: input.categoryCode } };
  const manufacturerCreated = plan.createManufacturer && input.manufacturerName && (await tx.equipmentManufacturer.createMany({
    data: { tenantId, code: input.manufacturerCode, name: input.manufacturerName }, skipDuplicates: true,
  })).count > 0;
  const categoryCreated = plan.createCategory && input.categoryName && (await tx.equipmentCategory.createMany({
    data: { tenantId, code: input.categoryCode, name: input.categoryName }, skipDuplicates: true,
  })).count > 0;
  const manufacturer = await tx.equipmentManufacturer.findUnique({ where: brandKey });
  const category = await tx.equipmentCategory.findUnique({ where: typeKey });
  const itemError = inspectItem(manufacturer ?? undefined, input.manufacturerCode, input.manufacturerName, 'manufacturer', 'hãng')
    ?? inspectItem(category ?? undefined, input.categoryCode, input.categoryName, 'category', 'loại thiết bị');
  if (itemError) throw new Error(itemError.error.message);
  if (!manufacturer || !category) throw new Error('Không tìm thấy hãng hoặc loại thiết bị.');
  const additions = {
    ...(manufacturerCreated ? { manufacturer: { id: manufacturer.id, code: manufacturer.code, name: manufacturer.name } } : {}),
    ...(categoryCreated ? { category: { id: category.id, code: category.code, name: category.name } } : {}),
  };
  if (modelId) {
    if (!linkModel) return { modelId, ...additions };
    const model = await tx.equipmentModel.findUniqueOrThrow({ where: { id: modelId, tenantId } });
    const before = { manufacturerId: model.manufacturerId, categoryId: model.categoryId, category: model.category };
    const after = { manufacturerId: manufacturer.id, categoryId: category.id, category: category.name };
    if (before.manufacturerId === after.manufacturerId && before.categoryId === after.categoryId && before.category === after.category)
      return { modelId, ...additions };
    await tx.equipmentModel.update({ where: { id: modelId, tenantId }, data: after });
    await tx.equipmentModelHistory.create({ data: {
      tenantId, modelId, eventType: 'MODEL_UPDATED', actorId: principal.userId, actorRoles: [...principal.roles],
      changes: changedFields(before, after),
    } });
    return { modelId, ...additions, linkedModel: { id: model.id, code: model.modelCode, name: model.name } };
  }
  if (!input.modelName) throw new Error('Thiếu tên model.');
  const model = await repository.create(tenantId, {
    manufacturer: manufacturer.name, category: category.name, modelCode: input.modelCode, name: input.modelName,
  }, { manufacturerId: manufacturer.id, categoryId: category.id }, principal.userId, principal.roles, tx);
  return { modelId: model.id, ...additions, model: { id: model.id, code: model.modelCode, name: model.name } };
}
