import {
  validModelSetupSnapshot,
  hashCheck,
  type EquipmentRegistrationConfirmedV1,
  type RegistrationMaintenanceReadyV1,
} from './equipment-registration';
import {
  validChecklist,
  validCustomerChecklist,
  type CustomerChecklistResult,
  type ChecklistItem,
} from './model-policies';
import { type Check, is, shapeProblems } from './checks';
import {
  validEstimatePartLines,
  type CostEstimatePartsSnapshotV1,
} from './estimate-parts';

/**
 * Event catalog v1 (docs/architecture/events.md). Each event has a type, a
 * version, the service that owns it and a payload contract checked at both
 * ends: `enqueueEvent` refuses an invalid payload, consumers dead-letter one.
 *
 * Changing a payload incompatibly = a new version (`TenantCreated` v2) next to
 * the old one, never an edit of v1. Adding an optional field is compatible.
 */
export interface EventDefinition<TPayload = unknown> {
  type: string;
  version: number;
  aggregateType: string;
  /** Only this service publishes the event. */
  producer: string;
  fields: Record<string, Check>;
  /** Phantom field that carries the payload type. */
  readonly __payload?: TPayload;
}

function define<TPayload>(
  definition: Omit<EventDefinition<TPayload>, '__payload'>,
): EventDefinition<TPayload> {
  return definition;
}

export type PayloadOf<D> = D extends EventDefinition<infer P> ? P : never;

export const TENANT_STATUSES = ['ACTIVE', 'SUSPENDED', 'DISABLED'] as const;
export type TenantStatus = (typeof TENANT_STATUSES)[number];

export const MEMBERSHIP_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const SERVICE_REQUEST_STATUSES = [
  'NEW',
  'REVIEWING',
  'AWAITING_INFO',
  'AWAITING_CUSTOMER_APPROVAL',
  'ACCEPTED',
  'PROCESSING',
  'RESOLVED',
  'CLOSED',
  'REJECTED',
  'CANCELLED',
  'COST_REJECTED',
] as const;
export type ServiceRequestStatus = (typeof SERVICE_REQUEST_STATUSES)[number];

export const SERVICE_REQUEST_TYPES = [
  'WARRANTY',
  'REPAIR',
  'MAINTENANCE',
  'INSPECTION',
] as const;
export const PRIORITIES = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;

export interface TenantCreatedV1 {
  tenantId: string;
  code: string;
  name: string;
  status: TenantStatus;
}

export interface TenantStatusChangedV1 {
  tenantId: string;
  code: string;
  status: TenantStatus;
  previousStatus: TenantStatus;
  /** organization_db.tenants.updated_at; consumers ignore older changes. */
  changedAt: string;
}

export interface CustomerMembershipChangedV2 extends CustomerMembershipChangedV1 {
  customerSiteId: string;
  membershipKind: 'SITE_MANAGER';
  revision: number;
}
export type NotificationRecipientSnapshotV2 = Omit<NotificationRecipientSnapshotV1, 'customerMembership'> & {
  customerMembership: NonNullable<NotificationRecipientSnapshotV1['customerMembership']> & {
    customerSiteId: string; membershipKind: 'SITE_MANAGER';
  };
};
export const ISSUE_STATES = ['SITE_PENDING','SITE_REJECTED','PENDING','FORWARDED','PROCESSING','COMPLETED','CLOSED_INTERNAL','REJECTED'] as const;
export interface CustomerIssueEvent {
  reportId: string; reportCode: string; customerId: string; customerSiteId: string;
  reportedBy: string; revision: number; displayStatus: typeof ISSUE_STATES[number]; changedAt: string;
}
const positiveRevision: Check = value => Number.isSafeInteger(value) && Number(value) > 0;
function issueEvent(type: string) {
  return define<CustomerIssueEvent>({ type, version: 1, producer: 'service-request-service', aggregateType: 'CustomerIssueReport', fields: {
    reportId: is.uuid, reportCode: is.string(50), customerId: is.uuid, customerSiteId: is.uuid,
    reportedBy: is.uuid, revision: positiveRevision, displayStatus: is.oneOf(ISSUE_STATES), changedAt: is.isoDateTime,
  }});
}
export interface CustomerMembershipChangedV1 {
  membershipId: string;
  /** identity_db.users.id of a CUSTOMER account. */
  userId: string;
  customerId: string;
  status: MembershipStatus;
  /** organization_db.customer_user_memberships.updated_at; older changes are ignored. */
  changedAt: string;
}

