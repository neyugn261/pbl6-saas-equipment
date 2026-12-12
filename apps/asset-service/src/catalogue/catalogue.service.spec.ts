import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ServiceHttpClient, UpstreamError, UpstreamUnavailableError } from '@pbl6/service-kit';
import { RegistrationService } from '../registrations/registration.service';
import type { Principal } from '@pbl6/auth';
import {
  CatalogueService,
  checkedCatalogueWarranty,
} from './catalogue.service';
import type { EquipmentModelRepository } from '../equipment-models/equipment-model.repository';
import type { PrismaService } from '../prisma/prisma.service';
import type { Prisma } from '../generated/prisma/client.js';
const tenantId = randomUUID(),
  modelId = randomUUID();
const p = {
  tenantId,
  userId: randomUUID(),
  accessToken: 'test-only',
  userType: 'TENANT_STAFF',
  permissions: new Set([
    'equipment:manage',
    'maintenance:manage',
    'warranty:manage',
  ]),
} as unknown as Principal;
function setup() {
  const warranty = {
    id: randomUUID(),
    code: 'BH-01',
    revision: '1',
    body: {
      status: 'YES',
      startBasis: 'HANDOVER',
      durationMonths: '24',
      scope: 'Lỗi sản xuất',
    },
  };
  const device = {
    id: randomUUID(),
    modelId,
    equipmentId: null as string | null,
    warranty,
  };
  const db = {
    catalogueWarranty: { findFirst: jest.fn().mockResolvedValue(warranty) },
    catalogueDevice: {
      findFirst: jest.fn().mockResolvedValue(device),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    equipmentRegistration: { findFirst: jest.fn() },
  };
  const service = new CatalogueService(
    db as unknown as PrismaService,
    {} as EquipmentModelRepository,
    new ConfigService({ MAINTENANCE_SERVICE_URL: 'http://maintenance.test' }),
  );
  const row = {
    modelId,
    assetCode: 'A-001',
    serialNumber: '000001',
    handoverDate: '2026-12-10',
    serviceCommitment: {
      source: 'SELLER_WORKBOOK',
      batchCode: 'L01',
      warranty: { status: 'YES', snapshot: { durationMonths: '1' } },
      maintenance: { status: 'NO' },
    },
  };
  return { db, service, row, device };
}
describe('Catalogue admission and source snapshots', () => {
  afterEach(() => jest.restoreAllMocks());
  it('reads package coverage from Maintenance and scopes the pending models/counts to the current tenant', async () => {
    const { service, db } = setup();
    const lookup = jest
      .spyOn(ServiceHttpClient.prototype, 'get')
      .mockResolvedValue({ modelIds: ['configured'] });
    const equipmentModel = {
      findMany: jest
        .fn()
        .mockResolvedValue([
          {
            id: modelId,
            name: 'Model mới',
            modelCode: 'NEW-01',
            manufacturer: 'Hãng',
            category: 'Tivi',
            createdAt: new Date(),
            _count: { equipments: 0 },
          },
        ]),
      count: jest.fn().mockResolvedValue(1),
    };
    Object.assign(db, { equipmentModel });
    const result = await service.setupQueue(p, {
      q: 'NEW',
      page: 1,
      pageSize: 20,
    });
    expect(lookup).toHaveBeenCalledWith('/maintenance-packages/coverage', {
      accessToken: p.accessToken,
    });
    expect(equipmentModel.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId,
          status: 'ACTIVE',
          id: { notIn: ['configured'] },
          catalogueWarranties: { some: { tenantId, isCurrent: true } },
        }),
      }),
    );
    expect(result.items[0].equipmentCount).toBe(0);
    expect(result.total).toBe(1);
    lookup.mockRejectedValueOnce(new Error('Maintenance unavailable'));
    await expect(
      service.setupQueue(p, { page: 1, pageSize: 20 }),
    ).rejects.toThrow('Maintenance unavailable');
    expect(equipmentModel.findMany).toHaveBeenCalledTimes(1);
  });
  it('checks tenant + model + serial and overrides an untrusted warranty payload with imported model terms', async () => {
    const { service, db, row, device } = setup();
    const mapped = await service.resolveRow(p, row);
    expect(db.catalogueDevice.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          tenantId,
          modelId,
          serialNumber: { equals: '000001', mode: 'insensitive' },
        }),
      }),
    );
    expect(mapped.serviceCommitment?.catalogueWarrantyId).toBe(
      device.warranty.id,
    );
    expect(mapped.warranty).toMatchObject({
      startDate: '2026-12-10',
      endDate: '2028-12-09',
    });
  });
  it('accepts a new serial without preloading a serial pool', async () => {
    const { service, db, row } = setup();
    db.catalogueDevice.findFirst.mockResolvedValue(null);
    const mapped = await service.resolveRow(p, row);
    expect(mapped.warranty?.endDate).toBe('2028-12-09');
  });
  it('rejects a model without an imported policy', async () => {
    const { service, db, row } = setup();
    db.catalogueWarranty.findFirst.mockResolvedValue(null);
    await expect(service.resolveRow(p, row)).rejects.toThrow(
      'Model chưa có chính sách',
    );
  });
  it('snapshots selected package price and work plans from Maintenance, ignoring client-supplied terms', async () => {
    const { service, row } = setup();
    const body = {
      name: 'Gói chuẩn',
      durationMonths: 12,
      frequencyUnit: 'MONTH',
      frequencyValue: 3,
      occurrenceCount: 4,
      price: '1200000',
      currency: 'VND',
      plans: [
        {
          id: randomUUID(),
          name: 'Kiểm tra',
          occurrences: [1, 2, 3, 4],
          checklist: [
            {
              id: randomUUID(),
              title: 'Kiểm tra an toàn',
              action: 'INSPECT',
              instructions: '',
              required: true,
              allowNotApplicable: false,
            },
          ],
        },
      ],
    };
    const request = jest
      .spyOn(ServiceHttpClient.prototype, 'request')
      .mockResolvedValue({
        id: randomUUID(),
        code: 'BT-01',
        revision: 2,
        body,
      });
    row.serviceCommitment.maintenance = {
      status: 'YES',
      snapshot: { packageCode: 'BT-01', packageRevision: '2', price: '0' },
    } as typeof row.serviceCommitment.maintenance;
    const result = await service.resolveRow(p, row);
    const selected = result.serviceCommitment!.maintenance as {
      snapshot: Record<string, string>;
    };
    expect(selected.snapshot.price).toBe('1200000');
    expect(JSON.parse(selected.snapshot.packageBody)).toEqual(body);
    const options = request.mock.calls[0][2]!;
    expect(options.body).toEqual({ modelId, code: 'BT-01', revision: 2 });
    expect(options.accessToken).toBe('test-only');
  });
  it('re-imports a previously frozen package without fetching a new active version', async () => {
    const { service, db, device, row } = setup();
    device.equipmentId = randomUUID();
    const frozen = {
      ...row.serviceCommitment,
      maintenance: {
        status: 'YES',
        snapshot: {
          packageCode: 'BT-01',
          packageRevision: '1',
          price: '500000',
          durationMonths: '12',
          frequencyUnit: 'MONTH',
          frequencyValue: '6',
          maintenanceCount: '2',
        },
      },
    };
    db.equipmentRegistration.findFirst.mockResolvedValue({
      importedCommitment: frozen,
    });
    row.serviceCommitment.maintenance = {
      status: 'YES',
      snapshot: { packageCode: 'BT-01', packageRevision: '1' },
    } as typeof row.serviceCommitment.maintenance;
    const request = jest.spyOn(globalThis, 'fetch');
    const result = await service.resolveRow(p, row);
    expect(
      (result.serviceCommitment!.maintenance as { snapshot: { price: string } })
        .snapshot.price,
    ).toBe('500000');
    expect(request).not.toHaveBeenCalled();
  });
  it('claims a registry serial once, within the same Asset transaction', async () => {
    const { service, db, device } = setup();
    await service.claim(
      db as unknown as Prisma.TransactionClient,
      tenantId,
      device.id,
      'equipment',
    );
    expect(db.catalogueDevice.updateMany).toHaveBeenCalledWith({
      where: {
        tenantId,
        id: device.id,
        OR: [{ equipmentId: null }, { equipmentId: 'equipment' }],
      },
      data: { equipmentId: 'equipment' },
    });
    db.catalogueDevice.updateMany.mockResolvedValue({ count: 0 });
    await expect(
      service.claim(
        db as unknown as Prisma.TransactionClient,
        tenantId,
        device.id,
        'other',
      ),
    ).rejects.toThrow('đã được tiếp nhận');
  });
  it('does not accept unknown warranty terms or start warranty while importing the catalogue', () => {
    expect(() =>
      checkedCatalogueWarranty({
        status: 'YES',
        durationMonths: '12',
        startBasis: 'FIXED',
      }),
    ).toThrow();
    expect(() =>
      checkedCatalogueWarranty({
        status: 'YES',
        durationMonths: '12',
        startBasis: 'HANDOVER',
        price: '1',
      }),
    ).toThrow();
    expect(checkedCatalogueWarranty({ status: 'NO' })).toEqual({
      status: 'NO',
    });
  });
});

