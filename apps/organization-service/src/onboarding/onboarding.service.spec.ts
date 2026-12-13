import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { OnboardingService } from './onboarding.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { TenantsRepository } from '../tenants/tenants.repository';
import type { TenantContractsService } from '../tenants/tenant-contracts.service';
const plan = { id: randomUUID(), name: 'Standard', active: true, equipmentLimit: 3000, userLimit: 50, branchLimit: 5 };
const profile = { legalName: 'Demo', taxCode: '1234567890', address: '12 Đường mẫu, Phường Hải Châu, Thành phố Đà Nẵng', contactName: 'Demo contact', email: 'demo@example.invalid', phone: '0901234567', adminName: 'Demo admin', adminEmail: 'demo@example.invalid', consent: true, interestedPlanId: plan.id };
function fixture() {
  const tx = { $executeRaw: jest.fn().mockResolvedValue(1), subscriptionPlan: { findUnique: jest.fn().mockResolvedValue(plan) }, subscriptionRequest: { findUnique: jest.fn().mockResolvedValue(null), create: jest.fn().mockResolvedValue({ reference: 'DK-UNIT' }) } };
  const db = { $transaction: (callback: (value: typeof tx) => unknown) => callback(tx) };
  return { tx, service: new OnboardingService(db as unknown as PrismaService, new ConfigService(), {} as TenantsRepository, {} as TenantContractsService) };
}
describe('Public package selection', () => {
  it('fills missing public estimates from the selected active catalogue and keeps the address', async () => {
    const { service, tx } = fixture();
    await service.submit(profile, randomUUID());
    expect(tx.subscriptionRequest.create).toHaveBeenCalledWith({ data: expect.objectContaining({ original: expect.objectContaining({ address: profile.address, estimatedEquipment: 3000, estimatedUsers: 50, estimatedBranches: 5 }) }) });
  });
  it('rejects edited/stale package limits without creating a request', async () => {
    const { service, tx } = fixture();
    await expect(service.submit({ ...profile, estimatedEquipment: 999 }, randomUUID())).rejects.toMatchObject({ response: expect.objectContaining({ code: 'PLAN_CHANGED' }) });
    expect(tx.subscriptionRequest.create).not.toHaveBeenCalled();
  });
  it('replays an accepted request without re-evaluating a changed catalogue', async () => {
    const { service, tx } = fixture(), key = randomUUID();
    await service.submit(profile, key);
    const data = tx.subscriptionRequest.create.mock.calls[0][0].data;
    tx.subscriptionRequest.findUnique.mockResolvedValue({ ...data, reference: 'DK-UNIT' });
    tx.subscriptionPlan.findUnique.mockResolvedValue({ ...plan, active: false });
    await expect(service.submit(profile, key)).resolves.toEqual({ reference: 'DK-UNIT', accepted: true });
    expect(tx.subscriptionRequest.create).toHaveBeenCalledTimes(1);
  });
  it('retains editable estimates for consultation without a selected plan', async () => {
    const { service, tx } = fixture();
    await service.submit({ ...profile, interestedPlanId: undefined, estimatedEquipment: 80, estimatedUsers: 7 }, randomUUID());
    expect(tx.subscriptionRequest.create.mock.calls[0][0].data.original).toMatchObject({ estimatedEquipment: 80, estimatedUsers: 7 });
  });
});