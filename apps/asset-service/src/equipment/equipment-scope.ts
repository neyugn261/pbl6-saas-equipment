import {
  applyDecorators, BadRequestException, type CanActivate, type ExecutionContext, Inject,
  Injectable, ServiceUnavailableException, UseGuards,
} from '@nestjs/common';
import {
  BranchScoped, dataScope, siteScopeWhere, staffBranchId,
  type DataScope, type Principal,
} from '@pbl6/auth';
import type { Prisma } from '../generated/prisma/client.js';
import {
  ORGANIZATION_CLIENT, type EquipmentSites, type OrganizationClient,
} from '../organization/organization-client';

// Resolved once per request, never from a browser filter or cached across users.
const routing = Symbol('equipmentRouting');
type Routing = EquipmentSites & { branchId: string };
type EquipmentPrincipal = Principal & { [routing]?: Routing };
type EquipmentScope = DataScope & { routing?: Routing };

@Injectable()
class EquipmentScopeGuard implements CanActivate {
  constructor(@Inject(ORGANIZATION_CLIENT) private readonly organization: OrganizationClient) {}

  async canActivate(context: ExecutionContext) {
    const { user } = context.switchToHttp().getRequest<{ user: EquipmentPrincipal }>();
    const branchId = staffBranchId(user);
    if (!branchId) return true;
    const sites = await this.organization.equipmentSites?.(branchId, user);
    if (!Array.isArray(sites?.assigned) || !Array.isArray(sites.unassigned))
      throw new ServiceUnavailableException('Equipment branch scope unavailable');
    user[routing] = { ...sites, branchId };
    return true;
  }
}

export const EquipmentScoped = () =>
  applyDecorators(BranchScoped(), UseGuards(EquipmentScopeGuard));

export function equipmentScope(p: EquipmentPrincipal): EquipmentScope {
  const scope = dataScope(p);
  return p[routing] ? { ...scope, routing: p[routing] } : scope;
}

export function assertEquipmentDestination(
  p: EquipmentPrincipal,
  siteId: string,
  equipment: { serviceBranchId?: string | null; soldBranchId?: string | null },
) {
  const access = p[routing];
  if (!access) return;
  const { branchId, assigned, unassigned } = access;
  const target = siteId.toLowerCase();
  const allowed = equipment.serviceBranchId
    ? equipment.serviceBranchId.toLowerCase() === branchId
    : assigned.includes(target) ||
      (unassigned.includes(target) && equipment.soldBranchId?.toLowerCase() === branchId);
  if (!allowed)
    throw new BadRequestException({
      code: 'BRANCH_OUT_OF_SCOPE',
      message: 'Thiết bị nằm ngoài chi nhánh phụ trách. Liên hệ quản trị viên doanh nghiệp để phân bổ.',
    });
}

export function equipmentWhere(scope: EquipmentScope) {
  const access = scope.routing;
  const owner = siteScopeWhere(scope);
  if (!access) return owner;
  const { branchId, assigned, unassigned } = access;
  // Only a site known to have no routing may fall back to the selling branch.
  const responsibility: Prisma.EquipmentWhereInput = {
    OR: [
      { serviceBranchId: branchId },
      { serviceBranchId: null, customerSiteId: { in: assigned } },
      { serviceBranchId: null, customerSiteId: { in: unassigned }, soldBranchId: branchId },
    ],
  };
  return { ...owner, AND: [responsibility] };
}
