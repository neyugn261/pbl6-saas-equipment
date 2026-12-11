import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { ServiceHttpClient } from '@pbl6/service-kit';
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
