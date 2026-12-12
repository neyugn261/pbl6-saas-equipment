import { randomUUID } from 'node:crypto';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ListEquipmentCatalogQueryDto } from './dto/list-equipment-catalog-query.dto';
import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { EquipmentCatalogService } from './equipment-catalog.service';

const principal = {
  userType: 'TENANT_STAFF',
  tenantId: 'tenant-a',
} as Principal;

describe('EquipmentCatalogService', () => {
  it('counts the full tenant catalogue consistently without list limits or serial/warranty duplication', async () => {
    const manufacturers = jest.fn().mockResolvedValue(501), categories = jest.fn().mockResolvedValue(702), models = jest.fn().mockResolvedValue(1300);
    const transaction = jest.fn(async (queries) => Promise.all(queries));
    const catalog = new EquipmentCatalogService({
      equipmentManufacturer: { count: manufacturers }, equipmentCategory: { count: categories },
      equipmentModel: { count: models }, $transaction: transaction,
    } as unknown as PrismaService);
    await expect(catalog.summary(principal)).resolves.toEqual({ manufacturers: 501, categories: 702, models: 1300 });
    for (const count of [manufacturers, categories, models]) expect(count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a' } });
    expect(transaction).toHaveBeenCalledWith(expect.any(Array), { isolationLevel: 'RepeatableRead' });
    manufacturers.mockResolvedValue(0); categories.mockResolvedValue(0); models.mockResolvedValue(0);
    await expect(catalog.summary(principal)).resolves.toEqual({ manufacturers: 0, categories: 0, models: 0 });
  });

  const manufacturerFind = jest.fn();
  const manufacturerCreate = jest.fn();
  const categoryFind = jest.fn();
  const categoryCreate = jest.fn();
  const service = new EquipmentCatalogService({
    equipmentManufacturer: {
      findFirst: manufacturerFind,
      findMany: jest.fn(),
      create: manufacturerCreate,
    },
    equipmentCategory: {
      findFirst: categoryFind,
      findMany: jest.fn(),
      create: categoryCreate,
    },
  } as unknown as PrismaService);

  beforeEach(() => {
    jest.clearAllMocks();
    manufacturerFind.mockResolvedValue(null);
    categoryFind.mockResolvedValue(null);
    manufacturerCreate.mockImplementation(async ({ data }) => ({
      id: 'mfg-id',
      ...data,
    }));
    categoryCreate.mockImplementation(async ({ data }) => ({
      id: 'cat-id',
      ...data,
    }));
  });

  it('resolves a tenant-scoped explicit manufacturer code and refuses unknown codes', async () => {
    manufacturerFind.mockResolvedValueOnce({
      id: 'mfg-id',
      tenantId: 'tenant-a',
      code: 'APPLE',
      status: 'ACTIVE',
    });
    await expect(
      service.resolveManufacturer(principal, { code: 'apple', name: 'Apple' }),
    ).resolves.toMatchObject({ id: 'mfg-id' });
    expect(manufacturerFind).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-a', code: 'APPLE', status: 'ACTIVE' },
    });
    await expect(
      service.resolveManufacturer(principal, {
        code: 'UNKNOWN',
        name: 'Other',
      }),
    ).rejects.toMatchObject({ response: { code: 'MANUFACTURER_NOT_FOUND' } });
    expect(manufacturerCreate).not.toHaveBeenCalled();
  });

  it('creates a stable tenant catalog reference for legacy text and marks a missing category for review', async () => {
    await expect(
      service.resolveManufacturer(principal, { name: 'Apple' }),
    ).resolves.toMatchObject({ code: 'MFG-APPLE', name: 'Apple' });
    await expect(service.resolveCategory(principal, {})).resolves.toMatchObject(
      { code: 'UNCLASSIFIED', reviewRequired: true },
    );
    expect(manufacturerCreate).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-a',
        code: 'MFG-APPLE',
        name: 'Apple',
      },
    });
    expect(categoryCreate).toHaveBeenCalledWith({
      data: {
        tenantId: 'tenant-a',
        code: 'UNCLASSIFIED',
        name: 'Chưa phân loại',
        reviewRequired: true,
      },
    });
  });
});

describe('Category drilldown by manufacturer', () => {
  const tenantId = randomUUID(),
    manufacturerId = randomUUID();
  const p = {
    tenantId,
    userType: 'TENANT_STAFF',
    roles: ['SERVICE_MANAGER'],
  } as unknown as Principal;
  function setup() {
    const findMany = jest.fn().mockResolvedValue([]);
    const db = { equipmentCategory: { findMany } } as unknown as PrismaService;
    return { findMany, service: new EquipmentCatalogService(db) };
  }
  it('limits categories to models of the selected manufacturer inside this tenant', async () => {
    const { service, findMany } = setup();
    await service.categories(p, ' Tivi ', manufacturerId);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          tenantId,
          models: { some: { tenantId, manufacturerId } },
          OR: [
            { code: { contains: 'Tivi', mode: 'insensitive' } },
            { name: { contains: 'Tivi', mode: 'insensitive' } },
          ],
        },
      }),
    );
  });
  it('returns the full tenant category directory when no manufacturer is selected', async () => {
    const { service, findMany } = setup();
    await service.categories(p);
    expect(findMany.mock.calls[0][0].where).toEqual({ tenantId });
  });
  it('validates manufacturer IDs before executing a filtered category lookup', async () => {
    expect(
      await validate(
        plainToInstance(ListEquipmentCatalogQueryDto, { manufacturerId }),
      ),
    ).toHaveLength(0);
    const errors = await validate(
      plainToInstance(ListEquipmentCatalogQueryDto, {
        manufacturerId: 'not-an-id',
      }),
    );
    expect(errors.some((error) => error.property === 'manufacturerId')).toBe(
      true,
    );
  });
});
