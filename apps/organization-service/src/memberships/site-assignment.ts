import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { dataScope, type Principal } from '@pbl6/auth';
import { ServiceHttpClient, UpstreamError } from '@pbl6/service-kit';
import type { PrismaService } from '../prisma/prisma.service';
export const active = { status: 'ACTIVE', membershipKind: 'SITE_MANAGER' };
export async function identity<T>(path: string, p: Principal, body?: object) {
  try {
    const client = new ServiceHttpClient({
      name: 'identity-service',
      baseUrl: process.env.IDENTITY_SERVICE_URL!,
    });
    const options = { accessToken: p.accessToken };
    return body ? await client.post<T>(path, body, options) : await client.get<T>(path, options);
  } catch (e) {
    if (e instanceof UpstreamError && e.status === 409)
      throw new ConflictException('Email đã được sử dụng. Nếu nhân viên đã kích hoạt tài khoản trong doanh nghiệp, hãy chọn tài khoản có sẵn.');
    if (e instanceof UpstreamError && e.status === 404)
      throw new NotFoundException();
    if (e instanceof UpstreamError && [401, 403].includes(e.status))
      throw new ForbiddenException();
    throw new ServiceUnavailableException();
  }
}
export async function currentAssignment(db: PrismaService, p: Principal) {
  const user = await identity<{ id: string; fullName: string }>(
    '/internal/site-session',
    p,
  );
  const row = await db.customerUserMembership.findFirst({
    where: {
      ...customerOwner(p),
      ...active,
      userId: p.userId,
      customerSiteId: p.customerSiteId,
      revision: p.assignmentRevision,
      customer: { status: 'ACTIVE', deletedAt: null },
      customerSite: { status: 'ACTIVE', deletedAt: null },
    },
    include: { customerSite: { select: { name: true } } },
  });
  if (!row || user.id !== p.userId) throw new ForbiddenException();
  return { ...row, fullName: user.fullName };
}
export function customerOwner(p: Principal) {
  const { tenantId, customerId } = dataScope(p);
  if (!customerId) throw new ForbiddenException();
  return { tenantId, customerId };
}
