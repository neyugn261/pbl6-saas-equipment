import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  assertBranchAccess,
  requireTenantId,
  type Principal,
} from '@pbl6/auth';
import { PrismaService } from '../prisma/prisma.service';
import { notFound } from '../inventory/policy';

export type WarehousePrincipal = Principal & { inventoryWarehouseId?: string };
export const assignedWarehouseId = (p: Principal) =>
  (p as WarehousePrincipal).inventoryWarehouseId;

/** Resolve from Inventory on EVERY request; never trust an assignment in a JWT. */
@Injectable()
export class WarehouseScopeGuard implements CanActivate {
  constructor(private readonly db: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const request = context.switchToHttp().getRequest<{
      user: WarehousePrincipal;
      method: string;
      path: string;
      params: Record<string, string>;
      query: Record<string, unknown>;
      body?: Record<string, unknown>;
    }>();
    const p = request.user;
    if (p.userType !== 'TENANT_STAFF') throw new ForbiddenException();
    if (p.roles.includes('TENANT_ADMIN')) {
      if (
        !['GET', 'HEAD'].includes(request.method) &&
        !(
          /^\/warehouses(?:\/[0-9a-f-]+)?$/i.test(request.path) ||
          request.path.startsWith('/warehouse-assignments/') ||
          /^\/warehouses\/[0-9a-f-]+\/restocks\/[0-9a-f-]+\/action$/i.test(request.path) ||
          /^\/part-requests\/[0-9a-f-]+\/warehouse$/i.test(request.path)
        )
      )
        throw new ForbiddenException({
          code: 'WAREHOUSE_STAFF_REQUIRED',
          message: 'Thủ kho được phân công ký thực nhập/xuất.',
        });
      return true;
    }
    if (!p.roles.includes('INVENTORY_STAFF')) return true;
    const assignment = await this.db.warehouseAssignment.findUnique({
      where: {
        tenantId_userId: { tenantId: requireTenantId(p), userId: p.userId },
      },
      include: { warehouse: true },
    });
    if (!assignment && /^\/parts(?:\/|$)/.test(request.path)) return true;
    if (!assignment)
      throw new ForbiddenException({
        code: 'WAREHOUSE_ASSIGNMENT_REQUIRED',
        message: 'Liên hệ Tenant Admin để được phân công kho đang hoạt động.',
      });
    assertBranchAccess(p, assignment.warehouse.branchId);
    p.inventoryWarehouseId = assignment.warehouseId;
    for (const id of [
      request.params.warehouseId,
      request.query.warehouseId,
      request.body?.warehouseId,
    ])
      if (id && id !== assignment.warehouseId) throw notFound();
    return true;
  }
}