/** Identity's full, versioned directory row for Notification (M3 Q3). */
export interface NotificationRecipientSnapshotV1 {
  userId: string;
  userType: 'TENANT_STAFF' | 'CUSTOMER';
  accountStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
  /** Sorted, unique role codes from Identity. */
  roles: string[];
  customerMembership: {
    membershipId: string;
    customerId: string;
    status: MembershipStatus;
    sourceChangedAt: string;
  } | null;
  /** Per-user monotonic bigint encoded as decimal text for JSON safety. */
  revision: string;
  bootstrapRunId: string | null;
}

/** Marker may reach Notification before the snapshots from this run. */
export interface NotificationRecipientBootstrapCompletedV1 {
  bootstrapRunId: string;
  expectedUsers: number;
  startedAt: string;
  completedAt: string;
}

export interface ServiceRequestCreatedV1 {
  branchId?: string | null;
  serviceRequestId: string;
  requestNo: string;
  customerId: string;
  equipmentId: string;
  requesterId: string;
  type: (typeof SERVICE_REQUEST_TYPES)[number];
  priority: (typeof PRIORITIES)[number];
}

export interface ServiceRequestCommentAddedV1 {
  serviceRequestId: string;
  requestNo: string;
  commentId: string;
  customerId: string;
  customerSiteId: string | null;
  branchId: string | null;
  authorUserId: string;
  authorType: 'TENANT_STAFF' | 'CUSTOMER';
}

export interface ServiceRequestInfoUpdatedV1 {
  serviceRequestId: string;
  requestNo: string;
  customerId: string;
  customerSiteId: string | null;
  branchId: string | null;
  authorUserId: string;
  authorType: 'TENANT_STAFF' | 'CUSTOMER';
}

export interface ServiceRequestStatusChangedV1 {
  branchId?: string | null;
  serviceRequestId: string;
  requestNo: string;
  customerId: string;
  equipmentId: string;
  fromStatus: ServiceRequestStatus | null;
  toStatus: ServiceRequestStatus;
  /** NULL when the change was made by an event, not a user. */
  changedBy: string | null;
  reason: string | null;
}

export const WORK_ORDER_TYPES = [
  'REPAIR',
  'WARRANTY',
  'MAINTENANCE',
  'INSPECTION',
] as const;
export const REPORT_RESULTS = [
  'RESOLVED',
  'PARTIALLY_RESOLVED',
  'UNRESOLVED',
] as const;

// Exactly one of serviceRequestId / maintenanceTaskId is set (work_orders CHECK).
interface WorkOrderOrigin {
  serviceRequestId: string | null;
  maintenanceTaskId: string | null;
}

export interface WorkOrderCreatedV1 extends WorkOrderOrigin {
  onsite?: boolean;
  branchId?: string | null;
  workOrderId: string;
  workOrderNo: string;
  equipmentId: string;
  customerId: string;
  type: (typeof WORK_ORDER_TYPES)[number];
  priority: (typeof PRIORITIES)[number];
}

export interface WorkOrderAssignedV1 {
  branchId?: string | null;
  workOrderId: string;
  workOrderNo: string;
  technicianId: string;
  /** identity_db.users.id of the technician, for notifications. */
  technicianUserId: string;
  assignedBy: string;
  scheduledStart: string | null;
}

export interface WorkOrderCompletedV1 extends WorkOrderOrigin {
  branchId?: string | null;
  workOrderId: string;
  workOrderNo: string;
  equipmentId: string;
  customerId: string;
  type?: (typeof WORK_ORDER_TYPES)[number];
  serviceReportId: string;
  result: (typeof REPORT_RESULTS)[number];
  completedAt: string;
}

export const SIGN_OFF_STATUSES = [
  'SIGNED',
  'CUSTOMER_ABSENT',
  'CUSTOMER_REFUSED',
  'NOT_APPLICABLE',
] as const;

export interface WorkOrderSignOffPayload {
  status: (typeof SIGN_OFF_STATUSES)[number];
  signerName?: string | null;
  signerTitle?: string | null;
  signerPhone?: string | null;
  signedAt?: string | null;
  signatureAttachmentId?: string | null;
  notes?: string | null;
}

