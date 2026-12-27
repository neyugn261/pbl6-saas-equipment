import { maintenanceLabel } from "./maintenance-label";
import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  PackageCheck,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api } from "../../api/client";
import { useSession } from "../../auth/session";
import {
  useDirectory,
  type DirectoryRow,
} from "../../routes/registration-data";
import type {
  CustomerRecord,
  EquipmentListSummary,
  EquipmentRecord,
  Page,
} from "../../types/domain";
import EquipmentBatchUpdatePanel from "./EquipmentBatchUpdatePanel";
import EquipmentAdvancedFilters from "./EquipmentAdvancedFilters";
import { SiteEquipment } from "../../routes/SiteIssues";
import EquipmentGridRow from "./EquipmentGridRow";
import MaintenanceAdjustmentButton from "../workspace/MaintenanceAdjustmentButton";
import {
  deliveryMethodLabels,
  emptyEquipmentFilters,
  equipmentColumns,
  equipmentExportColumns,
  equipmentFilters,
  equipmentViewParams,
  registrationLabels,
  scopeEquipmentFilters,
  sellerHandoverLabels,
  equipmentCatalogueOptions,
  equipmentServiceStatusLabels,
  type EquipmentFilterModel,
  type EquipmentFilters,
} from "./list-view";
import { downloadBlob, makeCsv, makeXlsx } from "./spreadsheet";
import "./equipment-directory.css";

const operationLabels: Record<string, string> = {
  OPERATIONAL: "Bình thường",
  DEGRADED: "Hạn chế",
  NOT_OPERATIONAL: "Không vận hành",
  UNKNOWN: "Chưa ghi nhận",
};

