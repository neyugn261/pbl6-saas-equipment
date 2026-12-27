// Only change the display of legacy seed labels. Signed terms and IDs stay intact.
export function maintenanceLabel(name: string) {
  return name
    .replace(/(gói\s+\d+\s+tháng\s*\/\s*lần)\s*\(giả lập\)/giu, "$1")
    .replace(/gói demo lịch bảo trì (\d+) tháng/giu, "gói bảo trì $1 tháng");
}

export const maintenanceHistoryNames: Record<string, string> = {
  PLAN_CREATED: "Tạo kế hoạch bảo trì",
  PLAN_CREATED_AND_ACTIVATED: "Tạo và kích hoạt kế hoạch bảo trì",
  SCHEDULE_PREPARED: "Chuẩn bị lịch bảo trì (chờ bàn giao)",
  PLAN_ACTIVATED_ON_HANDOVER: "Kích hoạt kế hoạch sau khi bàn giao hoàn tất",
  PLAN_UPDATED: "Cập nhật kế hoạch",
  PLAN_STATUS_CHANGED: "Thay đổi trạng thái kế hoạch",
  PLAN_TERM_ENDED: "Hết thời hạn bảo trì",
  TASK_GENERATED: "Tạo công việc bảo trì",
  SCHEDULE_ADVANCED: "Chuyển kỳ bảo trì tiếp theo",
  WORK_ORDER_CREATED: "Tạo lệnh công việc",
  WORK_ORDER_COMPLETED: "Hoàn tất lệnh công việc",
  WORK_ORDER_CANCELLED: "Hủy lệnh công việc",
  REPLACEMENT_REQUESTED: "Yêu cầu lệnh thay thế",
  EQUIPMENT_SNAPSHOT_REFRESHED: "Cập nhật liên kết thiết bị",
  EQUIPMENT_SNAPSHOT_UPDATED: "Cập nhật thông tin thiết bị liên quan",
  INITIAL_SETUP_LINKED: "Liên kết kế hoạch khi thiết lập dịch vụ",
};
export const maintenanceHistoryChangeFields = new Set([
  "name",
  "description",
  "status",
  "frequencyValue",
  "frequencyUnit",
  "nextDueDate",
  "endDate",
  "termMode",
  "termYears",
  "anchorDate",
  "scheduledDate",
  "lastCompletedAt",
  "checklist",
  "fixedDates",
]);
