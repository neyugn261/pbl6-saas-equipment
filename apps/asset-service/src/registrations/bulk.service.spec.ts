import { randomUUID } from 'node:crypto';
import type { Principal } from '@pbl6/auth';
import { BulkHandoverService } from './bulk.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { EquipmentService } from '../equipment/equipment.service';
import type { RegistrationService } from './registration.service';

function setup() {
  const p = { tenantId: randomUUID(), userType: 'TENANT_STAFF', customerId: null, permissions: new Set(['equipment:manage']) } as unknown as Principal;
  const db = { equipment: { findMany: jest.fn().mockResolvedValue([]) } };
  const equipment = { validateCreate: jest.fn().mockResolvedValue(undefined) };
  const service = new BulkHandoverService(db as unknown as PrismaService, {} as RegistrationService, equipment as unknown as EquipmentService);
  const row = { modelId: randomUUID(), assetCode: 'A', serialNumber: '001' };
  const input = { customerId: randomUUID(), customerSiteId: randomUUID(), deliveryMethod: 'CUSTOMER_SITE' as const, rows: [row] };
  return { p, db, equipment, service, row, input };
}
describe('H3 row reconciliation', () => {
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
});