export default function EquipmentDirectory({
  customer,
  site,
  revision = 0,
  embeddedView,
}: {
  customer?: Pick<DirectoryRow, "id" | "name" | "code">;
  site?: Pick<DirectoryRow, "id" | "name">;
  revision?: number;
  embeddedView?: {
    params: URLSearchParams;
    onChange: (params: URLSearchParams) => void;
  };
}) {
  const { profile } = useSession();
  const siteManager = !!profile?.roles.includes("CUSTOMER_SITE_MANAGER");
  const [routeParams, setRouteParams] = useSearchParams();
  const [panelParams, setPanelParams] = useState(() => new URLSearchParams());
  const embedded = Boolean(customer || site);
  const viewParams = embedded
    ? (embeddedView?.params ?? panelParams)
    : routeParams;
  const setViewParams = embedded
    ? (embeddedView?.onChange ?? setPanelParams)
    : setRouteParams;
  const filterTitleId = useId();
  const viewKey = viewParams.toString();
  const canManage = profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const canFilterOrganization = !embedded && profile?.userType !== "CUSTOMER";
  const canBulkUpdate = canManage && !embedded;
  const search = viewParams.get("q") || "";
  const requestedPage = Number(viewParams.get("page"));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const filters = scopeEquipmentFilters(
    equipmentFilters(viewParams),
    profile,
    customer?.id,
    site?.id,
  );
  const [queryState, setQueryState] = useState({ key: viewKey, value: search });
  const query = queryState.key === viewKey ? queryState.value : search;
  const setQuery = (value: string) => setQueryState({ key: viewKey, value });
  const setPage = (value: number) =>
    setViewParams(equipmentViewParams(filters, search, value));
  const receiptDialog = useRef<HTMLDialogElement>(null);
  const receiptLock = useRef(false);
  const receiptTitle = useId();
  const [receipt, setReceipt] = useState<EquipmentRecord | null>(null);
  const [receiving, setReceiving] = useState(false);
  const [receiptError, setReceiptError] = useState("");
  const [receiptNotice, setReceiptNotice] = useState("");
  const canReceive =
    profile?.userType === "CUSTOMER" &&
    (profile.roles.includes("CUSTOMER_ADMIN") ||
      profile.roles.includes("CUSTOMER_SITE_MANAGER"));
  useEffect(() => {
    if (receipt && canReceive) receiptDialog.current?.showModal();
  }, [receipt, canReceive]);

  async function receive() {
    if (!canReceive || !receipt?.pendingReceipt || receiptLock.current) return;
    receiptLock.current = true;
    setReceiving(true);
    setReceiptError("");
    try {
      await api.assetM2("/equipment/" + receipt.id + "/confirm-receipt", {
        method: "POST",
      });
      setReceiptNotice("Đã nhận thiết bị " + receipt.assetCode + ".");
      receiptDialog.current?.close();
      setReceipt(null);
      setSelected((current) => {
        const next = { ...current };
        delete next[receipt.id];
        return next;
      });
      setEquipmentRevision((v) => v + 1);
    } catch (error) {
      setReceiptError(
        error instanceof Error ? error.message : "Chưa xác nhận được thiết bị.",
      );
    } finally {
      receiptLock.current = false;
      setReceiving(false);
    }
  }
  const [siteAction, setSiteAction] = useState<{
    id: string;
    action: "move" | "report";
  } | null>(null);
  const [equipmentRevision, setEquipmentRevision] = useState(0);
  const [draftState, setDraftState] = useState({
    key: viewKey,
    value: filters,
  });
  const draftFilters = scopeEquipmentFilters(
    draftState.key === viewKey ? draftState.value : filters,
    profile,
    customer?.id,
    site?.id,
  );
  const setDraftFilters = (value: EquipmentFilters) =>
    setDraftState({ key: viewKey, value });
  const selectionScope = equipmentViewParams(filters, search).toString();
  const [columnsOpen, setColumnsOpen] = useState(false);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);
  const visibleColumns = equipmentColumns
    .filter(
      (column) =>
        !hiddenColumns.includes(column.key) &&
        (profile?.userType !== "CUSTOMER" || column.key !== "branches"),
    )
    .map((column) => column.key);
  type Selection = Record<string, EquipmentRecord>;
  const [selectionState, setSelectionState] = useState<{
    scope: string;
    items: Selection;
  }>({ scope: selectionScope, items: {} });
  const selected =
    selectionState.scope === selectionScope ? selectionState.items : {};
  const setSelected = (
    value: Selection | ((current: Selection) => Selection),
  ) =>
    setSelectionState((current) => ({
      scope: selectionScope,
      items:
        typeof value === "function"
          ? value(current.scope === selectionScope ? current.items : {})
          : value,
    }));
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState("");
  const [exportError, setExportError] = useState("");
  const [exportPreset, setExportPreset] = useState("view");
  const [showBulkUpdate, setShowBulkUpdate] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const appliedCustomer = useDirectory<CustomerRecord>(
    "organization",
    canFilterOrganization && filters.customerId
      ? `/customers/${filters.customerId}`
      : null,
  );
  const sites = useDirectory<DirectoryRow[]>(
    "organization",
    !site && filters.customerId && filters.siteId
      ? `/customers/${filters.customerId}/sites`
      : null,
  );
  const appliedLocations = useDirectory<DirectoryRow[]>(
    "organization",
    filters.siteId ? `/sites/${filters.siteId}/locations` : null,
    revision,
  );
  const optionParams = new URLSearchParams();
  if (draftFilters.customerId)
    optionParams.set("customerId", draftFilters.customerId);
  if (draftFilters.siteId) optionParams.set("siteId", draftFilters.siteId);
  const catalogue = useDirectory<{ models: EquipmentFilterModel[] }>(
    "assetM2",
    `/equipment/filter-options?${optionParams}`,
    revision + equipmentRevision,
  );
  const catalogueOptions = equipmentCatalogueOptions(
    catalogue.value?.models ?? [],
    draftFilters,
  );
  const allModels = catalogue.value?.models ?? [];
  const params = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (search) params.set("q", search);
  Object.entries(filters).forEach(([key, value]) => {
    if (
      value &&
      (canManage ||
        ![
          "registrationStatus",
          "deliveryMethod",
          "sellerHandoverStatus",
        ].includes(key))
    )
      params.set(key, value);
  });
  if (filters.customerId) params.set("customerId", filters.customerId);
  if (filters.siteId) params.set("siteId", filters.siteId);
  if (filters.locationId) params.set("locationId", filters.locationId);
  const data = useDirectory<
    Page<EquipmentRecord> & { summary?: EquipmentListSummary }
  >("assetM2", `/equipment?${params.toString()}`, revision + equipmentRevision);
  const summary = data.value?.summary;
  const scrollKey = `pbl6.registration.list-scroll.${profile?.tenantId}.${profile?.id}.${viewKey}`;
  const rememberScroll = () => {
    try {
      sessionStorage.setItem(scrollKey, String(window.scrollY));
    } catch {
      /* Browsing remains available without storage. */
    }
  };
  useEffect(() => {
    if (embedded || data.loading) return;
    let top = 0;
    try {
      top = Number(sessionStorage.getItem(scrollKey)) || 0;
    } catch {
      /* Keep the default position. */
    }
    const frame = window.requestAnimationFrame(() =>
      window.scrollTo({ top, behavior: "instant" }),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [embedded, data.loading, scrollKey]);
  const statusLabels = equipmentServiceStatusLabels;
  const warrantyLabels: Record<string, string> = {
    IN_WARRANTY: "Còn hiệu lực hôm nay",
    OUT_OF_WARRANTY: "Đã hết hạn",
    NO_WARRANTY: "Không có hiệu lực hôm nay",
  };
  const activeFilterKeys = [
    ["pendingReceipt"],
    ["batchCode"],
    ["manufacturerId"],
    ["categoryId"],
    ["modelId"],
    ["q"],
    ["status"],
    ["operationalStatus"],
    ["warranty"],
    ["registrationStatus"],
    ["deliveryMethod"],
    ["sellerHandoverStatus"],
    ["customerId"],
    ["siteId"],
    ["locationId"],
    ["installationDateMissing"],
    ["installationDateMissing"],
    ["handoverFrom", "handoverTo"],
    ["purchaseFrom", "purchaseTo"],
    ["installationFrom", "installationTo"],
    ["soldBranchId"],
    ["serviceBranchId"],
    ["warrantyEndFrom", "warrantyEndTo"],
  ];
  const activeFilterItems = [
    filters.pendingReceipt ? "Chờ nhận thiết bị" : "",
    filters.batchCode ? `Lô: ${filters.batchCode}` : "",
    filters.manufacturerId
      ? `Hãng: ${allModels.find((row) => row.manufacturerId === filters.manufacturerId)?.manufacturer ?? "đã chọn"}`
      : "",
    filters.categoryId
      ? `Loại: ${allModels.find((row) => row.categoryId === filters.categoryId)?.category ?? "đã chọn"}`
      : "",
    filters.modelId
      ? `Model: ${allModels.find((row) => row.id === filters.modelId)?.modelCode ?? "đã chọn"}`
      : "",
    search ? `Tìm: ${search}` : "",
    filters.status ? `Trạng thái: ${statusLabels[filters.status]}` : "",
    filters.operationalStatus
      ? `Vận hành: ${operationLabels[filters.operationalStatus]}`
      : "",
    filters.warranty ? `Bảo hành: ${warrantyLabels[filters.warranty]}` : "",
    filters.registrationStatus && canManage
      ? `Hồ sơ: ${registrationLabels[filters.registrationStatus]}`
      : "",
    filters.deliveryMethod && canManage
      ? `Hình thức giao: ${deliveryMethodLabels[filters.deliveryMethod]}`
      : "",
    filters.sellerHandoverStatus && canManage
      ? sellerHandoverLabels[filters.sellerHandoverStatus]
      : "",
    canFilterOrganization && filters.customerId
      ? `Khách: ${appliedCustomer.value?.name ?? "đã chọn"}`
      : "",
    !site && filters.siteId
      ? `Cơ sở: ${(sites.value ?? []).find((row) => row.id === filters.siteId)?.name ?? "đã chọn"}`
      : "",
    filters.locationId
      ? `Vị trí: ${(appliedLocations.value ?? []).find((row) => row.id === filters.locationId)?.name ?? "đã chọn"}`
      : "",
    filters.installationDateMissing === "YES" ? "Ngày lắp chưa ghi nhận" : "",
    filters.installationDateMissing === "NO" ? "Đã ghi nhận ngày lắp" : "",
    filters.handoverFrom || filters.handoverTo
      ? `Bàn giao: ${filters.handoverFrom || "…"} – ${filters.handoverTo || "…"}`
      : "",
    filters.purchaseFrom || filters.purchaseTo
      ? `Ngày mua: ${filters.purchaseFrom || "…"} – ${filters.purchaseTo || "…"}`
      : "",
    filters.installationFrom || filters.installationTo
      ? `Lắp đặt: ${filters.installationFrom || "…"} – ${filters.installationTo || "…"}`
      : "",
    filters.soldBranchId ? "Chi nhánh bán đã chọn" : "",
    filters.serviceBranchId ? "Chi nhánh chỉ định riêng đã chọn" : "",
    filters.warrantyEndFrom || filters.warrantyEndTo
      ? `Hết bảo hành: ${filters.warrantyEndFrom || "…"} – ${filters.warrantyEndTo || "…"}`
      : "",
  ]
    .map((label, index) => ({ label, keys: activeFilterKeys[index] }))
    .filter((item) => item.label);
  const activeFilters = activeFilterItems.map((item) => item.label);
  const advancedFilterItems = activeFilterItems.filter(
    ({ keys: [key] }) =>
      ![
        "q",
        "status",
        "operationalStatus",
        "warranty",
        "pendingReceipt",
        "batchCode",
        "manufacturerId",
        "categoryId",
        "modelId",
      ].includes(key),
  );
  const applyFilters = (next: EquipmentFilters) => {
    setViewParams(
      equipmentViewParams(
        scopeEquipmentFilters(next, profile, customer?.id, site?.id),
        query,
      ),
    );
    setSelected({});
    setShowAdvanced(false);
  };
  const clearFilter = (keys: string[]) => {
    const next = { ...filters };
    keys.forEach((key) => {
      if (key in next) next[key as keyof EquipmentFilters] = "";
    });
    if (keys.includes("customerId")) {
      next.siteId = "";
      next.locationId = "";
    }
    if (keys.includes("siteId")) next.locationId = "";
    if (keys.includes("manufacturerId")) {
      next.categoryId = "";
      next.modelId = "";
    }
    if (keys.includes("categoryId")) next.modelId = "";
    setViewParams(equipmentViewParams(next, keys.includes("q") ? "" : search));
    setSelected({});
  };
  const clearFilters = () => {
    setQuery("");
    setDraftFilters(emptyEquipmentFilters);
    setViewParams(new URLSearchParams());
    setSelected({});
  };
  const updateHeaders = [
    "equipmentId",
    "updatedAt",
    "assetCode",
    "serialNumber",
    "customerSiteId",
    "locationId",
    "purchaseDate",
    "handoverDate",
    "installationDate",
  ];
  const exportHeaders =
    exportPreset === "update"
      ? updateHeaders
      : equipmentExportColumns(visibleColumns);
  const exportRows = async (onlySelected: boolean, format: "csv" | "xlsx") => {
    setExporting(true);
    setExportError("");
    try {
      let all: EquipmentRecord[] = [];
      let total = data.value?.total ?? 0;
      let expectedTotal: number | undefined;
      const seen = new Set<string>();
      const exportedAt = new Date().toISOString();
      for (
        let currentPage = 1;
        currentPage <= Math.max(1, Math.ceil(total / 100));
        currentPage++
      ) {
        const query = new URLSearchParams(params);
        query.set("page", String(currentPage));
        query.set("pageSize", "100");
        const result = await api.assetM2<
          Page<EquipmentRecord> & { summary?: EquipmentListSummary }
        >(`/equipment?${query.toString()}`);
        if (expectedTotal !== undefined && result.total !== expectedTotal)
          throw new Error(
            "Số lượng thiết bị thay đổi trong lúc xuất. Vui lòng tải lại và xuất lại.",
          );
        expectedTotal = result.total;
        for (const item of result.items) {
          if (seen.has(item.id))
            throw new Error(
              "Danh sách thay đổi giữa các trang. Vui lòng xuất lại để tránh trùng dòng.",
            );
          seen.add(item.id);
        }
        all = all.concat(result.items);
        total = result.total;
        setExportProgress(
          Math.min(all.length, total).toLocaleString("vi-VN") +
            " / " +
            total.toLocaleString("vi-VN"),
        );
        if (all.length >= total || result.items.length === 0) break;
      }
      if (onlySelected) {
        const ids = new Set(Object.keys(selected));
        all = all.filter((row) => ids.has(row.id));
        if (all.length !== ids.size)
          throw new Error(
            "Một số dòng đã chọn không còn thuộc kết quả hiện tại. Vui lòng chọn lại trước khi xuất.",
          );
      }
      const rows = all.map((item) => ({
        soldBranchId: item.soldBranchId ?? "",
        soldBranch: item.soldBranchDisplay?.name ?? "",
        serviceBranchId: item.serviceBranchId ?? "",
        serviceBranch:
          item.serviceBranchDisplay?.name ?? "Theo địa điểm / chi nhánh bán",
        equipmentId: item.id,
        updatedAt: item.updatedAt ?? "",
        customerSiteId: item.customerSiteId ?? "",
        locationId: item.locationId ?? "",
        assetCode: item.assetCode,
        serialNumber: item.serialNumber,
        displayName: item.displayName ?? "",
        model: item.model?.name ?? "",
        modelCode: item.model?.modelCode ?? "",
        manufacturer: item.model?.manufacturer ?? "",
        category: item.model?.category ?? "",
        batchCode: item.batchCode ?? "",
        maintenanceStatus: item.maintenanceChoice?.status ?? "UNKNOWN",
        maintenancePackageCode: item.maintenanceChoice?.packageCode ?? "",
        maintenancePackageRevision:
          item.maintenanceChoice?.packageRevision ?? "",
        maintenancePackageName: maintenanceLabel(
          item.maintenanceChoice?.name ?? "",
        ),
        maintenanceFrequencyValue: item.maintenanceChoice?.frequencyValue ?? "",
        maintenanceFrequencyUnit: item.maintenanceChoice?.frequencyUnit ?? "",
        customer: item.customerDisplay?.name ?? "",
        customerCode: item.customerDisplay?.code ?? "",
        site: item.siteDisplay?.name ?? "",
        siteCode: item.siteDisplay?.code ?? "",
        siteAddress: item.siteDisplay?.address ?? "",
        location: item.locationDisplay?.name ?? "",
        locationCode: item.locationDisplay?.code ?? "",
        status: item.status,
        purchaseDate: item.purchaseDate ?? "",
        handoverDate: item.handoverDate ?? "",
        installationDate: item.installationDate ?? "",
        warranty: item.warranty?.result ?? "",
        warrantyEndDate: item.warranty?.endDate ?? "",
        exportedAt,
        appliedFilters: activeFilters.join(" | ") || "Không lọc",
      }));
      const scopeLabel = onlySelected ? "da-chon" : "ket-qua-loc";
      const date = new Date().toISOString().slice(0, 10);
      if (format === "xlsx")
        downloadBlob(
          new Blob([makeXlsx(exportHeaders, rows)], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          }),
          `thiet-bi-${scopeLabel}-${date}.xlsx`,
        );
      else
        downloadBlob(
          new Blob([makeCsv(exportHeaders, rows)], {
            type: "text/csv;charset=utf-8",
          }),
          `thiet-bi-${scopeLabel}-${date}.csv`,
        );
    } catch (cause) {
      setExportError(
        cause instanceof Error
          ? cause.message
          : "Không xuất được dữ liệu thiết bị.",
      );
    } finally {
      setExporting(false);
      setExportProgress("");
    }
  };
  const currentItems = data.value?.items ?? [];
  const pageSelected =
    currentItems.length > 0 && currentItems.every((item) => selected[item.id]);
  const togglePage = () =>
    setSelected((current) => {
      const next = { ...current };
      if (pageSelected) currentItems.forEach((item) => delete next[item.id]);
      else
        currentItems.forEach((item) => {
          next[item.id] = item;
        });
      return next;
    });
  return (
    <>
      {siteAction && (
        <SiteEquipment
          id={siteAction.id}
          popup={{
            action: siteAction.action,
            close: () => setSiteAction(null),
            done: (message) => {
              setSiteAction(null);
              setReceiptNotice(message);
              setEquipmentRevision((n) => n + 1);
            },
          }}
        />
      )}
      {canReceive && receipt && (
        <dialog
          ref={receiptDialog}
          className="equipment-receipt"
          aria-labelledby={receiptTitle}
          onCancel={(event) => {
            if (receiptLock.current) event.preventDefault();
          }}
          onClose={() => setReceipt(null)}
        >
          <header>
            <PackageCheck size={22} aria-hidden="true" />
            <h2 id={receiptTitle}>Xác nhận đã nhận thiết bị</h2>
            <button
              type="button"
              className="equipment-receipt-close"
              aria-label="Đóng"
              disabled={receiving}
              onClick={() => receiptDialog.current?.close()}
            >
              <X size={19} />
            </button>
          </header>
          <div className="equipment-receipt-body">
            <strong>
              {receipt.displayName || receipt.model?.name || receipt.assetCode}
            </strong>
            <dl>
              <div>
                <dt>Mã thiết bị</dt>
                <dd>{receipt.assetCode}</dd>
              </div>
              <div>
                <dt>Số sê-ri</dt>
                <dd>{receipt.serialNumber}</dd>
              </div>
              <div>
                <dt>Lô tiếp nhận</dt>
                <dd>{receipt.batchCode || "Chưa có thông tin"}</dd>
              </div>
              <div>
                <dt>Cơ sở</dt>
                <dd>{receipt.siteDisplay?.name || "Chưa có thông tin"}</dd>
              </div>
              {receipt.locationDisplay?.name && (
                <div>
                  <dt>Vị trí lắp đặt</dt>
                  <dd>{receipt.locationDisplay.name}</dd>
                </div>
              )}
            </dl>
            <p>
              Ngày xác nhận theo giờ Việt Nam sẽ là ngày bàn giao thực tế. Thiết
              bị sẽ được kích hoạt và bảo hành được tính theo cam kết của bên
              bán.
            </p>
            {receiptError && <p role="alert">{receiptError}</p>}
          </div>
          <footer>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={receiving}
              onClick={() => receiptDialog.current?.close()}
            >
              Quay lại
            </button>
            <button
              type="button"
              className="ws-button ws-button--primary"
              disabled={receiving}
              onClick={receive}
            >
              {receiving ? "Đang xác nhận…" : "Xác nhận đã nhận"}
            </button>
          </footer>
        </dialog>
      )}
      {canReceive && receiptNotice && (
        <p className="equipment-receipt-notice" role="status">
          {receiptNotice}
        </p>
      )}
      <div
        className="equipment-summary equipment-directory__summary"
        aria-label="Tổng quan kết quả đã lọc"
      >
        {[
          ["Thiết bị phù hợp", data.value?.total],
          ["Đã đưa vào dịch vụ", summary?.active],
          ["Đang có dịch vụ", summary?.inService],
          ["Chưa đưa vào dịch vụ", summary?.outOfService],
          ["Còn bảo hành", summary?.inWarranty],
          ["Chưa ghi nhận ngày lắp", summary?.withoutInstallationDate],
        ].map(([label, value]) => (
          <div className="equipment-summary__card" key={String(label)}>
            <span>{label}</span>
            <strong>
              {typeof value === "number" ? value.toLocaleString("vi-VN") : "—"}
            </strong>
            <small>Trong kết quả lọc</small>
          </div>
        ))}
      </div>
      <section
        className="m1-card equipment-filter-card"
        aria-labelledby={filterTitleId}
      >
        <div className="equipment-filter-heading">
          <h2 id={filterTitleId}>Tìm và lọc thiết bị</h2>
          {activeFilters.length > 0 && (
            <button
              type="button"
              className="equipment-reset-button"
              onClick={clearFilters}
            >
              <RotateCcw size={14} aria-hidden="true" /> Xóa điều kiện
            </button>
          )}
        </div>
        <form
          className="equipment-filter-grid equipment-filter-bar"
          onSubmit={(event) => {
            event.preventDefault();
            applyFilters(draftFilters);
          }}
        >
          <label>
            <span>Mã thiết bị, số sê-ri hoặc model</span>
            <span className="equipment-search-input">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                aria-label="Tìm mã thiết bị, serial hoặc model"
                placeholder="Nhập mã, số sê-ri hoặc model"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </span>
          </label>
          <label>
            <span>Trạng thái dịch vụ</span>
            <select
              value={draftFilters.status}
              onChange={(event) =>
                setDraftFilters({ ...draftFilters, status: event.target.value })
              }
            >
              <option value="">Tất cả</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {canReceive && (
            <label>
              <span>Trạng thái nhận máy</span>
              <select
                value={draftFilters.pendingReceipt}
                onChange={(event) =>
                  setDraftFilters({
                    ...draftFilters,
                    pendingReceipt: event.target.value,
                  })
                }
              >
                <option value="">Tất cả</option>
                <option value="true">Chờ nhận thiết bị</option>
              </select>
            </label>
          )}
          <label>
            <span>Mã lô tiếp nhận</span>
            <input
              aria-label="Lọc theo mã lô"
              maxLength={100}
              placeholder="Nhập đúng mã lô"
              value={draftFilters.batchCode}
              onChange={(event) =>
                setDraftFilters({
                  ...draftFilters,
                  batchCode: event.target.value,
                })
              }
            />
          </label>
          <label>
            <span>Hãng sản xuất</span>
            <select
              aria-label="Lọc theo hãng"
              value={draftFilters.manufacturerId}
              disabled={catalogue.loading || !!catalogue.error}
              onChange={(event) =>
                setDraftFilters({
                  ...draftFilters,
                  manufacturerId: event.target.value,
                  categoryId: "",
                  modelId: "",
                })
              }
            >
              <option value="">Tất cả hãng</option>
              {draftFilters.manufacturerId &&
                !catalogueOptions.manufacturers.some(
                  (row) => row.id === draftFilters.manufacturerId,
                ) && (
                  <option value={draftFilters.manufacturerId}>
                    Hãng đã chọn
                  </option>
                )}
              {catalogueOptions.manufacturers.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Loại thiết bị</span>
            <select
              aria-label="Lọc theo loại"
              value={draftFilters.categoryId}
              disabled={catalogue.loading || !!catalogue.error}
              onChange={(event) =>
                setDraftFilters({
                  ...draftFilters,
                  categoryId: event.target.value,
                  modelId: "",
                })
              }
            >
              <option value="">Tất cả loại</option>
              {draftFilters.categoryId &&
                !catalogueOptions.categories.some(
                  (row) => row.id === draftFilters.categoryId,
                ) && (
                  <option value={draftFilters.categoryId}>Loại đã chọn</option>
                )}
              {catalogueOptions.categories.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Model</span>
            <select
              aria-label="Lọc theo model"
              value={draftFilters.modelId}
              disabled={catalogue.loading || !!catalogue.error}
              onChange={(event) =>
                setDraftFilters({
                  ...draftFilters,
                  modelId: event.target.value,
                })
              }
            >
              <option value="">Tất cả model</option>
              {draftFilters.modelId &&
                !catalogueOptions.models.some(
                  (row) => row.id === draftFilters.modelId,
                ) && (
                  <option value={draftFilters.modelId}>Model đã chọn</option>
                )}
              {catalogueOptions.models.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.modelCode} · {row.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Bảo hành</span>
            <select
              value={draftFilters.warranty}
              onChange={(event) =>
                setDraftFilters({
                  ...draftFilters,
                  warranty: event.target.value,
                })
              }
            >
              <option value="">Tất cả</option>
              {Object.entries(warrantyLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {siteManager && (
            <label>
              <span>Tình trạng vận hành</span>
              <select
                value={draftFilters.operationalStatus}
                onChange={(event) =>
                  setDraftFilters({
                    ...draftFilters,
                    operationalStatus: event.target.value,
                  })
                }
              >
                <option value="">Tất cả</option>
                {Object.entries(operationLabels).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="equipment-filter-bar__actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              aria-haspopup="dialog"
              onClick={() => setShowAdvanced(true)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" /> Bộ lọc nâng cao
              {advancedFilterItems.length > 0 && (
                <span className="equipment-filter-count">
                  {advancedFilterItems.length}
                </span>
              )}
            </button>
            <button
              type="submit"
              className="m1-button"
              aria-label="Áp dụng bộ lọc"
            >
              Áp dụng
            </button>
          </div>
        </form>
        {catalogue.loading && (
          <small role="status">Đang tải hãng, loại và model…</small>
        )}
        {catalogue.error && (
          <small role="alert">
            Chưa tải được bộ lọc hãng, loại và model: {catalogue.error}
          </small>
        )}
        {advancedFilterItems.length > 0 && (
          <div className="equipment-active-filters" aria-live="polite">
            {advancedFilterItems.map((item) => (
              <button
                type="button"
                className="equipment-filter-chip"
                key={item.label}
                aria-label={`Bỏ điều kiện ${item.label}`}
                onClick={() => clearFilter(item.keys)}
              >
                {item.label} <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        )}
      </section>
      {showAdvanced && (
        <EquipmentAdvancedFilters
          initial={draftFilters}
          canFilterCustomer={canFilterOrganization}
          fixedSite={Boolean(site)}
          canFilterRegistration={Boolean(canManage)}
          onApply={applyFilters}
          close={() => setShowAdvanced(false)}
        />
      )}
      <section
        className="m1-card m1-table-card equipment-results-card"
        aria-label={customer ? "Thiết bị của khách hàng" : "Danh sách thiết bị"}
        aria-busy={data.loading}
      >
        <div className="equipment-results-heading">
          <div>
            <h2>
              {customer ? "Thiết bị của khách hàng" : "Danh sách thiết bị"}
            </h2>
            {data.value && (
              <p>
                {data.value.total} kết quả · sắp xếp theo thời gian tạo mới nhất
              </p>
            )}
          </div>
          <div className="equipment-export-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              aria-expanded={columnsOpen}
              aria-controls="equipment-column-options"
              onClick={() => setColumnsOpen((open) => !open)}
            >
              Cột hiển thị ({visibleColumns.length}){" "}
              <span aria-hidden="true">{columnsOpen ? "▴" : "▾"}</span>
            </button>
            <label>
              Nội dung xuất
              <select
                value={exportPreset}
                onChange={(event) => setExportPreset(event.target.value)}
              >
                <option value="view">Các cột đang hiển thị</option>
                {canBulkUpdate && (
                  <option value="update">Mẫu cập nhật thiết bị</option>
                )}
              </select>
            </label>
            {canBulkUpdate && (
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() => setShowBulkUpdate((value) => !value)}
              >
                {showBulkUpdate ? "Đóng cập nhật lô" : "Cập nhật lô"}
              </button>
            )}
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={exporting || !data.value?.total}
              onClick={() => void exportRows(false, "csv")}
            >
              {exporting
                ? "Đang xuất " + exportProgress + "…"
                : "Xuất tất cả đã lọc · CSV"}
            </button>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={exporting || !data.value?.total}
              onClick={() => void exportRows(false, "xlsx")}
            >
              {exporting ? "Đang xuất " + exportProgress + "…" : "XLSX"}
            </button>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={exporting || !Object.keys(selected).length}
              onClick={() => void exportRows(true, "csv")}
            >
              Xuất {Object.keys(selected).length} dòng đã chọn
            </button>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={exporting || !Object.keys(selected).length}
              onClick={() => void exportRows(true, "xlsx")}
            >
              XLSX đã chọn
            </button>
          </div>
        </div>
        <section
          id="equipment-column-options"
          className="equipment-column-picker"
          hidden={!columnsOpen}
          aria-label="Chọn cột hiển thị"
        >
          <div>
            {equipmentColumns
              .filter(
                (c) => profile?.userType !== "CUSTOMER" || c.key !== "branches",
              )
              .map((c) => (
                <label key={c.key}>
                  <input
                    type="checkbox"
                    checked={!hiddenColumns.includes(c.key)}
                    onChange={(e) =>
                      setHiddenColumns((old) =>
                        e.target.checked
                          ? old.filter((key) => key !== c.key)
                          : [...old, c.key],
                      )
                    }
                  />
                  {c.label}
                </label>
              ))}
          </div>
          <footer>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={!hiddenColumns.length}
              onClick={() => setHiddenColumns([])}
            >
              Hiện tất cả
            </button>
            <button
              type="button"
              className="ws-button"
              onClick={() => setColumnsOpen(false)}
            >
              Xong
            </button>
          </footer>
        </section>
        {exportError && (
          <p className="m1-error" role="alert">
            {exportError}
          </p>
        )}
        {showBulkUpdate && canBulkUpdate && (
          <EquipmentBatchUpdatePanel
            onClose={() => setShowBulkUpdate(false)}
            onUpdated={() => setEquipmentRevision((value) => value + 1)}
            onComplete={() => {
              setShowBulkUpdate(false);
              setSelected({});
              setPage(1);
              setEquipmentRevision((value) => value + 1);
            }}
          />
        )}
        {data.loading ? (
          <p className="equipment-empty-state" role="status">
            Đang tải thiết bị…
          </p>
        ) : data.error ? (
          <p className="m1-error" role="alert">
            {data.error}
          </p>
        ) : !data.value?.items.length ? (
          <div className="equipment-empty-state">
            <strong>Không tìm thấy thiết bị</strong>
            <span>
              Thử bỏ bớt điều kiện lọc hoặc kiểm tra mã/serial đã nhập.
            </span>
          </div>
        ) : (
          <>
            <div
              className="equipment-grid-scroll"
              role="region"
              aria-label="Bảng thiết bị, cuộn ngang để xem thêm cột"
              tabIndex={0}
              onClickCapture={embedded ? undefined : rememberScroll}
            >
              <table className="equipment-grid">
                <thead>
                  <tr>
                    <th>
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả thiết bị trang này"
                        checked={pageSelected}
                        onChange={togglePage}
                      />
                    </th>
                    <th className="equipment-grid__identity">Thiết bị</th>
                    {visibleColumns.map((key) => (
                      <th key={key}>
                        {
                          equipmentColumns.find((column) => column.key === key)
                            ?.label
                        }
                      </th>
                    ))}
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.value?.items.map((item) => (
                    <EquipmentGridRow
                      maintenanceAction={
                        canManage && (
                          <MaintenanceAdjustmentButton
                            equipmentId={item.id}
                            onSaved={() => setEquipmentRevision((v) => v + 1)}
                          />
                        )
                      }
                      receipt={
                        item.pendingReceipt &&
                        canReceive && (
                          <button
                            type="button"
                            className="ws-button"
                            aria-haspopup="dialog"
                            disabled={receiving}
                            onClick={() => {
                              setReceiptNotice("");
                              setReceiptError("");
                              setReceipt(item);
                            }}
                          >
                            Xác nhận đã nhận thiết bị
                          </button>
                        )
                      }
                      key={item.id}
                      item={item}
                      portal={profile?.userType === "CUSTOMER"}
                      siteManager={siteManager}
                      onSiteAction={
                        canReceive
                          ? (action) => {
                              setReceiptNotice("");
                              setSiteAction({ id: item.id, action });
                            }
                          : undefined
                      }
                      canManage={!!canManage}
                      columns={visibleColumns}
                      selected={!!selected[item.id]}
                      onSelect={(checked) =>
                        setSelected((current) => {
                          const next = { ...current };
                          if (checked) next[item.id] = item;
                          else delete next[item.id];
                          return next;
                        })
                      }
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <footer className="m1-table-pagination ws-pagination">
              <span>
                Hiển thị {(page - 1) * 20 + 1}–
                {Math.min(page * 20, data.value?.total ?? 0)} /{" "}
                {data.value?.total ?? 0}
              </span>
              <div>
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  disabled={page === 1}
                  onClick={() => setPage(page - 1)}
                >
                  Trước
                </button>
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  disabled={page * 20 >= (data.value?.total ?? 0)}
                  onClick={() => setPage(page + 1)}
                >
                  Sau
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
    </>
  );
}