describe('Workbook row diagnostics', () => {
  afterEach(() => jest.restoreAllMocks());
  function workbook() {
    const { db: base } = setup();
    const brand = { id: randomUUID(), code: 'BRAND', name: 'Hãng đúng', status: 'ACTIVE', reviewRequired: false, legacyName: null };
    const type = { ...brand, id: randomUUID(), code: 'TYPE', name: 'Tivi' };
    const model = { id: modelId, modelCode: 'MODEL', name: 'Tivi demo', status: 'ACTIVE', manufacturerRef: brand, categoryRef: type };
    const db = { ...base, equipmentManufacturer: { findMany: jest.fn().mockResolvedValue([brand]) }, equipmentCategory: { findMany: jest.fn().mockResolvedValue([type]) }, equipmentModel: { findMany: jest.fn().mockResolvedValue([model]) } };
    const service = new CatalogueService(db as unknown as PrismaService, {} as EquipmentModelRepository, new ConfigService({ MAINTENANCE_SERVICE_URL: 'http://maintenance.test' }));
    const row = { manufacturerCode: 'BRAND', categoryCode: 'TYPE', modelCode: 'MODEL', sourceRow: 2, serialNumber: '00001', handoverDate: '2026-12-10', maintenancePackageCode: 'WRONG' };
    return { service, db, row };
  }
  it('collects a wrong manufacturer name and wrong package on one device, without accepting its model', async () => {
    const { service, row, db } = workbook();
    jest.spyOn(ServiceHttpClient.prototype, 'request').mockRejectedValue(new UpstreamError('maintenance-service', 404, 'PACKAGE_NOT_AVAILABLE', {}));
    const result = await service.resolveWorkbook(p, [{ ...row, manufacturerName: 'Hãng sai' }]);
    expect(result.rows[0]).toMatchObject({ row: 2, valid: false, issues: [
      { column: 'manufacturerName' }, { column: 'maintenancePackageCode,maintenancePackageRevision' },
    ] });
    expect(result.rows[0]).not.toHaveProperty('serviceCommitment');
    expect(db.equipmentModel.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId }) }));
  });
  it('returns all malformed fields on a row while still checking other rows', async () => {
    const { service, row } = workbook();
    jest.spyOn(ServiceHttpClient.prototype, 'request').mockRejectedValue(new UpstreamError('maintenance-service', 404, 'PACKAGE_NOT_AVAILABLE', {}));
    const result = await service.resolveWorkbook(p, [{ ...row, serialNumber: '', handoverDate: '2026-02-31' }, { ...row, sourceRow: 3 }]);
    expect(result.rows[0].issues).toEqual(expect.arrayContaining([expect.objectContaining({ column: 'serialNumber' }), expect.objectContaining({ column: 'handoverDate' })]));
    expect(result.rows[1]).toMatchObject({ row: 3, valid: false, issues: [{ column: 'maintenancePackageCode,maintenancePackageRevision' }] });
  });
  it('does not label a disconnected maintenance service as invalid device data', async () => {
    const { service, row } = workbook();
    jest.spyOn(ServiceHttpClient.prototype, 'request').mockRejectedValue(new UpstreamUnavailableError('maintenance-service', Error('offline')));
    await expect(service.resolveWorkbook(p, [row])).rejects.toThrow('unavailable');
  });
  it('propagates a database failure instead of returning a warranty error for the device', async () => {
    const { service, row, db } = workbook();
    db.catalogueDevice.findFirst.mockRejectedValue(Error('database unavailable'));
    await expect(service.resolveWorkbook(p, [row])).rejects.toThrow('database unavailable');
  });
});

