// Only change the display of legacy seed labels. Signed terms and IDs stay intact.
export function maintenanceLabel(name: string) {
  return name
    .replace(/(gói\s+\d+\s+tháng\s*\/\s*lần)\s*\(giả lập\)/giu, "$1")
    .replace(/gói demo lịch bảo trì (\d+) tháng/giu, "gói bảo trì $1 tháng");
}
