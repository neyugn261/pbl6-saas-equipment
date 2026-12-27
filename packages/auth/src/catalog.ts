/**
 * Fixed RBAC catalog shared by every service (ADR 0001, ADR 0004).
 *
 * - Roles are created by identity_db migration 0001_init; tenants cannot add,
 *   rename or delete them.
 * - The approved M2 permissions and role_permissions are installed by
 *   identity_db migration 0003_permission_catalog. The idempotent Identity
 *   seed reconciles them from THIS file, and every service authorizes with
 *   the same map through `@RequirePermissions()`.
 * - Future catalog changes need review and a new Identity data migration.
 *
 * Code format: <resource>:<action>.
 */
export const CATALOG_STATUS = 'APPROVED' as const;

export const USER_TYPES = ['PLATFORM_STAFF', 'TENANT_STAFF', 'CUSTOMER'] as const;
export type UserType = (typeof USER_TYPES)[number];

/** Role code -> the only account type that may hold it (trigger in identity_db). */
export const ROLE_USER_TYPES = {
  PLATFORM_ADMIN: 'PLATFORM_STAFF',
  TENANT_ADMIN: 'TENANT_STAFF',
  SERVICE_MANAGER: 'TENANT_STAFF',
  DISPATCHER: 'TENANT_STAFF',
  INVENTORY_STAFF: 'TENANT_STAFF',
  TECHNICIAN: 'TENANT_STAFF',
  CUSTOMER_ADMIN: 'CUSTOMER',
  CUSTOMER_SITE_MANAGER: 'CUSTOMER',
  CUSTOMER_USER: 'CUSTOMER',
} as const satisfies Record<string, UserType>;

export type RoleCode = keyof typeof ROLE_USER_TYPES;
export const ROLE_CODES = Object.keys(ROLE_USER_TYPES) as RoleCode[];

export function isRoleCode(value: unknown): value is RoleCode {
  return typeof value === 'string' && value in ROLE_USER_TYPES;
}

export function isPermissionCode(value: unknown): value is PermissionCode {
  return typeof value === 'string' && value in PERMISSIONS;
}

/** Union of the permissions of `roles`; unknown role codes grant nothing. */
export function permissionsOf(roles: readonly string[]): Set<PermissionCode> {
  const result = new Set<PermissionCode>();
  for (const role of roles) {
    if (isRoleCode(role)) {
      for (const permission of ROLE_PERMISSIONS[role]) {
        result.add(permission);
      }
    }
  }
  return result;
}

export const PERMISSIONS = {
  'customer_site:manage': 'Manage own customer sites',
  'customer_location:manage': 'Manage installation locations within assigned sites',
  'site_member:manage': 'Manage site access for existing members',
  'site_member:self': 'Read assigned sites and equipment',
  'issue_report:triage': 'Triage member reports',
  'site_manager:manage': 'Manage site managers',
  'issue_report:review': 'Review customer issues',
  'issue_report:create': 'Report a site issue',
  'issue_report:read_self': 'View own site issues',
  'equipment:move_site': 'Change installation room within assigned site',
  'equipment:read_site': 'View assigned equipment',
  'customer_site:read_self': 'View assigned site',
  'equipment_handover:respond': 'Accept or reject equipment handovers for own customer',
  'tenant:read': 'View tenants',
  'tenant:manage': 'Create, suspend and update tenants',
  'user:read': 'View users of the tenant',
  'user:manage': 'Invite, update and disable users of the tenant',
  'role:read': 'View the fixed role catalog',
  'role:assign': 'Assign roles to users of the tenant',
  'branch:read': 'View internal branches',
  'branch:manage': 'Manage internal branches',
  'customer:read': 'View customers, sites, locations and contacts',
  'customer:manage': 'Manage customers and contacts',
  'equipment:read': 'View equipment, warranties and history',
  'equipment:manage': 'Register and update equipment and models',
  'warranty:manage': 'Manage warranties',
  'qr:manage': 'Create, revoke and reprint equipment QR codes',
  'service_request:create': 'Create service requests',
  'service_request:read': 'View service requests',
  'service_request:review':
    'Review, accept or reject service requests and record warranty checks',
  'service_request:comment_internal':
    'Read and write internal request comments',
  'cost_estimate:manage': 'Create and send cost estimates',
  'cost_estimate:respond':
    'Approve or reject cost estimates on behalf of the customer',
  'work_order:read': 'View work orders',
  'work_order:manage': 'Create, schedule and cancel work orders',
  'work_order:assign': 'Assign and reassign technicians',
  'work_order:execute': 'Accept, start and complete assigned work orders',
  'service_report:submit': 'Submit service reports for assigned work orders',
  'technician:manage': 'Manage technician profiles and skills',
  'maintenance:read': 'View maintenance plans and tasks',
  'maintenance:manage': 'Manage maintenance plans and tasks',
  'inventory:read': 'View parts, warehouses and stock',
  'inventory:manage':
    'Receive, adjust and transfer stock; manage parts and warehouses',
  'inventory:issue': 'Issue parts to work orders',
  'notification:read': 'Read own notifications',
  'report:read': 'View operational reports',
} as const satisfies Record<string, string>;

