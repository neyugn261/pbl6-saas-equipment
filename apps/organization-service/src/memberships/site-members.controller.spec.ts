import { ForbiddenException, ValidationPipe } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import type { Principal } from '@pbl6/auth';
import type { PrismaService } from '../prisma/prisma.service';
import { SiteMembersController } from './site-members.controller';

const member: Principal = {
  tenantId: 'tenant', customerId: 'customer', userId: 'user', roles: ['CUSTOMER_USER'],
  userType: 'CUSTOMER', permissions: new Set(['site_member:self']),
  accessToken: '', expiresAt: new Date(), sessionId: 'session',
};

describe('Site membership grants', () => {
  it('does not register a self-join route and blocks members granting themselves access', async () => {
    const controller = new SiteMembersController({} as PrismaService, {} as never);
    const routes = Object.values(Object.getOwnPropertyDescriptors(SiteMembersController.prototype))
      .filter(d => typeof d.value === 'function').map(d => Reflect.getMetadata(PATH_METADATA, d.value));
    expect(routes).not.toContain(':site/join');
    await expect(controller.invite(member, 'site', { email: 'member@example.test' }))
      .rejects.toThrow(ForbiddenException);
  });

  it('blocks self invitation and directory access for ordinary members', async () => {
    const controller = new SiteMembersController({} as PrismaService, {} as never);
    await expect(controller.directory(member)).rejects.toThrow(ForbiddenException);
    await expect(controller.inviteEmployee(member, 'site', { email: 'member@example.test', fullName: 'Member' }))
      .rejects.toThrow(ForbiddenException);
  });

  it('rejects an invitation to another site before calling Identity', async () => {
    const controller = new SiteMembersController({} as PrismaService, {} as never);
    const manager = { ...member, roles: ['CUSTOMER_SITE_MANAGER'], customerSiteId: 'A', assignmentRevision: 1 } as Principal;
    await expect(controller.inviteEmployee(manager, 'B', { email: 'member@example.test', fullName: 'Member' }))
      .rejects.toThrow(ForbiddenException);
  });

  it('only accepts revocation in the decision endpoint', async () => {
    const pipe = new ValidationPipe({ transform: true });
    const metatype = Reflect.getMetadata('design:paramtypes', SiteMembersController.prototype, 'decide')[3];
    for (const status of ['ACTIVE', 'REJECTED', 'PENDING']) {
      await expect(pipe.transform({ status }, { type: 'body', metatype })).rejects.toMatchObject({ status: 400 });
    }
    await expect(pipe.transform({ status: 'REVOKED' }, { type: 'body', metatype }))
      .resolves.toMatchObject({ status: 'REVOKED' });
  });
});
