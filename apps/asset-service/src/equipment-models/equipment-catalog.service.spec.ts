import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { EquipmentCatalogService } from './equipment-catalog.service';

const principal = { userType: 'TENANT_STAFF', tenantId: 'tenant-a' } as Principal;

describe('EquipmentCatalogService', () => {
  const manufacturerFind = jest.fn();
  const manufacturerCreate = jest.fn();
  const categoryFind = jest.fn();
  const categoryCreate = jest.fn();
  const service = new EquipmentCatalogService({
    equipmentManufacturer: { findFirst: manufacturerFind, findMany: jest.fn(), create: manufacturerCreate },
    equipmentCategory: { findFirst: categoryFind, findMany: jest.fn(), create: categoryCreate },
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    manufacturerFind.mockResolvedValue(null);
    categoryFind.mockResolvedValue(null);
    manufacturerCreate.mockImplementation(async ({ data }) => ({ id: 'mfg-id', ...data }));
    categoryCreate.mockImplementation(async ({ data }) => ({ id: 'cat-id', ...data }));
  });

  it('resolves a tenant-scoped explicit manufacturer code and refuses unknown codes', async () => {
    manufacturerFind.mockResolvedValueOnce({ id: 'mfg-id', tenantId: 'tenant-a', code: 'APPLE', status: 'ACTIVE' });
    await expect(service.resolveManufacturer(principal, { code: 'apple', name: 'Apple' }))
      .resolves.toMatchObject({ id: 'mfg-id' });
    expect(manufacturerFind).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a', code: 'APPLE', status: 'ACTIVE' } });
    await expect(service.resolveManufacturer(principal, { code: 'UNKNOWN', name: 'Other' }))
      .rejects.toMatchObject({ response: { code: 'MANUFACTURER_NOT_FOUND' } });
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('creates a stable tenant catalog reference for legacy text and marks a missing category for review', async () => {
    await expect(service.resolveManufacturer(principal, { name: 'Apple' }))
      .resolves.toMatchObject({ code: 'MFG-APPLE', name: 'Apple' });
    await expect(service.resolveCategory(principal, {}))
      .resolves.toMatchObject({ code: 'UNCLASSIFIED', reviewRequired: true });
    expect(manufacturerCreate).toHaveBeenCalledWith({ data: {
      tenantId: 'tenant-a', code: 'MFG-APPLE', name: 'Apple',
    } });
    expect(categoryCreate).toHaveBeenCalledWith({ data: {
      tenantId: 'tenant-a', code: 'UNCLASSIFIED', name: 'Chưa phân loại', reviewRequired: true,
    } });
  });
});
