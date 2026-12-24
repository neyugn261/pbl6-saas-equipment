import type { EquipmentRecord, RequestDetail } from '../../../types/domain';
import type { EstimateLine } from '../../inventory/estimate-part-lines';

export type WarrantyLookup = {
  result: 'IN_WARRANTY' | 'OUT_OF_WARRANTY' | 'NO_WARRANTY';
  date: string;
  endDate: string | null;
  policySnapshot?: Record<string, unknown> | null;
};
export type ManagerEstimate = {
  id: string; revisionNo: number; status: string; currency: string;
  totalAmount: string; validUntil?: string | null; notes?: string | null;
  items: EstimateLine[];
};
export type ManagerRequest = Omit<RequestDetail, 'warrantyCheck' | 'appliedWarrantyPolicy'> & {
  onsite?: boolean;
  warrantyCheck: (NonNullable<RequestDetail['warrantyCheck']> & {
    warrantyEndDate?: string | null; checkedAt?: string | null;
  }) | null;
  appliedWarrantyPolicy?: Record<string, unknown> | null;
  activeWorkOrderId?: string | null;
  liveEstimate?: ManagerEstimate | null;
  nextAction?: string;
  confirmation?: { recordedAt: string; kind: string } | null;
};
export type ManagerOrder = {
  id: string; workOrderNo: string; type: string; status: string;
  branchId?: string | null; title?: string; description?: string | null;
  currentTechnicianId?: string | null; currentTechnicianName?: string | null;
  currentTechnicianEmployeeCode?: string | null;
  scheduledStart?: string | null; scheduledEnd?: string | null;
  completedAt?: string | null; serviceReportId?: string | null;
  allowedActions: string[];
};
export type ManagerEquipment = EquipmentRecord;
export const activeOrderStatuses = 'CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD';
export function isServiceManager(profile: { userType: string; roles: readonly string[] } | null | undefined) {
  return profile?.userType === 'TENANT_STAFF' && profile.roles.includes('SERVICE_MANAGER');
}
