import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { ServiceHttpClient } from '@pbl6/service-kit';
import { UsersService } from './users.service';

const admin = {
  tenantId: 'tenant',
  customerId: null,
  userId: 'admin',
  roles: ['TENANT_ADMIN'],
  userType: 'TENANT_STAFF',
} as unknown as Principal;
const repo = {
  createInvitation: jest.fn().mockResolvedValue({ id: 'staff' }),
  findUserById: async () => ({ id: 'staff' }),
  toProfile: () => ({ id: 'staff' }),
  resendStaff: jest.fn(),
};
const service = new UsersService(
  repo as never,
  {} as never,
  {} as never,
  {} as never,
  {
    get: (key: string) =>
      key === 'ORGANIZATION_SERVICE_URL'
        ? 'http://organization.test'
        : key === 'IDENTITY_EXPOSE_ACTIVATION_TOKEN'
          ? true
          : undefined,
  } as never,
);
afterEach(() => {
  jest.restoreAllMocks();
  jest.clearAllMocks();
});
it('withholds the activation link while branch assignment is pending', async () => {
  const result = await service.inviteUser(admin, {
    userType: 'TENANT_STAFF',
    roles: ['TECHNICIAN'],
    email: 'staff@example.test',
    fullName: 'Staff',
    deferActivation: true,
  });
  expect(result).toEqual({ user: { id: 'staff' } });
  expect(repo.createInvitation).toHaveBeenCalledWith(
    expect.objectContaining({ tenantId: 'tenant', deferActivation: true }),
  );
});
it('does not issue an invitation without an active primary branch', async () => {
  jest
    .spyOn(ServiceHttpClient.prototype, 'get')
    .mockResolvedValue({ branch: null });
  await expect(service.resendStaff(admin, 'staff', true)).rejects.toThrow(
    ConflictException,
  );
  expect(repo.resendStaff).not.toHaveBeenCalled();
});
it('blocks non-admins before reading branch data', async () => {
  const read = jest.spyOn(ServiceHttpClient.prototype, 'get');
  await expect(
    service.resendStaff({ ...admin, roles: ['TECHNICIAN'] }, 'staff', true),
  ).rejects.toThrow(ForbiddenException);
  expect(read).not.toHaveBeenCalled();
});
it('returns a demo link only after assignment and rejects duplicate issuance', async () => {
  jest
    .spyOn(ServiceHttpClient.prototype, 'get')
    .mockResolvedValue({ branch: { id: 'A' } });
  repo.resendStaff.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  await expect(
    service.resendStaff(admin, 'staff', true),
  ).resolves.toHaveProperty('activationToken');
  await expect(service.resendStaff(admin, 'staff', true)).rejects.toThrow(
    ConflictException,
  );
});
