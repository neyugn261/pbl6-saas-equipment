import { siteScopeWhere, type DataScope } from '@pbl6/auth';

/** Tasks and history inherit the owning plan's branch and customer site. */
export function planScopeWhere(scope: DataScope, requestedBranch?: string) {
  const branchId = scope.branchId ?? requestedBranch;
  return {
    ...siteScopeWhere(scope),
    ...(branchId ? { branchId } : {}),
  };
}
