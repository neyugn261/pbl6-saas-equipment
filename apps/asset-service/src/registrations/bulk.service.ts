import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { dataScope, type Principal } from '@pbl6/auth';
import { isUUID, validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EquipmentService } from '../equipment/equipment.service';
import { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import { todayInVietnam } from '../equipment/equipment.repository';
import { RegistrationService, checkedServiceCommitment, inputHash } from './registration.service';
import { BulkEquipmentUpdateInput, BulkInput, BulkRow, parseEquipmentCsv, type WorkbookCatalogRow } from './bulk.dto';
import { invalidInput, maintenanceChoice, warrantyChoice } from './registration.dto';
import { planWorkbookCatalog, saveWorkbookModel, workbookModelKey } from './workbook-catalog';

function commitmentHash(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return inputHash(value);
  const commitment = { ...value } as Record<string, unknown>;
  for (const service of ['warranty', 'maintenance']) {
    const entry = commitment[service] as { snapshot?: Record<string, unknown> } | undefined;
    if (!entry?.snapshot || typeof entry.snapshot !== 'object' || Array.isArray(entry.snapshot)) continue;
    const snapshot = Object.fromEntries(Object.entries(entry.snapshot).filter(([, field]) => field !== ''));
    commitment[service] = { ...entry, snapshot };
  }
  return inputHash(commitment);
}

@Injectable()
export class BulkHandoverService {
  constructor(
    private readonly db: PrismaService,
    private readonly registrations: RegistrationService,
    private readonly equipment: EquipmentService,
    private readonly modelRepository: EquipmentModelRepository,
  ) {}

  rows(input: BulkInput) {
    if ((input.csv === undefined) === (input.rows === undefined))
      invalidInput('Provide either csv or rows');
    const rows = (
      input.rows ?? parseEquipmentCsv(input.csv!, input.defaultModelId)
    ).map(row => plainToInstance(BulkRow, row));
    if (!rows.length || rows.length > 2000)
      invalidInput('Provide 1–2,000 equipment rows');
    return rows;
  }
  private equipmentDetails(input: BulkInput, row: BulkRow) {
    return {
      assetCode: row.assetCode.trim(),
      serialNumber: row.serialNumber.trim(),
      ...(row.displayName === undefined ? {} : { displayName: row.displayName }),
      ...(row.purchaseDate === undefined ? {} : { purchaseDate: row.purchaseDate }),
      ...(row.handoverDate === undefined ? {} : { handoverDate: row.handoverDate }),
      ...(row.installationDate === undefined ? {} : { installationDate: row.installationDate }),
      ...(row.commissionedDate === undefined ? {} : { commissionedDate: row.commissionedDate }),
      customerId: row.customerId ?? input.customerId,
      customerSiteId: row.customerSiteId ?? input.customerSiteId,
      ...(row.locationId === undefined ? {} : { locationId: row.locationId }),
      ...(row.locationId || !input.defaultLocationId ? {} : { locationId: input.defaultLocationId }),
    };
  }
  private issue(row: Pick<BulkRow, 'sourceRow' | 'sheet'>, index: number, column: string, message: string, classification = 'MISSING_INFORMATION') {
    return {
      row: row.sourceRow ?? index + 2,
      sheet: row.sheet ?? 'Thiết bị bàn giao',
      column,
      valid: false,
      classification,
      message,
      suggestion: classification === 'CONFLICT'
        ? 'Đối chiếu mã tài sản, model + serial và chủ sở hữu; không chuyển chủ bằng nhập file.'
        : classification === 'DUPLICATE'
          ? 'Giữ một dòng cho mỗi mã tài sản và model + serial rồi nhập lại.'
          : `Sửa ${column} theo thông báo rồi nhập lại dòng này.`,
    };
  }
  private async existing(p: Principal, input: BulkInput, row: BulkRow, db = this.db as Pick<PrismaService, 'equipment'>) {
    // Read all matches: code and model/serial may collide with two different machines.
    const matches = await db.equipment.findMany({
      where: { tenantId: dataScope(p).tenantId, OR: [
        { assetCode: { equals: row.assetCode.trim(), mode: 'insensitive' } },
        ...(row.modelId ? [{ modelId: row.modelId, serialNumber: { equals: row.serialNumber.trim(), mode: 'insensitive' as const } }] : []),
      ] },
      include: { registration: true },
    });
    const eq = matches[0];
    if (!eq) return null;
    const same = matches.length === 1 && eq.assetCode === row.assetCode.trim() &&
      eq.modelId.toLowerCase() === row.modelId?.toLowerCase() && eq.serialNumber === row.serialNumber.trim() &&
      eq.customerId.toLowerCase() === (row.customerId ?? input.customerId).toLowerCase() &&
      eq.customerSiteId.toLowerCase() === (row.customerSiteId ?? input.customerSiteId).toLowerCase() &&
      (eq.locationId ?? '').toLowerCase() === (row.locationId ?? input.defaultLocationId ?? '').toLowerCase() &&
      (!eq.registration?.deliveryMethod || eq.registration.deliveryMethod === (row.deliveryMethod ?? input.deliveryMethod)) &&
      (!row.installationDate || eq.installationDate?.toISOString().slice(0, 10) === row.installationDate) &&
      (!row.commissionedDate || eq.commissionedDate?.toISOString().slice(0, 10) === row.commissionedDate) &&
      (!row.serviceCommitment || !eq.registration || commitmentHash(eq.registration.importedCommitment) === commitmentHash(row.serviceCommitment));
    return { eq, same };
  }
  async previewCatalog(p: Principal, rows: WorkbookCatalogRow[]) {
    const decisions = await planWorkbookCatalog(this.db, dataScope(p).tenantId, rows);
    return { rows: rows.map((row, index) => {
      const decision = decisions[index];
      if (!decision) return this.issue(row, index, 'modelCode', 'Thiếu thông tin danh mục model.');
      if ('error' in decision) {
        const { column, message, classification } = decision.error;
        return this.issue(row, index, column, message, classification);
      }
      const { plan } = decision;
      return {
        row: row.sourceRow, valid: true, modelId: plan.modelId,
        manufacturerCode: plan.input.manufacturerCode, categoryCode: plan.input.categoryCode,
        modelCode: plan.input.modelCode, createManufacturer: plan.createManufacturer,
        createCategory: plan.createCategory, createModel: !plan.modelId, linkModel: plan.linkModel,
      };
    }) };
  }
  async preview(p: Principal, input: BulkInput) {
    const rows = this.rows(input);
    const catalog = await planWorkbookCatalog(this.db, dataScope(p).tenantId, rows);
    const plans = catalog.map(decision => decision && 'plan' in decision ? decision.plan : null);
    const modelIds = rows.map((row, index) => plans[index]?.modelId ?? row.modelId);
    const modelKeys = rows.map((_, index) => {
      const plan = plans[index];
      return modelIds[index]?.toLowerCase() ?? (plan ? workbookModelKey(plan.input) : undefined);
    });
    const results = [];
    const ownersByIdentity = new Map<string, Set<string>>();
    for (const [index, row] of rows.entries()) {
      const modelKey = modelKeys[index];
      if (typeof row.assetCode !== 'string' || typeof row.serialNumber !== 'string' || !modelKey) continue;
      const identity = inputHash({ modelId: modelKey, assetCode: row.assetCode.trim().toLowerCase(), serialNumber: row.serialNumber.trim().toLowerCase(),
        customerId: row.customerId ?? input.customerId, customerSiteId: row.customerSiteId ?? input.customerSiteId,
        locationId: row.locationId ?? input.defaultLocationId ?? null, serviceCommitment: row.serviceCommitment ?? null,
        deliveryMethod: row.deliveryMethod ?? input.deliveryMethod, purchaseDate: row.purchaseDate, handoverDate: row.handoverDate,
        installationDate: row.installationDate, commissionedDate: row.commissionedDate });
      for (const key of [`code:${row.assetCode.trim().toLowerCase()}`, `serial:${modelKey}:${row.serialNumber.trim().toLowerCase()}`]) {
        const identities = ownersByIdentity.get(key) ?? new Set<string>(); identities.add(identity); ownersByIdentity.set(key, identities);
      }
    }
    // Request-local cache includes every field inspected by validateCreate, except unique machine identity.
    // Tenant/principal is fixed for this invocation; never share scope validation between requests.
    const validatedInputs = new Set<string>();
    const seenCodes = new Set<string>(), seenSerials = new Set<string>();
    for (const [index, row] of rows.entries()) {
      let column = 'modelId';
      try {
        const errors = validateSync(plainToInstance(BulkRow, row), { whitelist: true, forbidNonWhitelisted: true });
        if (errors.length) {
          const issues = errors.map(error => this.issue(row, index, error.property, Object.values(error.constraints ?? {}).join('; ')));
          results.push({ ...issues[0], issues });
          continue;
        }
        if ((row.modelId === undefined) === (row.modelCatalog === undefined)) {
          results.push(this.issue(row, index, 'modelId,modelCatalog', 'Chọn một model có sẵn hoặc khai báo bộ mã danh mục trong file.'));
          continue;
        }
        const decision = catalog[index];
        if (decision && 'error' in decision) {
          const { column: field, message, classification } = decision.error;
          results.push(this.issue(row, index, field, message, classification));
          continue;
        }
        const codeKey = row.assetCode.trim().toLowerCase();
        const serialKey = `${modelKeys[index]}:${row.serialNumber.trim().toLowerCase()}`;
        if ((ownersByIdentity.get(`code:${codeKey}`)?.size ?? 0) > 1 || (ownersByIdentity.get(`serial:${serialKey}`)?.size ?? 0) > 1) {
          results.push(this.issue(row, index, 'assetCode,modelId,serialNumber,customerId,customerSiteId', 'Các dòng cùng định danh có chủ sở hữu hoặc nội dung khác nhau; đối chiếu tất cả dòng liên quan.', 'CONFLICT'));
          continue;
        }
        if (seenCodes.has(codeKey) || seenSerials.has(serialKey)) {
          results.push(this.issue(row, index, 'assetCode,modelId,serialNumber', 'Trùng mã tài sản hoặc model + serial trong workbook.', 'DUPLICATE'));
          continue;
        }
        seenCodes.add(codeKey); seenSerials.add(serialKey);
        column = 'serviceCommitment';
        if (row.serviceCommitment) checkedServiceCommitment(row.serviceCommitment);
        column = 'warranty';
        const warranty = warrantyChoice(row.warranty);
        if (warranty.mode !== 'UNCONFIRMED' && !p.permissions.has('warranty:manage')) throw new Error('Thiếu quyền quản lý bảo hành.');
        column = 'maintenance';
        const maintenance = maintenanceChoice(row.maintenance);
        if (maintenance.mode !== 'UNCONFIRMED' && !p.permissions.has('maintenance:manage')) throw new Error('Thiếu quyền quản lý bảo trì.');
        const today = todayInVietnam();
        for (const field of ['handoverDate', 'installationDate', 'commissionedDate'] as const) {
          const date = row[field];
          if (!date) continue;
          column = field;
          if (date > today) throw new Error('Ngày thực tế không được ở tương lai.');
          if (field !== 'handoverDate' && (row.deliveryMethod ?? input.deliveryMethod) === 'STORE')
            throw new Error('Chỉ ghi ngày lắp đặt và đưa vào sử dụng khi bàn giao tại cơ sở.');
        }
        column = 'modelId,customerId,customerSiteId,locationId,purchaseDate';
        // Always validate backend tenant/customer/site scope, including EXISTING rows.
        const details = this.equipmentDetails(input, row);
        const modelId = modelIds[index];
        const validationKey = inputHash({ ...details, modelId, assetCode: undefined, serialNumber: undefined });
        if (!validatedInputs.has(validationKey)) {
          if (modelId) await this.equipment.validateCreate(p, { ...details, modelId });
          else await this.equipment.validateCreateDetails(p, details);
          validatedInputs.add(validationKey);
        }
        const match = await this.existing(p, input, { ...row, modelId });
        if (match && !match.same) {
          results.push(this.issue(row, index, 'assetCode,modelId,serialNumber,customerId,customerSiteId', 'Mã tài sản hoặc model + serial đã thuộc hồ sơ khác.', 'CONFLICT'));
          continue;
        }
        results.push({ row: row.sourceRow ?? index + 2, sheet: row.sheet ?? 'Thiết bị bàn giao', valid: true,
          classification: match ? 'EXISTING' : 'NEW' });
      } catch (error) {
        results.push(this.issue(row, index, column, error instanceof Error ? error.message : 'Invalid equipment'));
      }
    }
    return { valid: results.every(r => r.valid), count: rows.length, rows: results,
      nextStep: 'CREATE_DRAFTS_THEN_CONFIRM_POLICIES_PER_EQUIPMENT' };
  }
  async create(p: Principal, input: BulkInput, key: string) {
    if (!isUUID(key)) invalidInput('Idempotency-Key must be a UUID');
    const tenantId = dataScope(p).tenantId, rows = this.rows(input);
    const hash = inputHash({ ...input, csv: undefined, rows });
    const prior = await this.db.bulkHandover.findFirst({ where: { id: key, tenantId, actorId: p.userId } });
    if (prior) return this.replay(prior, hash);
    const check = await this.preview(p, input);
    if (!check.valid && !input.allowPartial) {
      throw new UnprocessableEntityException({ code: 'BULK_VALIDATION_FAILED', message: 'Correct invalid rows or confirm valid rows with allowPartial', details: check });
    }
    return this.db.$transaction(async tx => {
      // Serialize overlapping imports, even with different batch keys/actors.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bulk-import:${tenantId}`},0))::text`;
      const replay = await tx.bulkHandover.findFirst({ where: { id: key, tenantId, actorId: p.userId } });
      if (replay) return this.replay(replay, hash);
      const catalog = await planWorkbookCatalog(tx, tenantId, rows.map((row, index) => check.rows[index].valid ? row : {}));
      const resolvedModels = new Map<string, string>();
      const registrations = [], outcomes = [];
      for (const [index, row] of rows.entries()) {
        const validation = check.rows[index];
        if (!validation.valid) { outcomes.push(validation); continue; }
        await tx.$executeRawUnsafe('SAVEPOINT import_row');
        try {
          const decision = catalog[index];
          if (decision && 'error' in decision) {
            if (!input.allowPartial) throw new Error(decision.error.message);
            const { column, message, classification } = decision.error;
            outcomes.push(this.issue(row, index, column, message, classification));
            await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_row');
            continue;
          }
          const plan = decision?.plan;
          const modelKey = plan ? workbookModelKey(plan.input) : '';
          const modelId = row.modelId ?? (plan && (resolvedModels.get(modelKey) ??
            await saveWorkbookModel(tx, this.modelRepository, p, tenantId, plan)));
          if (!modelId) throw new Error('Thiếu model đã đối chiếu.');
          const match = await this.existing(p, input, { ...row, modelId }, tx);
          if (match && !match.same) throw new Error('Mã tài sản hoặc model + serial đã thuộc hồ sơ khác.');
          const registration = match?.eq.registration
            ? this.registrations.view(match.eq.registration, p)
            : await this.registrations.create(p, {
              deliveryMethod: row.deliveryMethod ?? input.deliveryMethod,
              ...(row.handoverDetails ? { handoverDetails: row.handoverDetails } : {}),
              ...(row.warranty ? { warranty: row.warranty } : {}),
              ...(row.maintenance ? { maintenance: row.maintenance } : {}),
              ...(row.serviceCommitment ? { serviceCommitment: row.serviceCommitment } : {}),
              equipment: match ? { mode: 'EXISTING', id: match.eq.id } : { mode: 'NEW', data: { ...this.equipmentDetails(input, row), modelId } },
            }, randomUUID(), tx);
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_row');
          registrations.push({ ...registration, equipmentSummary: { assetCode: row.assetCode.trim(), serialNumber: row.serialNumber.trim(), displayName: row.displayName?.trim() ?? null } });
          outcomes.push({ ...validation, classification: match ? 'EXISTING' : 'NEW', registrationId: registration.id });
          if (modelKey) resolvedModels.set(modelKey, modelId);
        } catch (error) {
          await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT import_row');
          if (!input.allowPartial) throw error;
          await tx.$executeRawUnsafe('RELEASE SAVEPOINT import_row');
          outcomes.push(this.issue(row, index, 'assetCode,modelId,serialNumber,serviceCommitment', error instanceof Error ? error.message : 'Import failed', 'CONFLICT'));
        }
      }
      const result = JSON.parse(JSON.stringify({ id: key, status: outcomes.every(row => row.valid) ? 'DRAFTS_CREATED' : 'PARTIAL',
        registrations, rows: outcomes, nextStep: check.nextStep }));
      await tx.bulkHandover.create({ data: { id: key, tenantId, actorId: p.userId, requestHash: hash, result } });
      return result;
    // Bounded 2,000-row transaction includes row savepoints, audit and immutable replay result.
    }, { timeout: 180000 });
  }
  private replay(row: { requestHash: string; result: unknown }, hash: string) {
    if (row.requestHash !== hash)
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'Key belongs to another batch',
      });
    return row.result;
  }
  async result(p: Principal, id: string) {
    const row = await this.db.bulkHandover.findFirst({
      where: { id, tenantId: dataScope(p).tenantId, actorId: p.userId },
    });
    if (!row) throw new NotFoundException();
    return row.result;
  }

  async previewUpdate(p: Principal, input: BulkEquipmentUpdateInput) {
    const ids = input.rows.map(row => row.equipmentId.toLowerCase());
    if (new Set(ids).size !== ids.length) invalidInput('Duplicate equipmentId in update file');
    const results = [];
    for (const [index, row] of input.rows.entries()) {
      try {
        if (![row.purchaseDate, row.handoverDate, row.installationDate, row.customerSiteId, row.locationId].some(value => value !== undefined))
          throw new Error('Dòng không có trường cần cập nhật.');
        const { equipmentId, updatedAt, ...patch } = row;
        const current = await this.equipment.validateBulkPatch(p, equipmentId, patch, updatedAt);
        results.push({ row: index + 1, equipmentId: row.equipmentId, valid: true, assetCode: current.assetCode });
      } catch (error) {
        results.push({ row: index + 1, equipmentId: row.equipmentId, valid: false, message: error instanceof Error ? error.message : 'Không thể đọc thiết bị trong phạm vi hiện tại' });
      }
    }
    return { valid: results.every(row => row.valid), count: results.length, rows: results };
  }

  async update(p: Principal, input: BulkEquipmentUpdateInput, key: string) {
    if (!isUUID(key)) invalidInput('Idempotency-Key must be a UUID');
    const tenantId = dataScope(p).tenantId;
    const hash = inputHash({ kind: 'EQUIPMENT_UPDATE', rows: input.rows });
    const prior = await this.db.bulkHandover.findFirst({ where: { id: key, tenantId, actorId: p.userId } });
    if (prior) return this.replay(prior, hash);
    const check = await this.previewUpdate(p, input);
    const results = [];
    for (const [index, row] of input.rows.entries()) {
      const validation = check.rows[index];
      if (!validation.valid) { results.push(validation); continue; }
      try {
        const { equipmentId, updatedAt, ...patch } = row;
        results.push({ row: index + 1, equipmentId, valid: true, result: await this.equipment.patch(p, equipmentId, patch, updatedAt, key) });
      } catch (error) {
        results.push({ row: index + 1, equipmentId: row.equipmentId, valid: false, message: error instanceof Error ? error.message : 'Update failed' });
      }
    }
    const result = { id: key, status: results.every(row => row.valid) ? 'COMPLETED' : 'PARTIAL', count: results.length, rows: results };
    await this.db.bulkHandover.create({ data: { id: key, tenantId, actorId: p.userId, requestHash: hash, result: JSON.parse(JSON.stringify(result)) } });
    return result;
  }
}
