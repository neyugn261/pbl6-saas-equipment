import { randomUUID } from 'node:crypto';
import type { Principal } from '@pbl6/auth';
import { BulkHandoverService } from './bulk.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { EquipmentService } from '../equipment/equipment.service';
import type { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import type { RegistrationService } from './registration.service';

function setup() {
  const p = { tenantId: randomUUID(), userType: 'TENANT_STAFF', customerId: null, permissions: new Set(['equipment:manage', 'warranty:manage']) } as unknown as Principal;
  const db = { equipment: { findMany: jest.fn().mockResolvedValue([]) }, modelWarrantyRevision: { findMany: jest.fn().mockResolvedValue([]) } };
  const equipment = { validateCreate: jest.fn().mockResolvedValue(undefined), validateBulkPatch: jest.fn().mockResolvedValue(undefined) };
  const service = new BulkHandoverService(db as unknown as PrismaService, {} as RegistrationService, equipment as unknown as EquipmentService, {} as EquipmentModelRepository);
  const row = { modelId: randomUUID(), assetCode: 'A', serialNumber: '001' };
  const input = { customerId: randomUUID(), customerSiteId: randomUUID(), deliveryMethod: 'CUSTOMER_SITE' as const, rows: [row] };
  return { p, db, equipment, service, row, input };
}
describe('H3 row reconciliation', () => {
  it('previews relocation only for the same identity, owner and frozen receipt, and validates source scope', async () => {
    const { p, input, row, service, db, equipment } = setup();
    const terms = { source: 'SELLER_WORKBOOK', batchCode: 'MOVE', warranty: { status: 'NO' }, maintenance: { status: 'NO' } };
    const existing = { ...row, id: randomUUID(), updatedAt: new Date(), status: 'ACTIVE',
      customerId: input.customerId, customerSiteId: input.customerSiteId, locationId: randomUUID(),
      registration: { status: 'COMPLETED', importedCommitment: terms } };
    db.equipment.findMany.mockResolvedValue([existing]);
    const moved = { ...input, rows: [{ ...row, locationId: randomUUID(), serviceCommitment: terms }] };
    expect((await service.preview(p, moved)).rows[0]).toMatchObject({ valid: true, classification: 'UPDATED' });
    expect(equipment.validateBulkPatch).toHaveBeenCalledWith(p, existing.id, {
      customerSiteId: input.customerSiteId, locationId: moved.rows[0].locationId,
    }, existing.updatedAt.toISOString());
    equipment.validateBulkPatch.mockRejectedValue(new Error('Equipment outside scope'));
    expect((await service.preview(p, moved)).rows[0]).toMatchObject({ valid: false, column: 'customerSiteId,locationId' });
    equipment.validateBulkPatch.mockClear();
    db.equipment.findMany.mockResolvedValue([{ ...existing, customerId: randomUUID() }]);
    expect((await service.preview(p, moved)).rows[0]).toMatchObject({ valid: false, classification: 'CONFLICT' });
    expect(equipment.validateBulkPatch).not.toHaveBeenCalled();
    db.equipment.findMany.mockResolvedValue([{ ...existing, registration: { ...existing.registration, status: 'PENDING_CUSTOMER_CONFIRMATION' } }]);
    expect((await service.preview(p, moved)).rows[0]).toMatchObject({ valid: false, column: 'customerSiteId,locationId' });
    db.equipment.findMany.mockResolvedValue([{ ...existing, registration: null }]);
    expect((await service.preview(p, moved)).rows[0]).toMatchObject({ valid: false, classification: 'CONFLICT' });
  });

  it('rejects all rows sharing contradictory dates for one lot document, without blocking another lot', async () => {
    const { service, p, input, row, equipment } = setup();
    const terms = { source: 'SELLER_WORKBOOK', batchCode: 'LO-01', documentNo: 'BB-01', warranty: { status: 'NO' }, maintenance: { status: 'NO' } };
    const preview = await service.preview(p, { ...input, rows: [
      { ...row, assetCode: 'A1', serialNumber: '001', serviceCommitment: { ...terms, documentDate: '2026-01-01' } },
      { ...row, assetCode: 'A2', serialNumber: '002', serviceCommitment: { ...terms, documentDate: '2026-01-02' } },
      { ...row, assetCode: 'A3', serialNumber: '003', serviceCommitment: { ...terms, batchCode: 'LO-02', documentDate: '2026-01-03' } },
    ] });
    expect(preview.rows).toMatchObject([
      { valid: false, column: 'batchCode,documentNo,documentDate', classification: 'CONFLICT' },
      { valid: false, column: 'batchCode,documentNo,documentDate', classification: 'CONFLICT' },
      { valid: true },
    ]);
    expect(equipment.validateCreate).toHaveBeenCalledTimes(1);
  });
  it('projects imported terms by business lot and customer without merging identical model policies', async () => {
    const { p, input, row } = setup();
    const terms = { source: 'SELLER_WORKBOOK', warranty: { status: 'YES', snapshot: { durationMonths: '12' } }, maintenance: { status: 'NO' } };
    const db = { equipmentRegistration: { findMany: jest.fn().mockResolvedValue([
      { id: 'reg-1', importedCommitment: { ...terms, batchCode: 'LO-01' }, equipment: { id: 'eq-1', customerId: input.customerId, assetCode: 'A1', serialNumber: 'S1' } },
      { id: 'reg-2', importedCommitment: { ...terms, batchCode: 'LO-01' }, equipment: { id: 'eq-2', customerId: input.customerId, assetCode: 'A2', serialNumber: 'S2' } },
      { id: 'reg-3', importedCommitment: { ...terms, batchCode: 'LO-02' }, equipment: { id: 'eq-3', customerId: input.customerId, assetCode: 'A3', serialNumber: 'S3' } },
    ]) } };
    const service = new BulkHandoverService(db as unknown as PrismaService, {} as RegistrationService, {} as EquipmentService, {} as EquipmentModelRepository);
    const result = await service.batchPolicies(p, row.modelId);
    expect(result.items.map(group => [group.batchCode, group.equipment.length])).toEqual([['LO-01', 2], ['LO-02', 1]]);
    expect(db.equipmentRegistration.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: p.tenantId, equipment: { modelId: row.modelId } }) }));
  });
  it('requires batch evidence, derives rights without a manually created model policy and isolates reimports by lot', async () => {
    const { p, input, row, service, db } = setup();
    const serviceCommitment = { source: 'SELLER_WORKBOOK', batchCode: 'LO-01',
      warranty: { status: 'YES', snapshot: { durationMonths: '12' } }, maintenance: { status: 'NO' } };
    const rows = [{ ...row, serviceCommitment, handoverDate: '2026-01-01' }];
    expect((await service.preview(p, { ...input, rows })).rows[0]).toMatchObject({ valid: true });
    db.equipment.findMany.mockResolvedValue([{ ...row, customerId: input.customerId, customerSiteId: input.customerSiteId,
      locationId: null, handoverDate: new Date('2026-01-01'), registration: { importedCommitment: { ...serviceCommitment, batchCode: 'LO-02' } } }]);
    expect((await service.preview(p, { ...input, rows })).rows[0]).toMatchObject({ valid: false, classification: 'CONFLICT' });
    expect((await service.preview(p, { ...input, rows: [{ ...rows[0], serviceCommitment: { ...serviceCommitment, batchCode: undefined } }] })).valid).toBe(false);
    expect((await service.preview(p, { ...input, rows: [{ ...rows[0], modelWarrantyRevisionId: randomUUID() }] })).valid).toBe(false);
  });
  it('reports new catalog entries and data conflicts by source line without writes', async () => {
    const { p } = setup();
    const db = {
      equipmentManufacturer: { findMany: jest.fn().mockResolvedValue([]) },
      equipmentCategory: { findMany: jest.fn().mockResolvedValue([]) },
      equipmentModel: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new BulkHandoverService(db as unknown as PrismaService, {} as RegistrationService, {} as EquipmentService, {} as EquipmentModelRepository);
    const modelCatalog = { manufacturerCode: 'BRAND-A', manufacturerName: 'Hãng A', categoryCode: 'TYPE-A',
      categoryName: 'Loại A', modelCode: 'MODEL-A', modelName: 'Model A' };
    const preview = await service.previewCatalog(p, [
      { sourceRow: 2, modelCatalog },
      { sourceRow: 3, modelCatalog: { ...modelCatalog, modelCode: 'MODEL-B', modelName: undefined } },
    ]);
    expect(preview.rows).toMatchObject([
      { row: 2, valid: true, createManufacturer: true, createCategory: true, createModel: true },
      { row: 3, valid: false, column: 'modelName', classification: 'MISSING_INFORMATION' },
    ]);
    const conflict = await service.previewCatalog(p, [
      { sourceRow: 2, modelCatalog },
      { sourceRow: 4, modelCatalog: { ...modelCatalog, manufacturerName: 'Hãng khác' } },
    ]);
    expect(conflict.rows).toMatchObject([2, 4].map(row => ({
      row, valid: false, column: 'manufacturerCode,manufacturerName', classification: 'CONFLICT',
    })));
    expect(db.equipmentModel.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: p.tenantId }) }));
  });

  it('plans to link an unambiguous legacy model and rejects a different category on a configured model', async () => {
    const { p } = setup();
    const modelId = randomUUID();
    const brand = { id: randomUUID(), code: 'LEGACY-123', name: 'Hãng A', legacyName: 'Hãng A', status: 'ACTIVE', reviewRequired: false };
    const category = { id: randomUUID(), code: 'LEGACY-UNCLASSIFIED', name: 'Chưa phân loại', legacyName: null, status: 'ACTIVE', reviewRequired: true };
    const model = { id: modelId, status: 'ACTIVE', manufacturer: 'Hãng A', name: 'Model A', modelCode: 'MODEL-A', category: null,
      manufacturerRef: brand, categoryRef: category };
    const db = {
      equipmentManufacturer: { findMany: jest.fn().mockResolvedValue([]) },
      equipmentCategory: { findMany: jest.fn().mockResolvedValue([]) },
      equipmentModel: { findMany: jest.fn().mockResolvedValue([model]) },
    };
    const service = new BulkHandoverService(db as unknown as PrismaService, {} as RegistrationService, {} as EquipmentService, {} as EquipmentModelRepository);
    const rows = [{ sourceRow: 2, modelCatalog: { manufacturerCode: 'BRAND-A', manufacturerName: 'Hãng A', categoryCode: 'TYPE-A',
      categoryName: 'Loại A', modelCode: 'MODEL-A', modelName: 'Model A' } }];
    expect((await service.previewCatalog(p, rows)).rows[0]).toMatchObject({ modelId, linkModel: true, createModel: false });
    db.equipmentModel.findMany.mockResolvedValue([{ ...model, categoryRef: { ...category, code: 'EXISTING-TYPE', reviewRequired: false } }]);
    expect((await service.previewCatalog(p, rows)).rows[0]).toMatchObject({ valid: false, classification: 'CONFLICT' });

    const configuredType = { ...category, code: 'TYPE-A', name: 'Loại A', reviewRequired: false };
    db.equipmentManufacturer.findMany.mockResolvedValue([brand]);
    db.equipmentCategory.findMany.mockResolvedValue([configuredType]);
    db.equipmentModel.findMany.mockResolvedValue([{ ...model, categoryRef: configuredType }]);
    const conflictingLinks = await service.previewCatalog(p, [...rows, {
      sourceRow: 3, modelCatalog: { manufacturerCode: brand.code, categoryCode: configuredType.code, modelCode: 'MODEL-A' },
    }]);
    expect(conflictingLinks.rows).toMatchObject([2, 3].map(row => ({ row, valid: false, classification: 'CONFLICT' })));
  });

  it('reports malformed rows locally and still validates subsequent rows', async () => {
    const { p, input, row, service, equipment } = setup();
    const result = await service.preview(p, { ...input, rows: [{ ...row, modelId: '', sourceRow: 11 }, { ...row, assetCode: 'B' }] });
    expect(result.rows[0]).toMatchObject({ classification: 'MISSING_INFORMATION', row: 11, column: 'modelId', suggestion: expect.any(String) });
    expect(result.rows[1]).toMatchObject({ classification: 'NEW', valid: true });
    expect(equipment.validateCreate).toHaveBeenCalledTimes(1);
  });
  it('distinguishes NEW, EXISTING, DUPLICATE and CONFLICT with tenant-scoped reads', async () => {
    const { p, input, row, service, db } = setup();
    db.equipment.findMany.mockResolvedValueOnce([{ ...row, id: randomUUID(), customerId: input.customerId, customerSiteId: input.customerSiteId, locationId: null, registration: null }])
      .mockResolvedValueOnce([{ ...row, id: randomUUID(), assetCode: 'C', customerId: randomUUID(), customerSiteId: input.customerSiteId }]);
    const result = await service.preview(p, { ...input, rows: [row, row, { ...row, assetCode: 'C', serialNumber: '002' }, { ...row, assetCode: 'D', serialNumber: '003' }] });
    expect(result.rows.map(r => r.classification)).toEqual(['EXISTING', 'DUPLICATE', 'CONFLICT', 'NEW']);
    expect(db.equipment.findMany.mock.calls[0][0].where.tenantId).toBe(p.tenantId);
  });
  it('caches only identical validated inputs within one request; customer scope and row-local fields remain distinct', async () => {
    const { p, input, row, service, equipment } = setup();
    await service.preview(p, {...input,rows:[row,{...row,assetCode:'B',serialNumber:'002'},{...row,assetCode:'C',serialNumber:'003',customerId:randomUUID()},{...row,assetCode:'D',serialNumber:'004',purchaseDate:'2026-01-01'}]});
    expect(equipment.validateCreate).toHaveBeenCalledTimes(3);
    await service.preview(p,input);
    expect(equipment.validateCreate).toHaveBeenCalledTimes(4);
  });
  it('does not treat a shared code and a serial on another machine as a safe replay', async () => {
    const { p, input, row, service, db } = setup();
    db.equipment.findMany.mockResolvedValue([{ ...row, customerId: input.customerId, customerSiteId: input.customerSiteId }, { ...row, assetCode: 'other' }]);
    expect((await service.preview(p, input)).rows[0].classification).toBe('CONFLICT');
  });
  it('reports changed purchase or handover dates on reimport without overwriting the stored equipment', async () => {
    const { p, input, row, service, db } = setup();
    db.equipment.findMany.mockResolvedValue([{ ...row, customerId: input.customerId, customerSiteId: input.customerSiteId,
      purchaseDate: new Date('2026-01-01'), handoverDate: new Date('2026-01-03'), registration: null }]);
    const same = await service.preview(p, { ...input, rows: [{ ...row, purchaseDate: '2026-01-01', handoverDate: '2026-01-03' }] });
    expect(same.rows[0].classification).toBe('EXISTING');
    const changed = await service.preview(p, { ...input, rows: [{ ...row, purchaseDate: '2026-01-02', handoverDate: '2026-01-04' }] });
    expect(changed.rows[0]).toMatchObject({ column: 'purchaseDate,handoverDate', valid: false, classification: 'CONFLICT' });
  });
  it('passes site installation and commissioning dates to equipment validation and rejects them for store handovers', async () => {
    const { p, input, row, service, equipment } = setup();
    const dates = { installationDate: '2026-01-02', commissionedDate: '2026-01-03' };
    const preview = await service.preview(p, { ...input, rows: [
      { ...row, ...dates },
      { ...row, ...dates, assetCode: 'STORE', serialNumber: '002', deliveryMethod: 'STORE' },
    ] });
    expect(preview.rows[0]).toMatchObject({ valid: true });
    expect(preview.rows[1]).toMatchObject({ valid: false, column: 'installationDate' });
    expect(equipment.validateCreate).toHaveBeenCalledWith(p, expect.objectContaining(dates));
  });
  it('matches old XLSX snapshots with optional blank cells against the equivalent CSV terms', async () => {
    const { p, input, row, service, db } = setup();
    const serviceCommitment = {
      source: 'SELLER_WORKBOOK', batchCode: 'LO-01', warranty: { status: 'UNKNOWN' },
      maintenance: { status: 'YES', snapshot: { maintenanceCount: '2' } },
    };
    db.equipment.findMany.mockResolvedValueOnce([{ ...row, customerId: input.customerId,
      customerSiteId: input.customerSiteId, locationId: null, registration: { importedCommitment: {
        ...serviceCommitment, maintenance: { status: 'YES', snapshot: { maintenanceCount: '2', appendix: '' } },
      } } }]);
    const preview = await service.preview(p, { ...input, rows: [{ ...row, serviceCommitment }] });
    expect(preview.rows[0]).toMatchObject({ classification: 'EXISTING', valid: true });
  });
});
