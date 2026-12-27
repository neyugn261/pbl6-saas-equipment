import { AdminDialog } from "./administration-ui";
import "./new-service-request.css";
import { roomPaths, type Room } from "./room-paths";
import {
  emptyEquipmentFilters,
  equipmentCatalogueOptions,
  type EquipmentFilterModel,
} from "../features/equipment/list-view";
import { reports, type Issue } from "./SiteIssues";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import { useSession, getSessionGeneration } from "../auth/session";
import { useDirectory } from "./registration-data";
import { rememberDemoRequest } from "./demo-request";
import { StatusBadge } from "../components/Badges";
import { RelatedName, PageHeading } from "../features/workspace/WorkspaceUI";
import { useFormDraft } from "../features/workspace/use-form-draft";
import type { Page, EquipmentRecord, RequestRecord } from "../types/domain";
// Read existing 12-hour drafts without sending any hidden fields.
const legacyDraftFields = {
  faultCode: "",
  observedAt: "",
  contactName: "",
  contactPhone: "",
  contactWindow: "",
  actualLocation: "",
};
const pageSize = 3;
const warrantyChoices = [
  { id: "IN_WARRANTY", name: "Còn bảo hành" },
  { id: "OUT_OF_WARRANTY", name: "Đã hết hạn" },
  { id: "NO_WARRANTY", name: "Không có bảo hành hiệu lực" },
];
type FilterKey =
  | "siteId"
  | "locationId"
  | "manufacturerId"
  | "categoryId"
  | "modelId"
  | "warranty";
