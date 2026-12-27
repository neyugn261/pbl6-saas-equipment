import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { ServiceQualityService } from './service-quality.service';
import { CostRevisionInput, FeedbackInput } from './service-quality.dto';

const tenantId = '00000000-0000-4000-8000-000000000001',
  customerId = '00000000-0000-4000-8000-000000000101',
  id = '00000000-0000-4000-8000-000000000111';
const owner = {
  tenantId,
  customerId,
  userId: id,
  userType: 'CUSTOMER',
  roles: ['CUSTOMER_ADMIN'],
} as unknown as Principal;
const admin = {
  tenantId,
  customerId: null,
  userId: id,
  userType: 'TENANT_STAFF',
  roles: ['TENANT_ADMIN'],
} as unknown as Principal;
const row = { id, tenantId, customerId, status: 'CLOSED' };
describe('Service feedback and internal costs', () => {
  const create = () => {
    const db = {
      serviceRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      $transaction: jest.fn(),
    };
    return {
      db,
      service: new ServiceQualityService(db as unknown as PrismaService),
    };
  };
  it('keeps customer ownership in every request lookup', async () => {
    const { db, service } = create();
    await service.feedback(owner, id);
    expect(db.serviceRequest.findFirst).toHaveBeenCalledWith({
      where: { tenantId, id, customerId },
    });
  });
  it('returns missing for out-of-scope requests', async () => {
    const { db, service } = create();
    db.serviceRequest.findFirst.mockResolvedValue(null as never);
    await expect(service.feedback(owner, id)).rejects.toThrow();
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
  it('does not let staff submit feedback for a customer', async () => {
    const { db, service } = create();
    await expect(
      service.submitFeedback(admin, id, { rating: 5 }),
    ).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('does not expose internal costs to a customer', async () => {
    const { db, service } = create();
    await expect(service.costs(owner, id)).rejects.toThrow();
    expect(db.serviceRequest.findFirst).not.toHaveBeenCalled();
  });
  it('does not treat a resolved but unconfirmed request as ready for feedback', async () => {
    const { db, service } = create();
    db.serviceRequest.findFirst.mockResolvedValue({
      ...row,
      status: 'RESOLVED',
    });
    expect((await service.feedback(owner, id)).canSubmit).toBe(false);
  });
  it('rejects an outdated cost version before inserting a revision', async () => {
    const { db, service } = create();
    const raw = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ version: 2 }]);
    db.$transaction.mockImplementation(async (run) =>
      run({
        $queryRaw: raw,
        serviceRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      }),
    );
    await expect(
      service.saveCosts(admin, id, {
        version: 1,
        reason: 'Update costs',
        items: [],
      }),
    ).rejects.toThrow();
    expect(raw).toHaveBeenCalledTimes(2);
  });
  it('preserves integer VND multiplication without float rounding', async () => {
    const { db, service } = create();
    const raw = jest
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ version: 1, totalAmount: '999999999990000' }]);
    db.$transaction.mockImplementation(async (run) =>
      run({
        $queryRaw: raw,
        serviceRequest: { findFirst: jest.fn().mockResolvedValue(row) },
      }),
    );
    await expect(
      service.saveCosts(admin, id, {
        version: 0,
        reason: 'Record actual work',
        items: [
          {
            type: 'LABOR',
            description: 'Hour',
            quantity: 10000,
            unitCost: '99999999999',
          },
        ],
      }),
    ).resolves.toMatchObject({ totalAmount: '999999999990000' });
  });
  it.each([0, 6, 1.5])('rejects invalid satisfaction score %s', (rating) => {
    expect(
      validateSync(plainToInstance(FeedbackInput, { rating })).length,
    ).toBeGreaterThan(0);
  });
  it('rejects negative, fractional or unbounded internal cost input', () => {
    for (const unitCost of ['-1', '1.2', '100000000000', '1e3']) {
      const dto = plainToInstance(CostRevisionInput, {
        version: 0,
        reason: 'reason',
        items: [{ type: 'LABOR', description: 'hour', quantity: 1, unitCost }],
      });
      expect(validateSync(dto).length).toBeGreaterThan(0);
    }
  });
});
