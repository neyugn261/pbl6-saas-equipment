export type Role =
  | "PLATFORM_ADMIN"
  | "TENANT_ADMIN"
  | "SERVICE_MANAGER"
  | "DISPATCHER"
  | "TECHNICIAN"
  | "INVENTORY_STAFF"
  | "CUSTOMER_ADMIN"
  | "CUSTOMER_SITE_MANAGER"
  | "CUSTOMER_USER";
export type EquipmentStatus =
  "ACTIVE" | "IN_SERVICE" | "OUT_OF_SERVICE" | "RETIRED";
export type RequestStatus =
  | "NEW"
  | "REVIEWING"
  | "AWAITING_INFO"
  | "AWAITING_CUSTOMER_APPROVAL"
  | "ACCEPTED"
  | "PROCESSING"
  | "RESOLVED"
  | "CLOSED"
  | "REJECTED"
  | "COST_REJECTED"
  | "CANCELLED";
export type Priority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

// Wire types from the M1 OpenAPI contracts.
export interface Page<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
export interface CustomerRecord {
  id: string;
  code: string;
  name: string;
  status: "ACTIVE" | "INACTIVE";
  email: string | null;
  phone: string | null;
  address: string | null;
}
export interface TenantRecord {
  id: string;
  code: string;
  name: string;
  status: "ACTIVE" | "SUSPENDED" | "DISABLED";
}
export interface EquipmentRecord {
  soldBranchId?: string | null;
  serviceBranchId?: string | null;
  soldBranchDisplay?: { name: string; code?: string } | null;
  serviceBranchDisplay?: { name: string; code?: string } | null;
  pendingReceipt?: boolean;
  batchCode?: string | null;
  maintenanceChoice?: {
    status: string;
    packageCode?: string;
    packageRevision?: string;
    name?: string;
    frequencyValue?: string;
    frequencyUnit?: string;
  };
  displayName?: string | null;
  registrationStatus?: string;
  registrationId?: string | null;
  sellerImport?: SellerImportSummary;
  id: string;
  modelId: string;
  customerId: string;
  customerSiteId: string;
  locationId?: string | null;
  assetCode: string;
  serialNumber: string;
  status: EquipmentStatus;
  purchaseDate?: string | null;
  handoverDate: string | null;
  installationDate?: string | null;
  updatedAt?: string;
  createdAt?: string;
  operationalStatus?:
    "UNKNOWN" | "OPERATIONAL" | "DEGRADED" | "NOT_OPERATIONAL";
  model?: {
    id?: string;
    manufacturer?: string;
    modelCode?: string;
    category?: string | null;
    name: string;
  };
  warranty?: {
    result: "IN_WARRANTY" | "OUT_OF_WARRANTY" | "NO_WARRANTY";
    endDate?: string | null;
  };
  customerDisplay?: { name: string; code?: string } | null;
  siteDisplay?: { name: string; code?: string; address?: string } | null;
  technicalSpecifications?: Record<string, unknown> | null;
  locationDisplay?: { name: string; code?: string } | null;
}
export type SellerImportSummary = {
  deliveryMethod?: "STORE" | "CUSTOMER_SITE" | null;
  handoverStatus?: "DELIVERED" | "PENDING";
  documentNo?: string;
  documentDate?: string;
  warrantyStatus: string;
  maintenanceStatus: string;
  maintenanceCount?: string;
  maintenanceDates?: string;
};
export interface EquipmentListSummary {
  active: number;
  inService: number;
  outOfService: number;
  retired: number;
  inWarranty: number;
  withoutInstallationDate: number;
}
export interface RequestRecord {
  id: string;
  requestNo: string;
  customerId: string;
  equipmentId: string;
  type: "WARRANTY" | "REPAIR" | "MAINTENANCE" | "INSPECTION";
  priority: Priority;
  title: string;
  description: string;
  status: RequestStatus;
  createdAt: string;
}
export interface RequestDetail extends RequestRecord {
  onsite?: boolean;
  branchId?: string | null;
  infoRequest?: {
    revision: string;
    responded: boolean;
    completedAt: string | null;
    items: { id: string; prompt: string; answer: string | null; photoIds?: string[] }[];
  } | null;
  resolutionChecklist?:
    { itemId: string; title: string; status: string }[] | null;
  assessmentRequired?: boolean;
  assessmentVersion?: number;
  coverageAssessment?: {
    decision: string;
    cause: string;
    reason: string;
  } | null;
  appliedWarrantyPolicy?: {
    terms: string;
    coveredCauses: string[];
    exclusions: { code: string; text: string }[];
  } | null;
  resolutionResult?: "RESOLVED" | "PARTIALLY_RESOLVED" | "UNRESOLVED" | null;
  resolutionSummary?: string | null;
  resolvedWorkOrderNo?: string | null;
  resolutionCompletedAt?: string | null;
  warrantyCheck: {
    result: "IN_WARRANTY" | "OUT_OF_WARRANTY" | "NO_WARRANTY";
  } | null;
  allowedActions: string[];
}
export interface RequestStatusChange {
  id: string;
  oldStatus: RequestStatus | null;
  newStatus: RequestStatus;
  reason: string | null;
  changedAt: string;
}
export interface RequestComment {
  id: string;
  authorUserId: string;
  visibility: "CUSTOMER" | "INTERNAL";
  content: string;
  createdAt: string;
}