/**
 * Adds the customer-facing resolution summary (D6a); internal notes are never
 * included in the event.
 */
export interface WorkOrderCompletedV2 extends WorkOrderCompletedV1 {
  customerChecklist?: CustomerChecklistResult[];
  customerSummary: string;
  unresolvedReason?: string | null;
  signOff?: WorkOrderSignOffPayload | null;
}

export interface WorkOrderCancelledV1 extends WorkOrderOrigin {
  branchId?: string | null;
  workOrderId: string;
  workOrderNo: string;
  equipmentId: string;
  reason: string | null;
  cancelledAt: string;
}

export interface WorkOrderCancelledV2 extends WorkOrderCancelledV1 {
  /** True cancels the Service Request; false returns it to ACCEPTED. */
  cancelServiceRequest: boolean;
}

export interface MaintenanceTaskDueV1 {
  branchId?: string | null;
  maintenanceTaskId: string;
  maintenancePlanId: string;
  equipmentId: string;
  /** Snapshot kept by Maintenance so Work Order needs no synchronous call. */
  customerId: string;
  customerSiteId: string | null;
  scheduledDate: string;
  title: string;
}

export interface MaintenanceTaskDueV2 extends MaintenanceTaskDueV1 {
  checklist: ChecklistItem[];
  policyVersionId: string;
}
export interface MaintenanceWorkOrderReplacementRequestedV2 extends MaintenanceWorkOrderReplacementRequestedV1 {
  checklist: ChecklistItem[];
  policyVersionId: string;
}

export interface EquipmentMovedV1 {
  siteMove?: { branchId: string | null; branchUsers: string[]; assetCode: string };
  equipmentId: string;
  customerId: string;
  customerSiteId: string | null;
  locationId: string | null;
  snapshotVersion: number;
  changedAt: string;
}

export interface MaintenanceWorkOrderReplacementRequestedV1 extends MaintenanceTaskDueV1 {
  requestId: string;
  previousWorkOrderId: string;
  replacementWorkOrderId: string;
  requestedBy: string;
}

export interface LowStockDetectedV1 {
  branchId?: string | null;
  stockId: string;
  partId: string;
  partSku: string;
  warehouseId: string;
  /** Decimal strings. */
  quantity: string;
  minQuantity: string;
}