type FilterField = {
  key: FilterKey;
  label: string;
  placeholder: string;
  choices: { id: string; name: string }[];
  disabled?: boolean;
};
type Popup = {
  equipmentId?: string;
  close: () => void;
  created: (id: string) => void;
};
function Frame({
  popup,
  busy,
  title,
  description,
  children,
}: {
  popup?: Popup;
  busy: boolean;
  title: string;
  description: string;
  children: ReactNode;
}) {
  if (popup)
    return (
      <AdminDialog
        className="support-dialog"
        title={title}
        close={popup.close}
        busy={busy}
      >
        <div className="ws-page support-request">{children}</div>
      </AdminDialog>
    );
  return (
    <div className="ws-page support-request">
      <PageHeading title={title} description={description} />
      {children}
    </div>
  );
}
function Problem({ error }: { error: unknown }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => ref.current?.focus(), [error]);
  return (
    <p ref={ref} tabIndex={-1} className="m1-error" role="alert">
      {error instanceof Error ? error.message : "Chưa thể hoàn tất thao tác."}
    </p>
  );
}
export default function NewRequestPage() {
  const [params] = useSearchParams();
  const issueId = params.get("issueReportId");
  const issue = useDirectory<Issue>(
    "requestsLive",
    issueId ? reports + "/" + issueId : null,
  );
  if (issueId && !issue.value)
    return <p role="status">{issue.error || "Đang tải báo lỗi…"}</p>;
  if (issue.value && !["PENDING", "SITE_PENDING"].includes(issue.value.displayStatus))
    return (
      <Link to={"/portal/issues?id=" + issueId}>
        Báo lỗi đã được xử lý. Xem kết quả
      </Link>
    );
  return <RequestForm key={issueId || "new"} issue={issue.value} />;
}
export function RequestForm({
  issue = null,
  popup,
}: {
  issue?: Issue | null;
  popup?: Popup;
}) {
  const { profile } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const siteId = profile?.customerSiteId || new URLSearchParams(location.search).get("siteId");
  const requestedEquipmentId =
    issue?.equipmentId ??
    (popup
      ? popup.equipmentId
      : new URLSearchParams(location.search).get("equipmentId"));
  const [requestDraft, setRequestDraft, draftStatus] = useFormDraft(
    issue
      ? "issue:" + issue.id
      : `request:new:${requestedEquipmentId ?? siteId ?? "choose"}`,
    {
      equipmentId: requestedEquipmentId ?? "",
      type: "REPAIR",
      priority: "NORMAL",
      title: issue?.title ?? "",
      description: issue?.description ?? "",
      ...legacyDraftFields,
      submissionPending: false,
    },
  );
  const { equipmentId, priority, title } = requestDraft;
  // A restored draft can still contain WARRANTY or INSPECTION.
  const type = requestDraft.type === "MAINTENANCE" ? "MAINTENANCE" : "REPAIR";
  const description = [
    requestDraft.description,
    requestDraft.faultCode && `Mã lỗi: ${requestDraft.faultCode}`,
    requestDraft.observedAt && `Bắt đầu xảy ra: ${requestDraft.observedAt}`,
    requestDraft.actualLocation &&
      `Địa điểm khách báo: ${requestDraft.actualLocation}`,
    requestDraft.contactName && `Người liên hệ: ${requestDraft.contactName}`,
    requestDraft.contactPhone &&
      `Điện thoại liên hệ: ${requestDraft.contactPhone}`,
    requestDraft.contactWindow &&
      `Giờ thuận tiện liên hệ: ${requestDraft.contactWindow}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const setEquipmentId = (value: string) =>
    setRequestDraft((old) => ({ ...old, equipmentId: value }));
  const [equipmentPage, setEquipmentPage] = useState(1);
  const [filters, setFilters] = useState(emptyEquipmentFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterCount = Object.values(filters).filter(Boolean).length;
  const picking = !issue && !equipmentId;
  const loadFilters = picking && (filtersOpen || filterCount > 0);
  const [equipmentSearch, setEquipmentSearch] = useState("");
  const [equipmentDraft, setEquipmentDraft] = useState("");
  const [readRevision, refreshRead] = useState(0);
  const generation = getSessionGeneration();
  const submitLock = useRef(false);
  const [uncertain, setUncertain] = useState(false);
  const customerId =
    profile?.userType === "CUSTOMER" ? profile.customerId : null;
  const sites = useDirectory<{ id: string; name: string }[]>(
    "organization",
    loadFilters && customerId && !siteId
      ? `/customers/${customerId}/branch-directory`
      : null,
    readRevision,
  );
  const locations = useDirectory<Room[]>(
    "organization",
    loadFilters && filters.siteId ? `/sites/${filters.siteId}/locations` : null,
    readRevision,
  );
  const catalogue = useDirectory<{ models: EquipmentFilterModel[] }>(
    "assetM2",
    !loadFilters
      ? null
      : "/equipment/filter-options" +
          (filters.siteId ? "?siteId=" + filters.siteId : ""),
    readRevision,
  );
  const options = equipmentCatalogueOptions(
    catalogue.value?.models ?? [],
    filters,
  );
  const query = new URLSearchParams({
    page: String(equipmentPage),
    pageSize: String(pageSize),
  });
  if (equipmentSearch) query.set("q", equipmentSearch);
  for (const [key, value] of Object.entries(filters)) {
    if (value) query.set(key, value);
  }
  if (siteId) query.set("siteId", siteId);
  const data = useDirectory<Page<EquipmentRecord>>(
    "assetM2",
    picking ? `/equipment?${query}` : null,
    readRevision,
  );
  function applyFilters(next = filters) {
    setFilters(next);
    setEquipmentSearch(equipmentDraft.trim());
    setEquipmentPage(1);
  }
  function resetFilters() {
    setFilters(emptyEquipmentFilters);
    setEquipmentSearch("");
    setEquipmentDraft("");
    setEquipmentPage(1);
  }
  const fields: FilterField[] = [];
  if (customerId && !siteId) {
    fields.push(
      {
        key: "siteId",
        label: "Cơ sở",
        placeholder: "Tất cả cơ sở",
        choices: sites.value ?? [],
        disabled: sites.loading || !!sites.error,
      },
      {
        key: "locationId",
        label: "Vị trí lắp đặt",
        placeholder: !filters.siteId
          ? "Chọn cơ sở trước"
          : locations.loading
            ? "Đang tải vị trí…"
            : "Tất cả vị trí",
        choices: roomPaths(locations.value ?? []).map((room) => ({
          id: room.id,
          name: room.path,
        })),
        disabled: !filters.siteId || locations.loading || !!locations.error,
      },
    );
  }
  const unavailable = catalogue.loading || !!catalogue.error;
  fields.push(
    {
      key: "warranty",
      label: "Bảo hành",
      placeholder: "Mọi tình trạng",
      choices: warrantyChoices,
    },
    {
      key: "manufacturerId",
      label: "Hãng",
      placeholder: "Tất cả hãng",
      choices: options.manufacturers,
      disabled: unavailable,
    },
    {
      key: "categoryId",
      label: "Loại thiết bị",
      placeholder: "Tất cả loại",
      choices: options.categories,
      disabled: unavailable,
    },
    {
      key: "modelId",
      label: "Model",
      placeholder: "Tất cả model",
      choices: options.models.map((row) => ({
        id: row.id,
        name: row.modelCode + " · " + row.name,
      })),
      disabled: unavailable,
    },
  );
  function changeFilter(key: FilterKey, value: string) {
    const next = { ...filters, [key]: value };
    if (key === "siteId") {
      next.locationId = "";
      if (value) next.manufacturerId = next.categoryId = next.modelId = "";
    }
    if (key === "manufacturerId" && value) next.categoryId = next.modelId = "";
    if (key === "categoryId" && value) next.modelId = "";
    applyFilters(next);
  }
  const setType = (value: string) =>
    setRequestDraft((old) => ({ ...old, type: value }));
  const setPriority = (value: string) =>
    setRequestDraft((old) => ({ ...old, priority: value }));
  const setTitle = (value: string) =>
    setRequestDraft((old) => ({ ...old, title: value }));
  const setDescription = (value: string) =>
    setRequestDraft((old) => ({
      ...old,
      ...legacyDraftFields,
      description: value,
    }));
  const selected = useDirectory<EquipmentRecord>(
    "assetM2",
    equipmentId ? `/equipment/${equipmentId}` : null,
    readRevision,
  );
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      submitLock.current ||
      uncertain ||
      requestDraft.submissionPending ||
      generation !== getSessionGeneration()
    )
      return;
    const selectedEquipment = selected.value;
    if (!selectedEquipment) {
      setError(new Error("Vui lòng chọn thiết bị."));
      return;
    }
    if (
      !title.trim() ||
      !description.trim() ||
      description.length > 10000 ||
      selectedEquipment.status === "RETIRED"
    ) {
      setError(
        new Error(
          "Kiểm tra tiêu đề, thiết bị và nội dung. Mô tả không quá 10.000 ký tự.",
        ),
      );
      return;
    }
    submitLock.current = true;
    setBusy(true);
    setError(null);
    draftStatus.save({ ...requestDraft, submissionPending: true });
    try {
      if (issue) {
        const linked = await api.requestsLive<Issue>(
          reports + "/" + issue.id + "/forward",
          {
            method: "POST",
            body: { type, priority, title, description },
          },
        );
        if (generation !== getSessionGeneration()) return;
        draftStatus.clear();
        window.dispatchEvent(new Event("issues-changed"));
        if (popup && linked.serviceRequestId)
          popup.created(linked.serviceRequestId);
        else navigate("/portal/requests/" + linked.serviceRequestId);
        return;
      }
      const created = await api.requestsLive<RequestRecord>(
        "/service-requests",
        {
          method: "POST",
          body: {
            equipmentId,
            type,
            priority,
            title,
            description,
            ...(profile?.userType === "CUSTOMER"
              ? {}
              : { customerId: selectedEquipment.customerId }),
          },
        },
      );
      if (generation !== getSessionGeneration()) return;
      draftStatus.clear();
      rememberDemoRequest(profile?.tenantId ?? null, created.id);
      if (popup) return popup.created(created.id);
      navigate(
        `${profile?.userType === "CUSTOMER" ? "/portal/requests" : "/app/service-requests"}/${created.id}`,
        { state: { created: true } },
      );
    } catch (cause) {
      if (generation === getSessionGeneration()) {
        const unknown =
          !(cause instanceof ApiError) ||
          [401, 408].includes(cause.status) ||
          cause.status >= 500;
        setUncertain(unknown);
        if (!unknown)
          draftStatus.save({ ...requestDraft, submissionPending: false });
        setError(
          unknown
            ? new Error(
                "Chưa xác định yêu cầu đã tạo hay chưa. Kiểm tra danh sách yêu cầu trước khi tạo lại để tránh trùng hồ sơ.",
              )
            : cause,
        );
      }
    } finally {
      submitLock.current = false;
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  const selectedEquipment = selected.value;
  return (
    <Frame
      popup={popup}
      busy={busy}
      title={
        issue
          ? "Chuyển nhà cung cấp · " + issue.reportCode
          : popup
            ? "Tạo yêu cầu hỗ trợ"
            : "Bạn cần hỗ trợ thiết bị nào?"
      }
      description="Chọn thiết bị và mô tả nhu cầu để bộ phận dịch vụ tiếp nhận."
    >
      <form className="m1-form m1-request-form" onSubmit={submit}>
        {issue && !popup && (
          <Link to={"/portal/issues?id=" + issue.id}>
            Quay lại báo lỗi và kiểm tra kết quả
          </Link>
        )}
        {error ? <Problem error={error} /> : null}
        <p className="support-note" role="status">
          {draftStatus.saved === false
            ? "Nháp chưa được lưu trên trình duyệt. Giữ trang này mở và sao chép nội dung trước khi rời."
            : "Bản nháp được lưu trong tab này tối đa 12 giờ và tự xóa khi gửi thành công."}
        </p>
        {requestDraft.submissionPending && !busy && (
          <p role="alert">
            Lần gửi trước chưa xác định kết quả. Kiểm tra danh sách yêu cầu và
            liên hệ bộ phận dịch vụ trước khi tạo lại để tránh trùng hồ sơ.
          </p>
        )}
        {(uncertain || requestDraft.submissionPending) && !busy && (
          <Link
            to={
              profile?.userType === "CUSTOMER"
                ? "/portal/requests"
                : "/app/service-requests"
            }
          >
            Kiểm tra danh sách yêu cầu →
          </Link>
        )}
        <fieldset
          disabled={busy || requestDraft.submissionPending}
          className="support-steps workshop-form-fields"
        >
          <div>
            <section className="m1-card m1-section-card">
              <div className="m1-section-header">
                <h2>1. Chọn thiết bị</h2>
                {equipmentId && !issue && (
                  <button
                    className="ws-button--secondary"
                    type="button"
                    onClick={() => setEquipmentId("")}
                  >
                    Đổi thiết bị
                  </button>
                )}
              </div>
              <div className="m1-section-body">
                {picking && (
                  <>
                    <div className="support-search">
                      <label>
                        Tìm thiết bị
                        <input
                          type="search"
                          maxLength={200}
                          value={equipmentDraft}
                          onChange={(event) =>
                            setEquipmentDraft(event.target.value)
                          }
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault();
                              applyFilters();
                            }
                          }}
                          placeholder="Mã tài sản, serial, tên hoặc mã model"
                        />
                      </label>
                      <button type="button" onClick={() => applyFilters()}>
                        Tìm kiếm
                      </button>
                      <button
                        type="button"
                        className="ws-button--secondary"
                        aria-expanded={filtersOpen}
                        aria-controls="support-filter-options"
                        onClick={() => setFiltersOpen((open) => !open)}
                      >
                        <SlidersHorizontal size={16} aria-hidden="true" />
                        Bộ lọc{filterCount > 0 ? ` (${filterCount})` : ""}
                        <ChevronDown size={16} aria-hidden="true" />
                      </button>
                    </div>
                    <div id="support-filter-options" hidden={!filtersOpen}>
                      {filtersOpen && (
                        <div className="support-filters">
                          {fields.map(
                            ({
                              key,
                              label,
                              choices,
                              placeholder,
                              disabled,
                            }) => (
                              <label key={key}>
                                {label}
                                <select
                                  value={filters[key]}
                                  disabled={disabled}
                                  onChange={(event) =>
                                    changeFilter(key, event.target.value)
                                  }
                                >
                                  <option value="">{placeholder}</option>
                                  {choices.map((choice) => (
                                    <option key={choice.id} value={choice.id}>
                                      {choice.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ),
                          )}
                        </div>
                      )}
                    </div>
                    {!filtersOpen && filterCount > 0 && (
                      <div
                        className="support-tags"
                        aria-label="Bộ lọc đang áp dụng"
                      >
                        {fields
                          .filter((field) => filters[field.key])
                          .map(({ key, label, choices }) => {
                            const name =
                              choices.find(
                                (choice) => choice.id === filters[key],
                              )?.name ?? label;
                            return (
                              <button
                                key={key}
                                type="button"
                                aria-label={`Bỏ lọc ${label}: ${name}`}
                                title={name}
                                onClick={() => changeFilter(key, "")}
                              >
                                <span>{name}</span>
                                <X size={14} aria-hidden="true" />
                              </button>
                            );
                          })}
                      </div>
                    )}
                    <div className="support-tools">
                      <span role="status">
                        {data.loading
                          ? "Đang tìm thiết bị…"
                          : data.value &&
                            (data.value.total
                              ? data.value.total + " thiết bị"
                              : "Không tìm thấy thiết bị phù hợp.")}
                      </span>
                      {(filterCount > 0 ||
                        equipmentDraft ||
                        equipmentSearch) && (
                        <button type="button" onClick={resetFilters}>
                          Xóa bộ lọc
                        </button>
                      )}
                    </div>
                    {(data.error ||
                      catalogue.error ||
                      locations.error ||
                      sites.error) && (
                      <p role="alert">
                        Không tải được{" "}
                        {data.error ? "danh sách thiết bị" : "một số bộ lọc"}.{" "}
                        <button
                          type="button"
                          onClick={() => refreshRead((value) => value + 1)}
                        >
                          Thử lại
                        </button>
                      </p>
                    )}
                    {!!data.value?.items.length && (
                      <div
                        className="support-results"
                        role="group"
                        aria-label="Chọn thiết bị"
                      >
                        {data.value.items.map((item) => {
                          const place = [
                            item.siteDisplay?.name,
                            item.locationDisplay?.name,
                          ]
                            .filter(Boolean)
                            .join(" · ");
                          const retired = item.status === "RETIRED";
                          return (
                            <button
                              type="button"
                              key={item.id}
                              disabled={retired}
                              onClick={() => {
                                setEquipmentId(item.id);
                                setFiltersOpen(false);
                              }}
                            >
                              <span>
                                <strong>
                                  {item.displayName ||
                                    item.model?.name ||
                                    item.assetCode}
                                </strong>
                                <small>
                                  {item.assetCode} · Serial {item.serialNumber}
                                </small>
                              </span>
                              <span>{place || "Chưa rõ vị trí"}</span>
                              {retired ? (
                                <small>Đã ngừng sử dụng</small>
                              ) : (
                                <ChevronRight aria-hidden="true" size={17} />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {data.value && data.value.total > pageSize && (
                      <div className="registration-pagination">
                        <button
                          type="button"
                          disabled={equipmentPage === 1}
                          onClick={() => setEquipmentPage((p) => p - 1)}
                        >
                          Trước
                        </button>
                        <span>
                          Trang {equipmentPage} /{" "}
                          {Math.ceil(data.value.total / pageSize)}
                        </span>
                        <button
                          type="button"
                          disabled={
                            equipmentPage * pageSize >= data.value.total
                          }
                          onClick={() => setEquipmentPage((p) => p + 1)}
                        >
                          Sau
                        </button>
                      </div>
                    )}
                  </>
                )}
                {selected.loading && (
                  <p role="status">Đang tải thông tin thiết bị đã chọn…</p>
                )}
                {selected.error ? <Problem error={selected.error} /> : null}
                {selectedEquipment && (
                  <div className="m1-selected-equipment">
                    <span className="m1-entity-avatar">
                      <Boxes size={19} />
                    </span>
                    <span>
                      <strong>
                        {selectedEquipment.displayName ??
                          selectedEquipment.model?.name ??
                          selectedEquipment.assetCode}
                      </strong>
                      <small>
                        {selectedEquipment.assetCode} · Serial{" "}
                        {selectedEquipment.serialNumber}
                      </small>
                      <small>
                        Khách hàng:{" "}
                        <RelatedName
                          area="organization"
                          path={`/customers/${selectedEquipment.customerId}`}
                        />
                      </small>
                      <small>
                        Địa điểm trong hồ sơ:{" "}
                        <RelatedName
                          area="organization"
                          path={
                            selectedEquipment.customerSiteId
                              ? `/sites/${selectedEquipment.customerSiteId}`
                              : null
                          }
                        />
                      </small>
                      {selectedEquipment.locationDisplay?.name && (
                        <small>
                          Vị trí: {selectedEquipment.locationDisplay.name}
                        </small>
                      )}
                    </span>
                    {selectedEquipment.warranty?.result && (
                      <StatusBadge status={selectedEquipment.warranty.result} />
                    )}
                  </div>
                )}
              </div>
            </section>
            {selectedEquipment && (
              <section className="m1-card m1-section-card">
                <div className="m1-section-header">
                  <h2>2. Nội dung yêu cầu</h2>
                </div>
                <div className="m1-section-body m1-form-fields">
                  <label>
                    Nhu cầu hỗ trợ
                    <select
                      value={type}
                      onChange={(event) => setType(event.target.value)}
                    >
                      <option value="REPAIR">Báo sự cố / Sửa chữa</option>
                      <option value="MAINTENANCE">Bảo trì theo yêu cầu</option>
                    </select>
                  </label>
                  <label>
                    Mức ảnh hưởng bạn đang gặp
                    <select
                      value={priority}
                      onChange={(event) => setPriority(event.target.value)}
                    >
                      {["LOW", "NORMAL", "HIGH", "URGENT"].map((value) => (
                        <option key={value} value={value}>
                          {
                            {
                              LOW: "Thấp",
                              NORMAL: "Trung bình",
                              HIGH: "Cao",
                              URGENT: "Khẩn cấp",
                            }[value]
                          }
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="support-need-hint">
                    {requestDraft.type !== type && (
                      <strong role="status">
                        Bản nháp dùng loại cũ. Vui lòng kiểm tra lại nhu cầu hỗ
                        trợ.{" "}
                      </strong>
                    )}
                    {type === "REPAIR"
                      ? "Chọn khi máy gặp sự cố, kể cả khi chưa rõ nguyên nhân. Nhà cung cấp sẽ kiểm tra phạm vi bảo hành."
                      : "Dùng cho vệ sinh, kiểm tra hoặc bảo dưỡng ngoài lịch định kỳ. Yêu cầu này không thay đổi lịch bảo trì."}
                  </p>
                  <label>
                    Tiêu đề
                    <input
                      required
                      maxLength={200}
                      placeholder={
                        type === "REPAIR"
                          ? "Ví dụ: Điều hòa không làm lạnh"
                          : "Ví dụ: Vệ sinh điều hòa phòng họp"
                      }
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                    />
                  </label>
                  <label>
                    Mô tả
                    <textarea
                      required
                      maxLength={10000}
                      rows={5}
                      placeholder={
                        type === "REPAIR"
                          ? "Máy gặp sự cố gì? Bạn có thể ghi thêm mã lỗi, thời điểm xảy ra hoặc người liên hệ nếu cần."
                          : "Bạn muốn bảo dưỡng những bộ phận nào? Có thể ghi thêm thời gian thuận tiện."
                      }
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                    />
                  </label>
                  <p>
                    Bộ phận dịch vụ sẽ xem xét mức ưu tiên xử lý theo ảnh hưởng
                    thực tế bạn mô tả.
                  </p>
                </div>
              </section>
            )}
          </div>
          {selectedEquipment && (
            <footer className="m1-card support-submit">
              <div>
                <strong>
                  {selectedEquipment.assetCode} ·{" "}
                  {selectedEquipment.serialNumber}
                </strong>
                <p>
                  {selectedEquipment.status === "RETIRED"
                    ? "Thiết bị đã ngừng sử dụng."
                    : !title.trim() || !description.trim()
                      ? "Điền tiêu đề và mô tả trước khi gửi."
                      : "Kiểm tra lại thiết bị và nội dung trước khi gửi."}
                </p>
              </div>
              <button
                disabled={
                  busy ||
                  uncertain ||
                  requestDraft.submissionPending ||
                  selected.loading ||
                  !title.trim() ||
                  !description.trim() ||
                  selectedEquipment.status === "RETIRED"
                }
              >
                {busy ? "Đang gửi…" : "Gửi yêu cầu dịch vụ"}
              </button>
            </footer>
          )}
        </fieldset>
      </form>
    </Frame>
  );
}
