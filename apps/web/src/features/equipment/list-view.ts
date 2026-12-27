export const emptyEquipmentFilters = {
  warrantyEndFrom: "",
  warrantyEndTo: "",
  soldBranchId: "",
  serviceBranchId: "",
  batchCode: "",
  manufacturerId: "",
  categoryId: "",
  modelId: "",
  status: "",
  warranty: "",
  registrationStatus: "",
  deliveryMethod: "",
  sellerHandoverStatus: "",
  customerId: "",
  siteId: "",
  locationId: "",
  installationDateMissing: "",
  purchaseFrom: "",
  purchaseTo: "",
  handoverFrom: "",
  handoverTo: "",
  installationFrom: "",
  installationTo: "",
};
export type EquipmentFilters = typeof emptyEquipmentFilters;
export type EquipmentFilterModel = {
  id: string;
  name: string;
  modelCode: string;
  manufacturerId: string | null;
  manufacturer: string;
  categoryId: string | null;
  category: string | null;
};
export function equipmentCatalogueOptions(
  models: EquipmentFilterModel[],
  filters: EquipmentFilters,
) {
  const manufacturers = [
    ...new Map(
      models
        .filter((row) => row.manufacturerId)
        .map((row) => [
          row.manufacturerId!,
          { id: row.manufacturerId!, name: row.manufacturer },
        ]),
    ).values(),
  ];
  const byManufacturer = models.filter(
    (row) =>
      !filters.manufacturerId || row.manufacturerId === filters.manufacturerId,
  );
  const categories = [
    ...new Map(
      byManufacturer
        .filter((row) => row.categoryId)
        .map((row) => [
          row.categoryId!,
          { id: row.categoryId!, name: row.category! },
        ]),
    ).values(),
  ];
  return {
    manufacturers: manufacturers.sort((a, b) =>
      a.name.localeCompare(b.name, "vi"),
    ),
    categories: categories.sort((a, b) => a.name.localeCompare(b.name, "vi")),
    models: byManufacturer.filter(
      (row) => !filters.categoryId || row.categoryId === filters.categoryId,
    ),
  };
}
export const equipmentServiceStatusLabels: Record<string, string> = {
  ACTIVE: "Đã đưa vào dịch vụ",
  IN_SERVICE: "Đang có hoạt động dịch vụ",
  OUT_OF_SERVICE: "Chưa đưa vào dịch vụ",
  RETIRED: "Đã ngừng sử dụng",
};
export const registrationLabels: Record<string, string> = {
  NOT_RECORDED: "Chưa ghi nhận",
  DRAFT: "Chưa hoàn tất",
  PENDING_MAINTENANCE: "Chờ bảo trì",
  PENDING_CUSTOMER_CONFIRMATION: "Chờ khách xác nhận",
  COMPLETED: "Đã hoàn tất",
};
export const deliveryMethodLabels: Record<string, string> = {
  STORE: "Tại nơi bán",
  CUSTOMER_SITE: "Tại cơ sở khách hàng",
};
export const sellerHandoverLabels: Record<string, string> = {
  DELIVERED: "Đã giao theo bên bán",
  PENDING: "Chờ bên bán giao",
};
export function scopeEquipmentFilters(
  filters: EquipmentFilters,
  profile?: { userType: string; customerId?: string | null } | null,
  customerId?: string,
  siteId?: string,
): EquipmentFilters {
  if (siteId && filters.siteId !== siteId)
    filters = { ...filters, siteId, locationId: "" };
  if (profile?.userType === "CUSTOMER") {
    return {
      ...filters,
      customerId: profile.customerId || "",
      soldBranchId: "",
      serviceBranchId: "",
      registrationStatus: "",
      deliveryMethod: "",
      sellerHandoverStatus: "",
    };
  }
  return customerId ? { ...filters, customerId } : filters;
}
export function equipmentFilters(params: URLSearchParams): EquipmentFilters {
  return Object.fromEntries(
    Object.keys(emptyEquipmentFilters).map((key) => [
      key,
      params.get(key) || "",
    ]),
  ) as EquipmentFilters;
}
export function equipmentViewParams(
  filters: EquipmentFilters,
  q: string,
  page = 1,
) {
  const params = new URLSearchParams();
  if (q.trim()) params.set("q", q.trim());
  Object.entries(filters).forEach(([key, value]) => {
    const normalized =
      key === "batchCode" ? value.trim().normalize("NFC").toUpperCase() : value;
    if (normalized) params.set(key, normalized);
  });
  if (page > 1) params.set("page", String(page));
  return params;
}
export const equipmentColumns = [
  { key: "branches", label: "Chi nhánh bán / phục vụ" },
  { key: "dates", label: "Mua / lắp đặt" },
  { key: "batch", label: "Lô tiếp nhận" },
  { key: "context", label: "Khách hàng / vị trí" },
  { key: "serial", label: "Số sê-ri" },
  { key: "handover", label: "Ngày bàn giao" },
  { key: "warranty", label: "Hiệu lực bảo hành" },
  { key: "maintenance", label: "Gói bảo trì đã chọn" },
  { key: "status", label: "Trạng thái" },
] as const;

export function moveEquipmentColumn(
  columns: string[],
  key: string,
  direction: -1 | 1,
) {
  const current = columns.indexOf(key),
    target = current + direction;
  if (current < 0 || target < 0 || target >= columns.length) return columns;
  const next = [...columns];
  [next[current], next[target]] = [next[target], next[current]];
  return next;
}

export function equipmentExportColumns(columns: string[]) {
  const fields: Record<string, string[]> = {
    branches: [
      "soldBranchId",
      "soldBranch",
      "serviceBranchId",
      "serviceBranch",
    ],
    batch: ["batchCode"],
    handover: ["handoverDate"],
    maintenance: [
      "maintenanceStatus",
      "maintenancePackageCode",
      "maintenancePackageRevision",
      "maintenancePackageName",
      "maintenanceFrequencyValue",
      "maintenanceFrequencyUnit",
    ],
    serial: ["serialNumber"],
    context: [
      "customer",
      "customerCode",
      "site",
      "siteCode",
      "siteAddress",
      "location",
      "locationCode",
    ],
    status: ["status"],
    dates: ["purchaseDate", "handoverDate", "installationDate"],
    warranty: ["warranty", "warrantyEndDate"],
  };
  return [
    "equipmentId",
    "updatedAt",
    "assetCode",
    "displayName",
    "model",
    "modelCode",
    "manufacturer",
    "category",
    ...columns.flatMap((key) => fields[key] || []),
    "exportedAt",
    "appliedFilters",
  ];
}