describe('Catalogue guard on registration entry points', () => {
  const registration = (db: unknown, catalogue: CatalogueService) =>
    new RegistrationService(
      ...([
        db,
        {},
        {},
        {},
        {},
        new ConfigService({}),
        {},
        catalogue,
      ] as unknown as ConstructorParameters<typeof RegistrationService>),
    );
  it('rejects a manual NEW registration without imported source terms', async () => {
    const { db, service } = setup();
    await expect(
      registration(db, service).create(
        p,
        {
          equipment: {
            mode: 'NEW',
            data: {
              modelId,
              assetCode: 'NEW',
              serialNumber: '000001',
              customerId: randomUUID(),
              customerSiteId: randomUUID(),
            },
          },
        },
        randomUUID(),
      ),
    ).rejects.toThrow('Excel');
  });
  it('does not bypass catalogue terms by registering an EXISTING equipment record', async () => {
    const { db, service } = setup();
    await expect(
      registration(db, service).create(
        p,
        { equipment: { mode: 'EXISTING', id: randomUUID() } },
        randomUUID(),
      ),
    ).rejects.toThrow('Excel');
  });
  it('requires a batch for catalogue reception before recording rights', async () => {
    const { service, row } = setup();
    row.serviceCommitment.batchCode = '';
    await expect(service.resolveRow(p, row)).rejects.toThrow('batchCode');
    const withoutBatch: Record<string, unknown> = { ...row.serviceCommitment };
    delete withoutBatch.batchCode;
    await expect(
      service.resolveRow(p, { ...row, serviceCommitment: withoutBatch }),
    ).rejects.toThrow('mã lô');
  });
});
