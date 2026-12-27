import { ForbiddenException } from '@nestjs/common';
import type { Principal } from '@pbl6/auth';
import { UsersService } from './users.service';
import { SitePersonnelController } from './site-personnel.controller';

const manager = {
  tenantId: 'tenant', customerId: 'company', customerSiteId: 'A', assignmentRevision: 1,
  userType: 'CUSTOMER', userId: 'manager', roles: ['CUSTOMER_SITE_MANAGER'],
} as unknown as Principal;

describe('Site employee invitations', () => {
  it('prevents cross-site creation before looking up an email', async () => {
    const controller = new SitePersonnelController({} as never, {} as never);
    await expect(controller.invite(manager, { siteId: 'B', email: 'test@example.test', fullName: 'User' }))
      .rejects.toThrow(ForbiddenException);
  });

  it('creates only a customer user bound to the inviting site', async () => {
    const createInvitation = jest.fn().mockResolvedValue({ id: 'employee' });
    const repo = { createInvitation, findUserById: async () => ({ id: 'employee' }), toProfile: () => ({ id: 'employee' }) };
    const service = new UsersService(repo as never, {} as never, {} as never, {} as never,
      { get: () => undefined } as never);
    await service.inviteSiteEmployee(manager, 'A', 'user@example.test', 'Employee');
    expect(createInvitation).toHaveBeenCalledWith(expect.objectContaining({
      roleCodes: ['CUSTOMER_USER'], tenantId: 'tenant', userType: 'CUSTOMER', assignedBy: 'manager',
      provisionCustomerId: 'company', provisionSiteId: 'A',
    }));
  });
});