export type PermissionCode = keyof typeof PERMISSIONS;

export const ROLE_PERMISSIONS: Record<RoleCode, readonly PermissionCode[]> = {
  PLATFORM_ADMIN: [
    'tenant:read',
    'tenant:manage',
    'role:read',
    'notification:read',
  ],
  TENANT_ADMIN: [
    'user:read',
    'user:manage',
    'role:read',
    'role:assign',
    'branch:read',
    'branch:manage',
    'customer:read',
    'customer:manage',
    'equipment:read',
    'equipment:manage',
    'warranty:manage',
    'qr:manage',
    'service_request:read',
    'work_order:read',
    'technician:manage',
    'maintenance:read',
    'maintenance:manage',
    'inventory:read',
    'notification:read',
    'report:read',
  ],
  SERVICE_MANAGER: [
    'branch:read',
    'customer:read',
    'customer:manage',
    'equipment:read',
    'equipment:manage',
    'warranty:manage',
    'qr:manage',
    'service_request:read',
    'service_request:review',
    'service_request:comment_internal',
    'cost_estimate:manage',
    'work_order:read',
    'work_order:manage',
    'work_order:assign',
    'technician:manage',
    'maintenance:read',
    'maintenance:manage',
    'inventory:read',
    'notification:read',
    'report:read',
  ],
  DISPATCHER: [
    'branch:read',
    'customer:read',
    'equipment:read',
    'service_request:read',
    'service_request:comment_internal',
    'work_order:read',
    'work_order:assign',
    'maintenance:read',
    'notification:read',
  ],
  INVENTORY_STAFF: [
    'branch:read',
    'equipment:read',
    'work_order:read',
    'inventory:read',
    'inventory:manage',
    'inventory:issue',
    'notification:read',
  ],
  TECHNICIAN: [
    'branch:read',
    'customer:read',
    'equipment:read',
    'service_request:read',
    'service_request:comment_internal',
    'work_order:read',
    'work_order:execute',
    'service_report:submit',
    'inventory:read',
    'notification:read',
  ],
  // Customer roles are additionally limited to their own Customer
  // (customer_user_memberships) by the owning services.
  CUSTOMER_SITE_MANAGER: [
    'equipment_handover:respond', 'service_request:create', 'service_request:read', 'maintenance:read', 'issue_report:review',
    'customer_location:manage', 'site_member:manage', 'issue_report:triage',
    'issue_report:create', 'issue_report:read_self', 'equipment:read_site', 'equipment:move_site',
    'customer_site:read_self', 'notification:read',
  ],
  CUSTOMER_ADMIN: [
    'issue_report:triage', 'equipment:move_site', 'equipment:read_site',
    'customer_site:manage', 'customer_location:manage',
    'site_manager:manage', 'issue_report:review', 'issue_report:create', 'issue_report:read_self', 'site_member:manage',
    'equipment_handover:respond',
    'user:read',
    'user:manage',
    'role:assign',
    'customer:read',
    'equipment:read',
    'service_request:create',
    'service_request:read',
    'cost_estimate:respond',
    'maintenance:read',
    'notification:read',
  ],
  CUSTOMER_USER: [
    'site_member:self', 'issue_report:create', 'issue_report:read_self', 'notification:read',
  ],
};

/**
 * Roles each role may grant or remove (ADR 0006, DEC-08). Identity checks it
 * on every role change, on top of `role:assign`:
 * - TENANT_ADMIN is granted only by the Platform Admin (tenant provisioning),
 *   never through the tenant's own role API.
 * - CUSTOMER_ADMIN may only manage CUSTOMER_USER accounts of its own customer
 *   (`dataScope`, ADR 0003).
 */
export const ASSIGNABLE_ROLES: Record<RoleCode, readonly RoleCode[]> = {
  PLATFORM_ADMIN: ['TENANT_ADMIN'],
  TENANT_ADMIN: [
    'SERVICE_MANAGER',
    'INVENTORY_STAFF',
    'TECHNICIAN',
    'CUSTOMER_ADMIN',
    'CUSTOMER_USER',
  ],
  SERVICE_MANAGER: [],
  DISPATCHER: [],
  INVENTORY_STAFF: [],
  TECHNICIAN: [],
  CUSTOMER_ADMIN: ['CUSTOMER_USER'],
  CUSTOMER_SITE_MANAGER: [],
  CUSTOMER_USER: [],
};

/** True when one of `assignerRoles` may grant or remove `role`. */
export function canAssignRole(
  assignerRoles: readonly string[],
  role: string,
): boolean {
  return (
    isRoleCode(role) &&
    assignerRoles.some(
      (assigner) =>
        isRoleCode(assigner) && ASSIGNABLE_ROLES[assigner].includes(role),
    )
  );
}