export interface EquipmentHandoverChangedV1 {
  handoverId: string;
  equipmentId: string;
  customerId: string;
  createdBy: string;
  handoverNo: string;
  assetCode: string;
  version: number;
  status:
    | 'PENDING_CUSTOMER_CONFIRMATION'
    | 'ACTIVATED'
    | 'REJECTED'
    | 'CANCELLED'
    | 'EXPIRED';
}
export interface CustomerSiteRoutingChangedV1 {
  siteId: string;
  branchId: string | null;
  revision: number;
}
export const Events = {
  CustomerSiteCreated: define<{ siteId: string; customerId: string; siteCode: string }>({
    type: 'CustomerSiteCreated',
    version: 1,
    producer: 'organization-service',
    aggregateType: 'CustomerSite',
    fields: { siteId: is.uuid, customerId: is.uuid, siteCode: is.string(50) },
  }),
  CustomerSiteRoutingChanged: define<CustomerSiteRoutingChangedV1>({
    type: 'CustomerSiteRoutingChanged',
    version: 1,
    producer: 'organization-service',
    aggregateType: 'CustomerSite',
    fields: {
      siteId: is.uuid,
      branchId: is.nullable(is.uuid),
      revision: (value) => Number.isSafeInteger(value) && Number(value) >= 0,
    },
  }),
  EquipmentRegistrationConfirmed: define<EquipmentRegistrationConfirmedV1>({
    type: 'EquipmentRegistrationConfirmed',
    version: 1,
    aggregateType: 'EquipmentRegistration',
    producer: 'asset-service',
    fields: {
      registrationId: is.uuid,
      equipmentId: is.uuid,
      customerId: is.uuid,
      customerSiteId: is.uuid,
      snapshotVersion: (v) => Number.isSafeInteger(v) && Number(v) >= 0,
      submittedBy: is.uuid,
      confirmedBy: is.uuid,
      confirmedAt: is.isoDateTime,
      snapshot: (v) =>
        validModelSetupSnapshot(v) && v.maintenance.revisionId !== null,
    },
  }),
  RegistrationMaintenanceReady: define<RegistrationMaintenanceReadyV1>({
    type: 'RegistrationMaintenanceReady',
    version: 1,
    aggregateType: 'EquipmentRegistration',
    producer: 'maintenance-service',
    fields: {
      registrationId: is.uuid,
      equipmentId: is.uuid,
      inputHash: hashCheck,
      plans: is.arrayOf(is.object({ itemId: is.uuid, planId: is.uuid }), 8),
    },
  }),
  EquipmentHandoverChanged: define<EquipmentHandoverChangedV1>({
    type: 'EquipmentHandoverChanged',
    version: 1,
    aggregateType: 'EquipmentHandover',
    producer: 'asset-service',
    fields: {
      handoverId: is.uuid,
      equipmentId: is.uuid,
      customerId: is.uuid,
      createdBy: is.uuid,
      handoverNo: is.string(50),
      assetCode: is.string(100),
      version: (value) => Number.isSafeInteger(value) && Number(value) > 0,
      status: is.oneOf([
        'PENDING_CUSTOMER_CONFIRMATION',
        'ACTIVATED',
        'REJECTED',
        'CANCELLED',
        'EXPIRED',
      ]),
    },
  }),
  CustomerRepresentativeRequested: define<{
    customerId: string;
    assetCode: string;
  }>({
    type: 'CustomerRepresentativeRequested',
    version: 1,
    producer: 'asset-service',
    aggregateType: 'Customer',
    fields: { customerId: is.uuid, assetCode: is.string(100) },
  }),
  EquipmentReceiptConfirmed: define<{
    equipmentId: string; customerId: string; customerSiteId: string; assetCode: string; confirmedBy: string;
  }>({
    type: 'EquipmentReceiptConfirmed', version: 1, aggregateType: 'Equipment', producer: 'asset-service',
    fields: { equipmentId: is.uuid, customerId: is.uuid, customerSiteId: is.uuid, assetCode: is.string(100), confirmedBy: is.uuid },
  }),
  EquipmentMoved: define<EquipmentMovedV1>({
    type: 'EquipmentMoved',
    version: 1,
    aggregateType: 'Equipment',
    producer: 'asset-service',
    fields: {
      equipmentId: is.uuid,
      customerId: is.uuid,
      customerSiteId: is.nullable(is.uuid),
      locationId: is.nullable(is.uuid),
      siteMove: value => value === undefined || is.object({
        branchId: is.nullable(is.uuid), branchUsers: is.arrayOf(is.uuid, Number.MAX_SAFE_INTEGER), assetCode: is.string(100),
      })(value),
      snapshotVersion: (value) =>
        Number.isSafeInteger(value) && (value as number) > 0,
      changedAt: is.isoDateTime,
    },
  }),
  MaintenanceWorkOrderReplacementRequested:
    define<MaintenanceWorkOrderReplacementRequestedV1>({
      type: 'MaintenanceWorkOrderReplacementRequested',
      version: 1,
      aggregateType: 'MaintenanceTask',
      producer: 'maintenance-service',
      fields: {
        requestId: is.uuid,
        previousWorkOrderId: is.uuid,
        replacementWorkOrderId: is.uuid,
        requestedBy: is.uuid,
        maintenanceTaskId: is.uuid,
        maintenancePlanId: is.uuid,
        equipmentId: is.uuid,
        customerId: is.uuid,
        customerSiteId: is.nullable(is.uuid),
        scheduledDate: is.isoDate,
        title: is.string(200),
      },
    }),
  TenantCreated: define<TenantCreatedV1>({
    type: 'TenantCreated',
    version: 1,
    aggregateType: 'Tenant',
    producer: 'organization-service',
    fields: {
      tenantId: is.uuid,
      code: is.string(50),
      name: is.string(200),
      status: is.oneOf(TENANT_STATUSES),
    },
  }),
  TenantStatusChanged: define<TenantStatusChangedV1>({
    type: 'TenantStatusChanged',
    version: 1,
    aggregateType: 'Tenant',
    producer: 'organization-service',
    fields: {
      tenantId: is.uuid,
      code: is.string(50),
      status: is.oneOf(TENANT_STATUSES),
      previousStatus: is.oneOf(TENANT_STATUSES),
      changedAt: is.isoDateTime,
    },
  }),
  NotificationRecipientSnapshotV2: define<NotificationRecipientSnapshotV2>({
    type: 'NotificationRecipientSnapshot',
    version: 2,
    aggregateType: 'User',
    producer: 'identity-service',
    fields: {
      userId: is.uuid,
      userType: is.oneOf(['TENANT_STAFF', 'CUSTOMER']),
      accountStatus: is.oneOf(['INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED']),
      roles: (value) =>
        is.arrayOf(is.string(50), 8)(value) &&
        (value as string[]).every(
          (role, index, roles) => index === 0 || roles[index - 1] < role,
        ),
      customerMembership: is.nullable(
        is.object({
          customerSiteId: is.uuid,
          membershipKind: is.oneOf(['SITE_MANAGER']),
          membershipId: is.uuid,
          customerId: is.uuid,
          status: is.oneOf(MEMBERSHIP_STATUSES),
          sourceChangedAt: is.isoDateTime,
        }),
      ),
      revision: (value) =>
        typeof value === 'string' && /^[1-9][0-9]*$/.test(value),
      bootstrapRunId: is.nullable(is.uuid),
    },
  }),
  CustomerIssueReported: issueEvent('CustomerIssueReported'),
  CustomerIssueUpdated: issueEvent('CustomerIssueUpdated'),
  CustomerMembershipChangedV2: define<CustomerMembershipChangedV2>({
    type: 'CustomerMembershipChanged', version: 2, aggregateType: 'CustomerUserMembership', producer: 'organization-service',
    fields: { membershipId: is.uuid, userId: is.uuid, customerId: is.uuid, status: is.oneOf(MEMBERSHIP_STATUSES),
      changedAt: is.isoDateTime, customerSiteId: is.uuid, membershipKind: is.oneOf(['SITE_MANAGER']), revision: positiveRevision },
  }),
  CustomerMembershipChanged: define<CustomerMembershipChangedV1>({
    type: 'CustomerMembershipChanged',
    version: 1,
    aggregateType: 'CustomerUserMembership',
    producer: 'organization-service',
    fields: {
      membershipId: is.uuid,
      userId: is.uuid,
      customerId: is.uuid,
      status: is.oneOf(MEMBERSHIP_STATUSES),
      changedAt: is.isoDateTime,
    },
  }),
  NotificationRecipientSnapshot: define<NotificationRecipientSnapshotV1>({
    type: 'NotificationRecipientSnapshot',
    version: 1,
    aggregateType: 'User',
    producer: 'identity-service',
    fields: {
      userId: is.uuid,
      userType: is.oneOf(['TENANT_STAFF', 'CUSTOMER']),
      accountStatus: is.oneOf(['INVITED', 'ACTIVE', 'SUSPENDED', 'DISABLED']),
      roles: (value) =>
        is.arrayOf(is.string(50), 8)(value) &&
        (value as string[]).every(
          (role, index, roles) => index === 0 || roles[index - 1] < role,
        ),
      customerMembership: is.nullable(
        is.object({
          membershipId: is.uuid,
          customerId: is.uuid,
          status: is.oneOf(MEMBERSHIP_STATUSES),
          sourceChangedAt: is.isoDateTime,
        }),
      ),
      revision: (value) =>
        typeof value === 'string' && /^[1-9][0-9]*$/.test(value),
      bootstrapRunId: is.nullable(is.uuid),
    },
  }),
  NotificationRecipientBootstrapCompleted:
    define<NotificationRecipientBootstrapCompletedV1>({
      type: 'NotificationRecipientBootstrapCompleted',
      version: 1,
      aggregateType: 'RecipientBootstrap',
      producer: 'identity-service',
      fields: {
        bootstrapRunId: is.uuid,
        expectedUsers: (value) =>
          Number.isSafeInteger(value) && (value as number) >= 0,
        startedAt: is.isoDateTime,
        completedAt: is.isoDateTime,
      },
    }),
  ServiceRequestCreated: define<ServiceRequestCreatedV1>({
    type: 'ServiceRequestCreated',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      serviceRequestId: is.uuid,
      requestNo: is.string(50),
      customerId: is.uuid,
      equipmentId: is.uuid,
      requesterId: is.uuid,
      type: is.oneOf(SERVICE_REQUEST_TYPES),
      priority: is.oneOf(PRIORITIES),
    },
  }),
  ServiceRequestBranchAssigned: define<ServiceRequestCreatedV1>({
    type: 'ServiceRequestBranchAssigned',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      branchId: is.uuid,
      serviceRequestId: is.uuid,
      requestNo: is.string(50),
      customerId: is.uuid,
      equipmentId: is.uuid,
      requesterId: is.uuid,
      type: is.oneOf(SERVICE_REQUEST_TYPES),
      priority: is.oneOf(PRIORITIES),
    },
  }),
  ServiceRequestCommentAdded: define<ServiceRequestCommentAddedV1>({
    type: 'ServiceRequestCommentAdded',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      serviceRequestId: is.uuid,
      requestNo: is.string(50),
      commentId: is.uuid,
      customerId: is.uuid,
      customerSiteId: is.nullable(is.uuid),
      branchId: is.nullable(is.uuid),
      authorUserId: is.uuid,
      authorType: is.oneOf(['TENANT_STAFF', 'CUSTOMER'] as const),
    },
  }),
  ServiceRequestInfoUpdated: define<ServiceRequestInfoUpdatedV1>({
    type: 'ServiceRequestInfoUpdated',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      serviceRequestId: is.uuid,
      requestNo: is.string(50),
      customerId: is.uuid,
      customerSiteId: is.nullable(is.uuid),
      branchId: is.nullable(is.uuid),
      authorUserId: is.uuid,
      authorType: is.oneOf(['TENANT_STAFF', 'CUSTOMER'] as const),
    },
  }),
  ServiceRequestStatusChanged: define<ServiceRequestStatusChangedV1>({
    type: 'ServiceRequestStatusChanged',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      serviceRequestId: is.uuid,
      requestNo: is.string(50),
      customerId: is.uuid,
      equipmentId: is.uuid,
      fromStatus: is.nullable(is.oneOf(SERVICE_REQUEST_STATUSES)),
      toStatus: is.oneOf(SERVICE_REQUEST_STATUSES),
      changedBy: is.nullable(is.uuid),
      reason: is.nullable(is.string(2000)),
    },
  }),
  WorkOrderCreated: define<WorkOrderCreatedV1>({
    type: 'WorkOrderCreated',
    version: 1,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      onsite: (value) => value === undefined || typeof value === 'boolean',
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      serviceRequestId: is.nullable(is.uuid),
      maintenanceTaskId: is.nullable(is.uuid),
      equipmentId: is.uuid,
      customerId: is.uuid,
      type: is.oneOf(WORK_ORDER_TYPES),
      priority: is.oneOf(PRIORITIES),
    },
  }),
  WorkOrderAssigned: define<WorkOrderAssignedV1>({
    type: 'WorkOrderAssigned',
    version: 1,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      technicianId: is.uuid,
      technicianUserId: is.uuid,
      assignedBy: is.uuid,
      scheduledStart: is.nullable(is.isoDateTime),
    },
  }),
  WorkOrderCompleted: define<WorkOrderCompletedV1>({
    type: 'WorkOrderCompleted',
    version: 1,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      serviceRequestId: is.nullable(is.uuid),
      maintenanceTaskId: is.nullable(is.uuid),
      equipmentId: is.uuid,
      customerId: is.uuid,
      type: (value) => value === undefined || is.oneOf(WORK_ORDER_TYPES)(value),
      serviceReportId: is.uuid,
      result: is.oneOf(REPORT_RESULTS),
      completedAt: is.isoDateTime,
    },
  }),
  WorkOrderCompletedV2: define<WorkOrderCompletedV2>({
    type: 'WorkOrderCompleted',
    version: 2,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      serviceRequestId: is.nullable(is.uuid),
      maintenanceTaskId: is.nullable(is.uuid),
      equipmentId: is.uuid,
      customerId: is.uuid,
      type: (value) => value === undefined || is.oneOf(WORK_ORDER_TYPES)(value),
      serviceReportId: is.uuid,
      result: is.oneOf(REPORT_RESULTS),
      completedAt: is.isoDateTime,
      customerSummary: is.string(2000),
      unresolvedReason: (value) =>
        value === undefined || is.nullable(is.string(2000))(value),
      customerChecklist: (value) =>
        value === undefined || validCustomerChecklist(value),
      signOff: (value) =>
        value === undefined ||
        is.nullable(
          is.object({
            status: is.oneOf(SIGN_OFF_STATUSES),
            signerName: (v) =>
              v === undefined || is.nullable(is.string(100))(v),
            signerTitle: (v) =>
              v === undefined || is.nullable(is.string(100))(v),
            signerPhone: (v) =>
              v === undefined || is.nullable(is.string(30))(v),
            signedAt: (v) => v === undefined || is.nullable(is.isoDateTime)(v),
            signatureAttachmentId: (v) =>
              v === undefined || is.nullable(is.uuid)(v),
            notes: (v) => v === undefined || is.nullable(is.string(2000))(v),
          }),
        )(value),
    },
  }),
  WorkOrderCancelled: define<WorkOrderCancelledV1>({
    type: 'WorkOrderCancelled',
    version: 1,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      serviceRequestId: is.nullable(is.uuid),
      maintenanceTaskId: is.nullable(is.uuid),
      equipmentId: is.uuid,
      reason: is.nullable(is.string(2000)),
      cancelledAt: is.isoDateTime,
    },
  }),
  WorkOrderCancelledV2: define<WorkOrderCancelledV2>({
    type: 'WorkOrderCancelled',
    version: 2,
    aggregateType: 'WorkOrder',
    producer: 'workorder-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      workOrderId: is.uuid,
      workOrderNo: is.string(50),
      serviceRequestId: is.nullable(is.uuid),
      maintenanceTaskId: is.nullable(is.uuid),
      equipmentId: is.uuid,
      reason: is.nullable(is.string(2000)),
      cancelledAt: is.isoDateTime,
      cancelServiceRequest: (value) => typeof value === 'boolean',
    },
  }),
  MaintenanceTaskDue: define<MaintenanceTaskDueV1>({
    type: 'MaintenanceTaskDue',
    version: 1,
    aggregateType: 'MaintenanceTask',
    producer: 'maintenance-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      maintenanceTaskId: is.uuid,
      maintenancePlanId: is.uuid,
      equipmentId: is.uuid,
      customerId: is.uuid,
      customerSiteId: is.nullable(is.uuid),
      scheduledDate: is.isoDate,
      title: is.string(200),
    },
  }),
  MaintenanceTaskDueV2: define<MaintenanceTaskDueV2>({
    type: 'MaintenanceTaskDue',
    version: 2,
    aggregateType: 'MaintenanceTask',
    producer: 'maintenance-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      maintenanceTaskId: is.uuid,
      maintenancePlanId: is.uuid,
      equipmentId: is.uuid,
      customerId: is.uuid,
      customerSiteId: is.nullable(is.uuid),
      scheduledDate: is.isoDate,
      title: is.string(200),
      checklist: (value) => validChecklist(value) && value.length > 0,
      policyVersionId: is.uuid,
    },
  }),
  MaintenanceWorkOrderReplacementRequestedV2:
    define<MaintenanceWorkOrderReplacementRequestedV2>({
      type: 'MaintenanceWorkOrderReplacementRequested',
      version: 2,
      aggregateType: 'MaintenanceTask',
      producer: 'maintenance-service',
      fields: {
        requestId: is.uuid,
        previousWorkOrderId: is.uuid,
        replacementWorkOrderId: is.uuid,
        requestedBy: is.uuid,
        maintenanceTaskId: is.uuid,
        maintenancePlanId: is.uuid,
        equipmentId: is.uuid,
        customerId: is.uuid,
        customerSiteId: is.nullable(is.uuid),
        scheduledDate: is.isoDate,
        title: is.string(200),
        checklist: (value) => validChecklist(value) && value.length > 0,
        policyVersionId: is.uuid,
      },
    }),
  CostEstimatePartsSnapshot: define<CostEstimatePartsSnapshotV1>({
    type: 'CostEstimatePartsSnapshot',
    version: 1,
    aggregateType: 'ServiceRequest',
    producer: 'service-request-service',
    fields: {
      serviceRequestId: is.uuid,
      estimateId: is.uuid,
      estimateRevision: (v) => Number.isSafeInteger(v) && Number(v) > 0,
      sourceVersion: (v) =>
        Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 2147483647,
      status: is.oneOf(['APPROVED', 'WITHDRAWN']),
      currency: is.oneOf(['VND']),
      lines: validEstimatePartLines,
    },
  }),
  WarehouseSupportChanged: define<{
    branchId: string | null;
    recipientId: string;
    documentId: string;
    transferNo: string;
    action: string;
    warehouseName: string;
    partSku: string | null;
  }>({
    type: 'WarehouseSupportChanged',
    version: 1,
    aggregateType: 'WarehouseSupportDocument',
    producer: 'inventory-service',
    fields: {
      branchId: is.nullable(is.uuid),
      recipientId: is.uuid,
      documentId: is.uuid,
      transferNo: is.string(40),
      action: (v) => typeof v === 'string' && ['request', 'approve', 'reject', 'cancel', 'ship', 'receive'].includes(v),
      warehouseName: is.string(200),
      partSku: is.nullable(is.string(100)),
    },
  }),
  RestockChanged: define<{
    warehouseId: string; code: string; action: string; recipientId: string | null;
  }>({
    type: 'RestockChanged', version: 1, aggregateType: 'RestockRequest', producer: 'inventory-service',
    fields: {
      warehouseId: is.uuid, code: is.string(40), recipientId: is.nullable(is.uuid),
      action: (v) => typeof v === 'string' && ['SUBMITTED','WAITING','RETURNED','REJECTED','DISCREPANCY'].includes(v),
    },
  }),
  LowStockDetected: define<LowStockDetectedV1>({
    type: 'LowStockDetected',
    version: 1,
    aggregateType: 'Stock',
    producer: 'inventory-service',
    fields: {
      branchId: (value) => value === undefined || is.nullable(is.uuid)(value),
      stockId: is.uuid,
      partId: is.uuid,
      partSku: is.string(100),
      warehouseId: is.uuid,
      quantity: is.decimal,
      minQuantity: is.decimal,
    },
  }),
  ModelCatalogueImported: define<{ batchId: string; modelCount: number }>({
    type: 'ModelCatalogueImported',
    version: 1,
    aggregateType: 'ModelCatalogueImport',
    producer: 'asset-service',
    fields: {
      batchId: is.uuid,
      modelCount: (value) =>
        Number.isInteger(value) && Number(value) > 0 && Number(value) <= 2000,
    },
  }),
  SellerEquipmentHandoverCompleted: define<{
    registrationId: string;
    equipmentId: string;
    assetCode: string;
    customerId: string;
    customerSiteId: string;
    effectiveDate: string;
    commitmentVersion: number;
    handoverStatus: 'COMPLETED';
    snapshot: Record<string, unknown>;
  }>({
    type: 'SellerEquipmentHandoverCompleted',
    version: 1,
    aggregateType: 'EquipmentRegistration',
    producer: 'asset-service',
    fields: {
      registrationId: is.uuid,
      equipmentId: is.uuid,
      assetCode: is.string(100),
      customerId: is.uuid,
      customerSiteId: is.uuid,
      effectiveDate: is.isoDate,
      commitmentVersion: (value) =>
        Number.isInteger(value) && Number(value) > 0,
      handoverStatus: is.oneOf(['COMPLETED']),
      snapshot: (value) =>
        !!value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        (value as Record<string, unknown>).schema === 'seller-intake.v1',
    },
  }),
} as const;

export type EventName = keyof typeof Events;

export const ALL_EVENTS: readonly EventDefinition[] = Object.values(Events);

export function findEventDefinition(
  type: string,
  version: number,
): EventDefinition | undefined {
  return ALL_EVENTS.find(
    (definition) => definition.type === type && definition.version === version,
  );
}

export function payloadProblems(
  definition: EventDefinition,
  payload: unknown,
): string[] {
  return shapeProblems(payload, definition.fields);
}

/** Topic exchange every service publishes to. */
export const EVENTS_EXCHANGE = 'pbl6.events';

/** `TenantCreated.v1` — consumers bind exactly the versions they understand. */
export function routingKey(
  definition: Pick<EventDefinition, 'type' | 'version'>,
): string {
  return `${definition.type}.v${definition.version}`;
}
