import { maintenanceLabel, maintenanceHistoryNames, maintenanceHistoryChangeFields } from "../features/equipment/maintenance-label";
import {
  serviceLabels,
  equipmentLifecycleLabel,
  workOrderActionError,
} from "../features/workspace/service-detail-data";
import EquipmentPartsHistory from "../features/workspace/EquipmentPartsHistory";
import HistoryTable from "../features/workspace/HistoryTable";
import { WorkOrderLocation } from "../features/workspace/WorkOrderReadiness";
import TechnicianOrderContext from "../features/workspace/TechnicianOrderContext";
import TechnicianSkillsButton from "../features/workspace/TechnicianSkillsButton";
import MaintenanceAdjustmentButton from "../features/workspace/MaintenanceAdjustmentButton";
import { EquipmentPlanningContextCard } from "../features/workspace/MaintenancePlanningPanel";
import { useFormDraft } from "../features/workspace/use-form-draft";
import { vietnamInstant } from "../features/workspace/ui-values";
import {
  BusinessValues,
  BusinessChanges,
  ServiceSections,
  ServiceNotice,
  ServiceHeader,
  ServiceFacts,
  ServiceCard,
  RefreshButton,
} from "../features/workspace/ServiceDetailUI";
import { PriorityBadge, StatusBadge } from "../components/Badges";
import {
  EmptyState,
  EntityPicker,
  RelatedName,
  Pagination,
  PageHeading,
} from "../features/workspace/WorkspaceUI";
import {
  MaintenancePolicyDetails,
  WorkOrderChecklist,
  AppliedPolicyPanel,
} from "./ModelPolicyPanels";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api/client";
import { getSessionGeneration, useSession } from "../auth/session";
import type { Page } from "../types/domain";
import { AttachmentsPanel } from "../features/attachments/AttachmentsPanel";
import { displayName, technicianName } from "../display-names";
import { Eye, SlidersHorizontal } from "lucide-react";
import { AdminDialog } from "./administration-ui";
import "./equipment-registration.css";
import DossierQr from "./DossierQr";
import EquipmentResponsibility from "../features/equipment/EquipmentResponsibility";

type Row = Record<string, unknown>;
type Availability =
  "AVAILABLE" | "RESTRICTED" | "UNAVAILABLE" | "NOT_CONFIGURED" | "NOT_FOUND";
type Section<T> = { status: Availability; data: T | null; fetchedAt?: string };
const replacementConsumerReady =
  import.meta.env.VITE_M2_REPLACEMENT_ENABLED !== "false";
type Dossier = {
  equipment: Row & {
    sellerImport?: import("../types/domain").SellerImportSummary;
  };
  warranties: Row[];
  calendarCoverage: Row | null;
  profileCompleteness: {
    missingFields: string[];
    legacyHistoryMayBeIncomplete: boolean;
  };
  customer: Section<Row>;
  site: Section<Row>;
  contacts: Section<Row[]>;
  location: Section<Row>;
  requests: Section<Page<Row>>;
  workOrders: Section<Page<Row>>;
  maintenance: Section<Row>;
  maintenanceHistory: Section<Page<Row>>;
  timelinePreview: Page<Row>;
  latestRecordedService: { entry: Row | null; mayLagSourceService: boolean };
  asOf: string;
};

const asText = (value: unknown) =>
  value == null || value === "" ? "—" : String(value);
const statusLabel: Record<string, string> = {
  ...serviceLabels,
  SELLER_COMMITMENT: "Cam kết bảo hành của bên bán",
  CREATED: "Mới tạo",
  ASSIGNED: "Đã phân công",
  ACCEPTED: "Đã nhận",
  TRAVELLING: "Đang di chuyển",
  IN_PROGRESS: "Đang thực hiện",
  ON_HOLD: "Tạm dừng",
  COMPLETED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  ACTIVE: "Đang hoạt động",
  AWAITING_HANDOVER: "Đã chuẩn bị · Chờ bàn giao",
  PAUSED: "Tạm dừng",
  INACTIVE: "Ngừng hoạt động",
  AVAILABLE: "Sẵn sàng",
  BUSY: "Đang bận",
  OFF_DUTY: "Nghỉ ca",
  PENDING: "Đang chờ",
  WORK_ORDER_CREATED: "Đã tạo lệnh",
  FAILED: "Thất bại",
};
const historyEventLabel: Record<string, string> = {
  REGISTERED: "Ghi nhận thiết bị",
  DETAILS_UPDATED: "Cập nhật thông tin thiết bị",
  STATUS_CHANGED: "Đổi trạng thái thiết bị",
  OPERATIONAL_STATUS_CONFIRMED: "Xác nhận tình trạng vận hành",
  MOVED: "Chuyển địa điểm thiết bị",
  WARRANTY_ADDED: "Thêm bảo hành",
  WARRANTY_VOIDED: "Hủy hiệu lực bảo hành",
  MODEL_CREATED: "Tạo model",
  MODEL_UPDATED: "Cập nhật model",
  REGISTRATION_CUSTOMER_CONFIRMED: "Khách xác nhận bàn giao",
  REGISTRATION_STAFF_COMPLETED: "Nhân viên hoàn tất bàn giao tại cửa hàng",
  MODEL_POLICIES_APPLIED: "Áp dụng chính sách model",
  SERVICE_SETUP_COMPLETED: "Hoàn tất thiết lập dịch vụ",
  SELLER_DELIVERY_IMPORTED: "Ghi nhận đã giao từ file bên bán",
  RESPONSIBILITY_CHANGED: "Cập nhật chi nhánh phụ trách",
  QR_CREATED: "Tạo mã QR",
  QR_REPRINTED: "Cấp lại mã QR",
  QR_REVOKED: "Thu hồi mã QR",
  PUBLIC_QR_ENABLED: "Bật tra cứu QR công khai",
  PUBLIC_QR_DISABLED: "Tắt tra cứu QR công khai",
  ...maintenanceHistoryNames,
  SERVICE_REQUEST_STATUS_CHANGED: "Đổi trạng thái yêu cầu dịch vụ",
};
const eventLabel = (value: unknown) => {
  const key = asText(value);
  return key === "—"
    ? key
    : (historyEventLabel[key] ??
        statusLabel[key] ??
        key.replaceAll("_", " ").toLowerCase());
};
const date = (value: unknown) => {
  if (!value) return "—";
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(text))
    return text.split("-").reverse().join("/");
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime())
    ? "—"
    : parsed.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
};
const message: Record<Exclude<Availability, "AVAILABLE">, string> = {
  RESTRICTED: "Bạn không có quyền xem mục này.",
  UNAVAILABLE: "Nguồn dữ liệu tạm thời không phản hồi. Vui lòng thử lại.",
  NOT_CONFIGURED: "Nguồn dữ liệu chưa được cấu hình.",
  NOT_FOUND: "Không tìm thấy dữ liệu tại nguồn.",
};

function useRemote<T>(key: string, load: () => Promise<T>) {
  const generation = getSessionGeneration();
  const [state, setState] = useState<{
    key: string;
    value?: T;
    error?: string;
    loading: boolean;
  }>({ key: "", loading: true });
  useEffect(() => {
    let active = true;
    const requestKey = `${key}:session-${generation}`;
    load().then(
      (value) => {
        if (active) setState({ key: requestKey, value, loading: false });
      },
      (error) => {
        if (active)
          setState({
            key: requestKey,
            error:
              error instanceof ApiError
                ? `${error.status} · ${error.message}`
                : error instanceof Error ? error.message : String(error),
            loading: false,
          });
      },
    );
    return () => {
      active = false;
    };
    // The key identifies the server query; callers construct a fresh load function each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, generation]);
  return state.key === `${key}:session-${generation}`
    ? state
    : {
        key,
        value: undefined as T | undefined,
        error: undefined as string | undefined,
        loading: true,
      };
}

function Result({
  state,
  children,
}: {
  state: { loading: boolean; error?: string };
  children: React.ReactNode;
}) {
  if (state.loading) return <p role="status">Đang tải…</p>;
  if (state.error)
    return (
      <p role="alert" className="m1-error">
        {state.error}
      </p>
    );
  return children;
}

function Card({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="m1-card m1-section-card">
      <div className="m1-section-header">
        <h2>{title}</h2>
      </div>
      <div className="m1-section-body">{children}</div>
    </section>
  );
}

function Source<T>({
  section,
  children,
}: {
  section: Section<T>;
  children: (data: T) => React.ReactNode;
}) {
  if (!section)
    return (
      <p className="equipment-source-message" role="status">
        Chưa tải được mục này.
      </p>
    );
  if (section.status !== "AVAILABLE")
    return (
      <p className="equipment-source-message" role="status">
        {message[section.status]}
      </p>
    );
  return section.data == null ? (
    <p className="equipment-source-message">Chưa có dữ liệu.</p>
  ) : (
    <>{children(section.data)}</>
  );
}

function Fields({ row, fields }: { row: Row; fields: [string, string][] }) {
  return (
    <dl>
      {fields.map(([key, label]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>
            {key === "currentTechnicianId"
              ? row.currentTechnicianId
                ? technicianName(
                    row.currentTechnicianName,
                    row.currentTechnicianEmployeeCode,
                  )
                : "Chưa phân công"
              : key === "branchId"
                ? displayName("branch", {
                    name: row.branchName,
                    code: row.branchCode,
                  })
                : key === "userId"
                  ? displayName("user", {
                      name: row.fullName,
                      code: row.employeeCode,
                    })
                  : key === "equipmentId"
                    ? displayName("equipment", {
                        name: row.equipmentName,
                        code: row.assetCode,
                      })
                    : key === "workOrderId"
                      ? row.workOrderId
                        ? displayName("workOrder", { code: row.workOrderNo })
                        : "Chưa tạo lệnh công việc"
                      : /(Date|At|Start|End)$/.test(key)
                        ? date(row[key])
                        : (statusLabel[String(row[key])] ?? asText(row[key]))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function HistoryRows({
  items,
  compact = false,
}: {
  items: Row[];
  compact?: boolean;
}) {
  const { profile } = useSession();
  const base = profile?.userType === "CUSTOMER" ? "/portal" : "/app";
  return items.length ? (
    <ul
      className={`m1-timeline service-history${compact ? " equipment-maintenance-history" : ""}`}
    >
      {items.map((item, index) => (
        <li key={asText(item.id ?? index)}>
          <strong>
            {eventLabel(item.eventType ?? item.newStatus ?? item.status)}
          </strong>
          <span>
            {" "}
            · Xảy ra {date(item.occurredAt ?? item.changedAt)} · Ghi nhận{" "}
            {date(item.recordedAt ?? item.createdAt)}
          </span>
          {Boolean(item.equipmentId) && (
            <p>
              Thiết bị:{" "}
              <RelatedName
                area="assetM2"
                path={`/equipment/${item.equipmentId}`}
                initial={
                  (item.context as Row | null)?.displayName ??
                  (item.context as Row | null)?.assetCode
                }
                to={`${base}/equipment/${item.equipmentId}`}
                fallback="Mở hồ sơ thiết bị"
              />
            </p>
          )}
          <p>
            Người thực hiện:{" "}
            {item.actorType === "SYSTEM"
              ? "Hệ thống"
              : displayName("user", {
                  name:
                    item.actorName ??
                    item.createdByName ??
                    item.changedByName ??
                    (String(
                      item.actorId ?? item.createdBy ?? item.changedBy,
                    ).toLowerCase() === profile?.id?.toLowerCase()
                      ? profile?.fullName
                      : null),
                })}
            {Array.isArray(item.actorRoles) && item.actorRoles.length
              ? ` · ${item.actorRoles.map((role) => serviceLabels[String(role)] ?? "Nhân viên").join(", ")}`
              : ""}
          </p>
          {Boolean(item.reason ?? item.reasonInternal) && (
            <p>Lý do: {asText(item.reason ?? item.reasonInternal)}</p>
          )}
          {Boolean(item.customerNote) && (
            <p>Ghi chú cho khách hàng: {asText(item.customerNote)}</p>
          )}
          {item.referenceType === "SERVICE_REQUEST" &&
            Boolean(item.referenceId) && (
              <p>
                <Link
                  to={`${base === "/portal" ? "/portal/requests" : "/app/service-requests"}/${item.referenceId}`}
                >
                  Mở yêu cầu dịch vụ liên quan
                </Link>
              </p>
            )}
          {profile?.userType === "TENANT_STAFF" &&
            item.referenceType === "WORK_ORDER" &&
            Boolean(item.referenceId) && (
              <p>
                <Link to={`/app/work-orders/${item.referenceId}`}>
                  Mở lệnh công việc liên quan
                </Link>
              </p>
            )}
          {Boolean(item.planId) && !item.taskId && (
            <p>
              <Link to={`${base}/maintenance/${item.planId}?kind=plan`}>
                Mở kế hoạch liên quan
              </Link>
            </p>
          )}
          {Boolean(item.taskId) && (
            <p>
              <Link to={`${base}/maintenance/${item.taskId}?kind=task`}>
                Mở kỳ bảo trì liên quan
              </Link>
            </p>
          )}
          {item.completeness === "LEGACY_SUMMARY" && (
            <p>Chi tiết cũ có thể chưa đầy đủ.</p>
          )}
          {Boolean(
            item.changes &&
            typeof item.changes === "object" &&
            Object.keys(item.changes).length > 0,
          ) && (
            <details className="sd-history-details sd-history-details--changes">
              <summary>Thông tin đã thay đổi</summary>
              <p className="sd-history-explanation">
                Giá trị cũ là thông tin trước sự kiện; giá trị mới là thông tin
                sau sự kiện.
              </p>
              <BusinessChanges data={item.changes} />
            </details>
          )}
          {Boolean(item.context && typeof item.context === "object") && (
            <details className="sd-history-details sd-history-details--context">
              <summary>Thông tin tại thời điểm xảy ra sự kiện</summary>
              <p className="sd-history-explanation">
                Thông tin được lưu cùng sự kiện, có thể khác với thông tin hiện
                tại.
              </p>
              <BusinessValues data={item.context} />
            </details>
          )}
        </li>
      ))}
    </ul>
  ) : (
    <EmptyState
      title="Chưa có lịch sử được ghi nhận"
      description="Các sự kiện đã được đồng bộ cho thiết bị sẽ hiển thị tại đây."
    />
  );
}

function LinkedRows({
  items,
  type,
  equipmentId,
}: {
  items: Row[];
  type: "request" | "workorder" | "plan" | "task";
  equipmentId: string;
}) {
  const { pathname } = useLocation();
  const base = pathname.startsWith("/portal") ? "/portal" : "/app";
  if (!items.length)
    return (
      <EmptyState
        title="Chưa có bản ghi"
        description="Các hồ sơ được ghi nhận cho thiết bị sẽ hiển thị tại đây."
      />
    );
  return (
    <ul className="m2-linked-list">
      {items.map((item) => {
        const id = String(item.id);
        const path =
          type === "request"
            ? `${base === "/portal" ? "/portal/requests" : "/app/service-requests"}/${id}`
            : type === "workorder"
              ? `${base}/work-orders/${id}?equipmentId=${equipmentId}`
              : `${base}/maintenance/${id}?kind=${type}`;
        return (
          <li key={id}>
            <Link to={path}>
              {asText(
                item.requestNo ??
                  item.workOrderNo ??
                  (item.name == null
                    ? undefined
                    : maintenanceLabel(String(item.name))) ??
                  item.title ??
                  item.taskNo ??
                  "Xem hồ sơ",
              )}
            </Link>
            <span className="m2-row-meta">
              <span
                className={`m2-status m2-status--${String(item.status ?? "").toLowerCase()}`}
              >
                {statusLabel[String(item.status)] ?? asText(item.status)}
              </span>
              <time>
                {date(item.nextDueDate ?? item.scheduledDate ?? item.createdAt)}
              </time>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function EquipmentEditor({
  close,
  equipmentId,
  equipment,
  onSaved,
}: {
  equipmentId: string;
  equipment: Row;
  close: () => void;
  onSaved: (message: string) => void;
}) {
  const [displayName, setDisplayName] = useState(
    String(equipment.displayName ?? ""),
  );
  const [specs, setSpecs] = useState<
    { name: string; value: string; type: string }[]
  >(() =>
    Object.entries((equipment.technicalSpecifications ?? {}) as Row).map(
      ([name, value]) => ({ name, value: String(value), type: typeof value }),
    ),
  );
  const [commissionedDate, setCommissionedDate] = useState(
    String(equipment.commissionedDate ?? "").slice(0, 10),
  );
  const [purchaseDate, setPurchaseDate] = useState(
    String(equipment.purchaseDate ?? "").slice(0, 10),
  );
  const [handoverDate, setHandoverDate] = useState(
    String(equipment.handoverDate ?? "").slice(0, 10),
  );
  const [installationDate, setInstallationDate] = useState(
    String(equipment.installationDate ?? "").slice(0, 10),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submitProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    let technicalSpecifications: Record<
      string,
      string | number | boolean
    > | null = null;
    if (specs.length) {
      if (
        specs.some((item) => !item.name.trim()) ||
        new Set(specs.map((item) => item.name.trim())).size !== specs.length
      ) {
        setError("Tên thông số không được trống hoặc trùng nhau.");
        return;
      }
      if (
        specs.some(
          (item) =>
            item.type === "number" &&
            (!item.value.trim() || !Number.isFinite(Number(item.value))),
        )
      ) {
        setError("Giá trị số không hợp lệ.");
        return;
      }
      technicalSpecifications = Object.fromEntries(
        specs.map((item) => [
          item.name.trim(),
          item.type === "number"
            ? Number(item.value)
            : item.type === "boolean"
              ? item.value === "true"
              : item.value,
        ]),
      );
    }
    setBusy(true);
    try {
      await api.assetM2(`/equipment/${equipmentId}`, {
        method: "PATCH",
        body: {
          displayName: displayName.trim() || null,
          technicalSpecifications,
          commissionedDate: commissionedDate || null,
          purchaseDate: purchaseDate || null,
          handoverDate: handoverDate || null,
          installationDate: installationDate || null,
        },
      });
      onSaved("Đã lưu hồ sơ thiết bị.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminDialog
      title="Chỉnh sửa hồ sơ thiết bị"
      description={asText(equipment.assetCode)}
      className="dossier-dialog dossier-dialog--profile"
      busy={busy}
      close={close}
    >
      <form onSubmit={submitProfile}>
        <div className="dossier-editor-scroll">
          <fieldset disabled={busy} className="dossier-editor-body">
            <label>
              Tên hiển thị
              <input
                maxLength={200}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </label>
            <details className="sd-specs">
              <summary>Thông số kỹ thuật (tùy chọn)</summary>
              {specs.map((item, index) => (
                <div className="sd-spec-row" key={index}>
                  <label>
                    Tên thông số
                    <input
                      aria-label={`Tên thông số ${index + 1}`}
                      value={item.name}
                      maxLength={100}
                      onChange={(e) =>
                        setSpecs(
                          specs.map((row, i) =>
                            i === index
                              ? { ...row, name: e.target.value }
                              : row,
                          ),
                        )
                      }
                    />
                  </label>
                  <label>
                    Kiểu dữ liệu
                    <select
                      value={item.type}
                      onChange={(e) =>
                        setSpecs(
                          specs.map((row, i) =>
                            i === index
                              ? {
                                  ...row,
                                  type: e.target.value,
                                  value:
                                    e.target.value === "boolean" ? "true" : "",
                                }
                              : row,
                          ),
                        )
                      }
                    >
                      <option value="string">Văn bản</option>
                      <option value="number">Số</option>
                      <option value="boolean">Có / Không</option>
                    </select>
                  </label>
                  <label>
                    Giá trị
                    {item.type === "boolean" ? (
                      <select
                        value={item.value}
                        onChange={(e) =>
                          setSpecs(
                            specs.map((row, i) =>
                              i === index
                                ? { ...row, value: e.target.value }
                                : row,
                            ),
                          )
                        }
                      >
                        <option value="true">Có</option>
                        <option value="false">Không</option>
                      </select>
                    ) : (
                      <input
                        type={item.type === "number" ? "number" : "text"}
                        step="any"
                        value={item.value}
                        onChange={(e) =>
                          setSpecs(
                            specs.map((row, i) =>
                              i === index
                                ? { ...row, value: e.target.value }
                                : row,
                            ),
                          )
                        }
                      />
                    )}
                  </label>
                  <button
                    type="button"
                    className="ws-button ws-button--secondary dossier-remove"
                    aria-label={`Xóa thông số ${index + 1}`}
                    onClick={() =>
                      setSpecs(specs.filter((_, i) => i !== index))
                    }
                  >
                    Xóa
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() =>
                  setSpecs([...specs, { name: "", value: "", type: "string" }])
                }
              >
                + Thêm thông số
              </button>
            </details>
            <label>
              Ngày mua
              <input
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
              />
            </label>
            <label>
              Ngày bàn giao thực tế
              <input
                type="date"
                value={handoverDate}
                onChange={(e) => setHandoverDate(e.target.value)}
              />
            </label>
            <label>
              Ngày lắp đặt thực tế
              <input
                type="date"
                value={installationDate}
                onChange={(e) => setInstallationDate(e.target.value)}
              />
            </label>
            <label>
              Ngày đưa vào vận hành
              <input
                type="date"
                value={commissionedDate}
                onChange={(e) => setCommissionedDate(e.target.value)}
              />
            </label>
          </fieldset>
        </div>
        {error && (
          <p role="alert" className="m1-error">
            {error}
          </p>
        )}
        <footer className="admin-form-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={busy}
            onClick={close}
          >
            Hủy
          </button>
          <button disabled={busy} type="submit" className="ws-button">
            {busy ? "Đang lưu…" : "Lưu hồ sơ"}
          </button>
        </footer>
      </form>
    </AdminDialog>
  );
}

function DossierRecords({
  items,
  path,
  equipmentId,
  label,
}: {
  items: Row[];
  path: string;
  equipmentId?: string;
  label: string;
}) {
  if (!items.length)
    return (
      <EmptyState
        title="Chưa có bản ghi"
        description="Các hồ sơ liên quan đến thiết bị sẽ hiển thị tại đây."
      />
    );
  return (
    <div
      className="dossier-records"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      <table>
        <thead>
          <tr>
            <th scope="col">Mã hồ sơ</th>
            <th scope="col">Trạng thái</th>
            <th scope="col">Ngày tạo</th>
            <th scope="col">Thao tác</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const code = asText(
              item.requestNo ??
                item.workOrderNo ??
                item.title ??
                maintenanceLabel(String(item.name ?? "")),
            );
            const to = `${path}/${item.id}${equipmentId ? "?equipmentId=" + equipmentId : ""}`;
            const action = `Xem chi tiết ${code}`;
            return (
              <tr key={String(item.id)}>
                <td>
                  <Link className="ws-text-link" to={to}>
                    {code}
                  </Link>
                </td>
                <td>
                  <StatusBadge
                    status={asText(item.status)}
                    label={
                      equipmentId ? statusLabel[String(item.status)] : undefined
                    }
                  />
                </td>
                <td>{date(item.createdAt)}</td>
                <td>
                  <Link
                    to={to}
                    className="row-icon-action"
                    title={action}
                    aria-label={action}
                  >
                    <Eye size={16} aria-hidden="true" />
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function DossierPage() {
  const [editing, setEditing] = useState(false);
  const { id } = useParams();
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useState("");
  const state = useRemote<Dossier>(`dossier:${id}:${revision}`, () =>
    api.assetM2<Dossier>(`/equipment/${id}/dossier`).catch((error) => {
      if (error instanceof ApiError && [403, 404].includes(error.status))
        throw new Error("Thiết bị không tồn tại hoặc nằm ngoài phạm vi quản lý của bạn.");
      throw error;
    }),
  );
  const dossier = state.value;
  const sellerImport = dossier?.equipment.sellerImport;
  const missingFields =
    dossier?.profileCompleteness.missingFields.filter(
      (field) => field !== "technicalSpecifications",
    ) ?? [];
  const base = profile?.userType === "CUSTOMER" ? "/portal" : "/app";
  const canManageEquipment =
    profile?.userType === "TENANT_STAFF" &&
    profile.roles.some((role) =>
      ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
    );
  const canPrintAsCustomer =
    profile?.userType === "CUSTOMER" &&
    profile.roles.includes("CUSTOMER_ADMIN");
  const canEdit =
    canManageEquipment && dossier && dossier.equipment.status !== "RETIRED";
  return (
    <div className="m2-page sd-page equipment-dossier">
      <ServiceHeader
        back={`${base}/equipment`}
        backLabel="Danh sách thiết bị"
        code={
          dossier?.equipment.displayName
            ? asText(dossier.equipment.assetCode)
            : undefined
        }
        title={asText(
          dossier?.equipment.displayName ||
            dossier?.equipment.assetCode ||
            "Hồ sơ thiết bị",
        )}
        description={
          dossier
            ? `Số sê-ri ${asText(dossier.equipment.serialNumber)} · Cập nhật ${date(dossier.asOf)}`
            : undefined
        }
        actions={
          dossier &&
          canManageEquipment && (
            <>
              {!sellerImport && (
                <Link
                  className="ws-button ws-button--secondary"
                  to={
                    dossier.equipment.registrationId
                      ? `/app/equipment-registrations/${dossier.equipment.registrationId}`
                      : `/app/equipment-registrations/new?equipmentId=${id}`
                  }
                >
                  {dossier.equipment.registrationStatus === "COMPLETED"
                    ? "Xem biên nhận"
                    : "Hoàn thiện bàn giao và bảo hành"}
                </Link>
              )}
              {canEdit && (
                <button
                  type="button"
                  className="ws-button"
                  aria-haspopup="dialog"
                  onClick={() => setEditing(true)}
                >
                  Chỉnh sửa hồ sơ
                </button>
              )}
            </>
          )
        }
        status={dossier?.equipment.status}
        statusLabel={
          dossier?.equipment.pendingReceipt
            ? "Chờ bàn giao"
            : equipmentLifecycleLabel(dossier?.equipment.status)
        }
      />
      {notice && <p role="status">{notice}</p>}
      {editing && canEdit && dossier && id && (
        <EquipmentEditor
          key={id}
          close={() => setEditing(false)}
          equipmentId={id}
          equipment={dossier.equipment}
          onSaved={(message) => {
            setEditing(false);
            setNotice(message);
            setRevision((value) => value + 1);
          }}
        />
      )}
      <Result state={state}>
        {dossier && (
          <>
            <ServiceSections
              items={[
                {
                  key: "profile",
                  label: "Thông tin thiết bị",
                  content: (
                    <div className="equipment-dossier-profile">
                      <div className="sd-stack">
                        <ServiceCard title="Thông tin thiết bị">
                          <ServiceFacts
                            items={[
                              {
                                label: "Ngày mua",
                                value: date(dossier.equipment.purchaseDate),
                              },
                              {
                                label: "Ngày đưa vào vận hành",
                                value: date(dossier.equipment.commissionedDate),
                              },
                              {
                                label: "Ngày bàn giao",
                                value: date(dossier.equipment.handoverDate),
                              },
                              {
                                label: "Ngày lắp đặt",
                                value: date(dossier.equipment.installationDate),
                              },
                            ]}
                          />
                          {Object.keys(
                            dossier.equipment.technicalSpecifications ?? {},
                          ).length > 0 && (
                            <section className="equipment-dossier-specifications">
                              <h3>Thông số kỹ thuật</h3>
                              <BusinessValues
                                data={dossier.equipment.technicalSpecifications}
                              />
                            </section>
                          )}
                          {missingFields.length > 0 && (
                            <ServiceNotice title="Hồ sơ còn thiếu thông tin">
                              <p>
                                {missingFields
                                  .map((field) => serviceLabels[field] ?? field)
                                  .join(", ")}
                              </p>
                            </ServiceNotice>
                          )}
                        </ServiceCard>
                        {sellerImport && (
                          <ServiceCard title="Dữ liệu bàn giao từ bên bán">
                            <ServiceFacts
                              items={[
                                {
                                  label: "Hình thức giao",
                                  value:
                                    sellerImport.deliveryMethod === "STORE"
                                      ? "Tại nơi bán"
                                      : sellerImport.deliveryMethod ===
                                          "CUSTOMER_SITE"
                                        ? "Tại cơ sở khách hàng"
                                        : "Chưa ghi nhận",
                                },
                                {
                                  label: "Trạng thái theo file",
                                  value:
                                    sellerImport.handoverStatus === "DELIVERED"
                                      ? "Đã giao"
                                      : sellerImport.handoverStatus ===
                                          "PENDING"
                                        ? "Chờ giao"
                                        : "Chưa ghi nhận",
                                },
                                {
                                  label: "Chứng từ",
                                  value: asText(sellerImport.documentNo),
                                  hint: sellerImport.documentDate,
                                },
                                {
                                  label: "Bảo hành bên bán",
                                  value:
                                    sellerImport.warrantyStatus === "YES"
                                      ? "Có"
                                      : sellerImport.warrantyStatus === "NO"
                                        ? "Không có"
                                        : "Chưa rõ",
                                },
                                {
                                  label: "Cam kết bảo trì",
                                  value:
                                    sellerImport.maintenanceStatus === "YES"
                                      ? "Có"
                                      : sellerImport.maintenanceStatus === "NO"
                                        ? "Không có"
                                        : "Chưa rõ",
                                  hint: sellerImport.maintenanceCount
                                    ? `${sellerImport.maintenanceCount} lần`
                                    : undefined,
                                },
                                ...(sellerImport.maintenanceDates
                                  ? [
                                      {
                                        label: "Ngày bảo trì theo cam kết",
                                        value: sellerImport.maintenanceDates,
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </ServiceCard>
                        )}
                        {canManageEquipment && id && (
                          <EquipmentResponsibility key={id} id={id} />
                        )}
                        {(canManageEquipment || canPrintAsCustomer) && id && (
                          <DossierQr
                            key={id}
                            equipmentId={id}
                            assetCode={asText(dossier.equipment.assetCode)}
                            customerView={canPrintAsCustomer}
                          />
                        )}
                        {canManageEquipment &&
                          dossier.equipment.status === "RETIRED" && (
                            <p className="equipment-dossier-hint">
                              Thiết bị đã ngừng sử dụng. Không thể cập nhật hồ
                              sơ.
                            </p>
                          )}
                      </div>
                      <div className="sd-stack">
                        <ServiceCard title="Khách hàng và vị trí">
                          <ServiceFacts
                            items={[
                              {
                                label: "Khách hàng",
                                value: (
                                  <Source section={dossier.customer}>
                                    {(row) => (
                                      <>
                                        {asText(row.name)}
                                        {Boolean(row.address) && (
                                          <small>{asText(row.address)}</small>
                                        )}
                                      </>
                                    )}
                                  </Source>
                                ),
                              },
                              {
                                label: "Cơ sở",
                                value: (
                                  <Source section={dossier.site}>
                                    {(row) => (
                                      <>
                                        {asText(row.name)}
                                        {typeof row.address === "string" &&
                                          row.address.trim() && (
                                            <small>{row.address.trim()}</small>
                                          )}
                                      </>
                                    )}
                                  </Source>
                                ),
                              },
                              ...(dossier.location.status === "AVAILABLE" &&
                              (!dossier.location.data ||
                                !dossier.location.data.name)
                                ? []
                                : [
                                    {
                                      label: "Vị trí lắp đặt",
                                      value: (
                                        <Source section={dossier.location}>
                                          {(row) => asText(row.name)}
                                        </Source>
                                      ),
                                    },
                                  ]),
                              {
                                label: "Vị trí hiện tại",
                                value:
                                  (
                                    dossier.equipment.locationDisplay as {
                                      name?: string;
                                    } | null
                                  )?.name ||
                                  (dossier.equipment.locationId
                                    ? "Chưa tải được tên vị trí"
                                    : "Chưa gán vị trí"),
                              },
                              ...(dossier.equipment.lastMovedAt
                                ? [
                                    {
                                      label: "Đổi vị trí gần nhất",
                                      value: new Date(
                                        String(dossier.equipment.lastMovedAt),
                                      ).toLocaleString("vi-VN"),
                                    },
                                  ]
                                : []),
                            ]}
                          />
                          <section className="equipment-dossier-contacts">
                            <h3>Người liên hệ</h3>
                            <Source section={dossier.contacts}>
                              {(rows) =>
                                rows.length ? (
                                  <ul className="equipment-dossier-contact-list">
                                    {rows.map((row) => (
                                      <li key={String(row.id)}>
                                        <strong>{asText(row.name)}</strong>
                                        {Boolean(row.phone) && (
                                          <a href={`tel:${row.phone}`}>
                                            {asText(row.phone)}
                                          </a>
                                        )}
                                        {Boolean(row.email) && (
                                          <>
                                            <a href={`mailto:${row.email}`}>
                                              {asText(row.email)}
                                            </a>
                                          </>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <p className="equipment-dossier-hint">
                                    Chưa có người liên hệ được ghi nhận.
                                  </p>
                                )
                              }
                            </Source>
                          </section>
                        </ServiceCard>
                      </div>
                    </div>
                  ),
                },
                {
                  key: "services",
                  label: "Dịch vụ",
                  content: (
                    <div className="sd-stack">
                      <ServiceCard title="Yêu cầu dịch vụ" flushBody>
                        <Source section={dossier.requests}>
                          {(page) => (
                            <>
                              <DossierRecords
                                items={page.items}
                                label="Yêu cầu dịch vụ"
                                path={
                                  base === "/portal"
                                    ? "/portal/requests"
                                    : "/app/service-requests"
                                }
                              />
                              <Link
                                className="ws-text-link equipment-section-link"
                                to={`${base}/equipment/${id}/service-requests`}
                              >
                                Xem tất cả ({page.total})
                              </Link>
                            </>
                          )}
                        </Source>
                      </ServiceCard>
                      <ServiceCard title="Lệnh công việc" flushBody>
                        <Source section={dossier.workOrders}>
                          {(page) => (
                            <>
                              <DossierRecords
                                items={page.items}
                                label="Lệnh công việc"
                                path={`${base}/work-orders`}
                                equipmentId={id}
                              />
                              <Link
                                className="ws-text-link equipment-section-link"
                                to={`${base}/equipment/${id}/work-orders`}
                              >
                                Xem tất cả ({page.total})
                              </Link>
                            </>
                          )}
                        </Source>
                      </ServiceCard>
                    </div>
                  ),
                },
                {
                  key: "policy",
                  label: "Bảo hành & bảo trì",
                  content: (
                    <div className="sd-stack">
                      <div className="equipment-dossier-profile">
                        <ServiceCard title="Bảo hành">
                          <ServiceFacts
                            items={[
                              {
                                label: "Bảo hành theo lịch",
                                value: dossier.calendarCoverage?.result ? (
                                  <StatusBadge
                                    status={String(
                                      dossier.calendarCoverage.result,
                                    )}
                                    label={asText(
                                      statusLabel[
                                        String(dossier.calendarCoverage.result)
                                      ] ?? dossier.calendarCoverage.result,
                                    )}
                                  />
                                ) : (
                                  "Chưa có dữ liệu"
                                ),
                                hint: "Quyết định bảo hành của từng yêu cầu được lưu riêng khi xét duyệt.",
                              },
                            ]}
                          />
                          <section className="equipment-dossier-warranty-section">
                            <h3>Hồ sơ bảo hành</h3>
                            {dossier.warranties.length ? (
                              <ul className="equipment-dossier-warranties">
                                {dossier.warranties.map((w) => (
                                  <li key={String(w.id)}>
                                    <div className="equipment-dossier-warranty-heading">
                                      <strong>
                                        {statusLabel[String(w.warrantyType)] ??
                                          asText(w.warrantyType)}
                                      </strong>
                                      <StatusBadge
                                        status={String(w.status)}
                                        label={
                                          statusLabel[String(w.status)] ??
                                          asText(w.status)
                                        }
                                      />
                                    </div>
                                    <ServiceFacts
                                      items={[
                                        {
                                          label: "Từ ngày",
                                          value: date(w.startDate),
                                        },
                                        {
                                          label: "Đến ngày",
                                          value: date(w.endDate),
                                        },
                                      ]}
                                    />
                                    <Link
                                      className="ws-text-link"
                                      to={`${base}/warranties/${w.id}/history`}
                                    >
                                      Xem lịch sử bảo hành
                                    </Link>
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="equipment-dossier-hint">
                                Chưa có hồ sơ bảo hành được ghi nhận.
                              </p>
                            )}
                          </section>
                          {sellerImport && (
                            <ServiceFacts
                              items={[
                                {
                                  label: "Bảo hành bên bán",
                                  value:
                                    sellerImport.warrantyStatus === "YES"
                                      ? "Có"
                                      : sellerImport.warrantyStatus === "NO"
                                        ? "Không có"
                                        : "Chưa rõ",
                                },
                                {
                                  label: "Cam kết bảo trì",
                                  value:
                                    sellerImport.maintenanceStatus === "YES"
                                      ? "Có"
                                      : sellerImport.maintenanceStatus === "NO"
                                        ? "Không có"
                                        : "Chưa rõ",
                                  hint: sellerImport.maintenanceCount
                                    ? `${sellerImport.maintenanceCount} lần`
                                    : undefined,
                                },
                                ...(sellerImport.maintenanceDates
                                  ? [
                                      {
                                        label: "Ngày bảo trì theo cam kết",
                                        value: sellerImport.maintenanceDates,
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          )}
                        </ServiceCard>
                        <ServiceCard title="Bảo trì">
                          <div className="equipment-maintenance">
                            <EquipmentPlanningContextCard
                              equipmentId={id!}
                              onCommitted={() => setRevision((v) => v + 1)}
                            />
                            <Source section={dossier.maintenance}>
                              {(row) => (
                                <>
                                  <div
                                    className="equipment-maintenance-summary"
                                    role="group"
                                    aria-label="Tổng quan bảo trì"
                                  >
                                    <div>
                                      <span>Kỳ đến hạn kế tiếp</span>
                                      <strong>
                                        {date(
                                          (row.nextDue as Row | null)?.date,
                                        )}
                                      </strong>
                                    </div>
                                    <div
                                      data-warning={
                                        Number(row.overdueOpenTaskCount) > 0
                                      }
                                    >
                                      <span>Công việc quá hạn</span>
                                      <strong>
                                        {asText(row.overdueOpenTaskCount)}
                                      </strong>
                                    </div>
                                  </div>
                                  <h3>Tình trạng kế hoạch</h3>
                                  {Object.keys(
                                    (row.planCounts as Row | null) ?? {},
                                  ).length ? (
                                    <ul className="equipment-maintenance-plans">
                                      {Object.entries(
                                        (row.planCounts as Row | null) ?? {},
                                      ).map(([status, count]) => (
                                        <li key={status}>
                                          <span>
                                            {statusLabel[status] ?? status}
                                          </span>
                                          <span className="equipment-maintenance-count">
                                            {asText(count)}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  ) : (
                                    <p>Chưa có kế hoạch bảo trì.</p>
                                  )}
                                </>
                              )}
                            </Source>
                            <section
                              className="equipment-maintenance-activity"
                              aria-label="Lịch sử bảo trì"
                            >
                              <h3>Hoạt động gần đây</h3>
                              <Source section={dossier.maintenanceHistory}>
                                {(page) => (
                                  <>
                                    <HistoryRows items={page.items} compact />
                                    <div className="equipment-maintenance-links">
                                      <Link
                                        to={`${base}/equipment/${id}/maintenance-history`}
                                      >
                                        Xem toàn bộ lịch sử bảo trì (
                                        {page.total})
                                      </Link>
                                    </div>
                                  </>
                                )}
                              </Source>
                            </section>
                            {(profile?.userType !== "CUSTOMER" ||
                              profile.roles.includes("CUSTOMER_ADMIN")) && (
                              <nav
                                className="equipment-maintenance-links"
                                aria-label="Tra cứu bảo trì"
                              >
                                <Link
                                  to={`${base}/maintenance?equipmentId=${id}`}
                                >
                                  Xem kế hoạch và các kỳ bảo trì
                                </Link>
                              </nav>
                            )}
                          </div>
                        </ServiceCard>
                      </div>
                      {id && <AppliedPolicyPanel key={id} equipmentId={id} />}
                    </div>
                  ),
                },
                {
                  key: "service-parts",
                  label: "Phụ tùng",
                  content: id ? (
                    <EquipmentPartsHistory key={id} equipmentId={id} />
                  ) : null,
                },
                {
                  key: "history",
                  label: "Lịch sử",
                  content: (
                    <div className="sd-stack">
                      <ServiceCard title="Dịch vụ ghi nhận gần nhất">
                        <p>
                          {dossier.latestRecordedService.entry
                            ? date(
                                dossier.latestRecordedService.entry.occurredAt,
                              )
                            : "Chưa ghi nhận"}
                        </p>
                        <p>Dữ liệu có thể cập nhật chậm hơn lệnh công việc.</p>
                      </ServiceCard>
                      <ServiceNotice title="Phạm vi lịch sử được tổng hợp">
                        <p>
                          Gồm thay đổi hồ sơ thiết bị, trạng thái yêu cầu và kết
                          quả công việc đã đồng bộ. Phân công, nhật ký kỹ thuật
                          và trao đổi chi tiết nằm trong hồ sơ nguồn theo quyền
                          của bạn. Dữ liệu cũ có thể chưa đầy đủ; các nguồn có
                          thể cập nhật vào những thời điểm khác nhau.
                        </p>
                      </ServiceNotice>
                      <ServiceCard title="Dòng lịch sử">
                        <HistoryRows items={dossier.timelinePreview.items} />
                        <Link
                          className="ws-text-link equipment-section-link"
                          to={`${base}/equipment/${id}/timeline`}
                        >
                          Xem tất cả ({dossier.timelinePreview.total})
                        </Link>
                        {profile?.userType !== "CUSTOMER" &&
                          Boolean(dossier.equipment.modelId) && (
                            <Link
                              className="ws-text-link"
                              to={`/app/models/${dossier.equipment.modelId}/history`}
                            >
                              Lịch sử model
                            </Link>
                          )}
                      </ServiceCard>
                    </div>
                  ),
                },
              ]}
            />
          </>
        )}
      </Result>
    </div>
  );
}

const linkedPaths = {
  "service-requests": "service-requests",
  "work-orders": "work-orders",
  "maintenance-plans": "maintenance-plans",
  "maintenance-tasks": "maintenance-tasks",
} as const;
export function EquipmentFeedPage({
  kind,
}: {
  kind: keyof typeof linkedPaths;
}) {
  const { id } = useParams();
  const { pathname } = useLocation();
  const base = pathname.startsWith("/portal") ? "/portal" : "/app";
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const path = `/equipment/${id}/${linkedPaths[kind]}?page=${page}&pageSize=20${status && kind !== "maintenance-plans" && kind !== "maintenance-tasks" ? `&status=${encodeURIComponent(status)}` : ""}`;
  const state = useRemote<Section<Page<Row>>>(path, () => api.assetM2(path));
  return (
    <div className="m2-page">
      <ServiceHeader
        back={`${base}/equipment/${id}`}
        backLabel="Về hồ sơ thiết bị"
        title={
          {
            "service-requests": "Yêu cầu dịch vụ của thiết bị",
            "work-orders": "Lệnh công việc của thiết bị",
            "maintenance-plans": "Kế hoạch bảo trì của thiết bị",
            "maintenance-tasks": "Công việc bảo trì của thiết bị",
          }[kind]
        }
        description="Chọn một dòng để xem đầy đủ thông tin của hồ sơ liên quan."
      />
      {kind !== "maintenance-plans" && kind !== "maintenance-tasks" && (
        <label>
          Lọc trạng thái{" "}
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            {(kind === "work-orders"
              ? [
                  "CREATED",
                  "ASSIGNED",
                  "ACCEPTED",
                  "TRAVELLING",
                  "IN_PROGRESS",
                  "ON_HOLD",
                  "COMPLETED",
                  "CANCELLED",
                ]
              : [
                  "NEW",
                  "REVIEWING",
                  "AWAITING_INFO",
                  "ACCEPTED",
                  "AWAITING_CUSTOMER_APPROVAL",
                  "PROCESSING",
                  "RESOLVED",
                  "CLOSED",
                  "REJECTED",
                  "CANCELLED",
                ]
            ).map((key) => (
              <option key={key} value={key}>
                {statusLabel[key] ?? key}
              </option>
            ))}
          </select>
        </label>
      )}
      <Result state={state}>
        {state.value && (
          <Source section={state.value}>
            {(data) => (
              <>
                <LinkedRows
                  items={data.items}
                  type={
                    kind === "service-requests"
                      ? "request"
                      : kind === "work-orders"
                        ? "workorder"
                        : kind === "maintenance-plans"
                          ? "plan"
                          : "task"
                  }
                  equipmentId={id!}
                />
                <p>
                  Trang {page} · Tổng {data.total}
                </p>
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  Trước
                </button>
                <button
                  disabled={page * 20 >= data.total}
                  onClick={() => setPage(page + 1)}
                >
                  Sau
                </button>
              </>
            )}
          </Source>
        )}
      </Result>
    </div>
  );
}

type HistoryFilter = {
  equipmentId: string;
  customerId: string;
  siteId: string;
  actorId: string;
  eventType: string;
  referenceType: string;
  referenceId: string;
  from: string;
  to: string;
  sort: string;
};
const emptyHistoryFilter: HistoryFilter = {
  equipmentId: "",
  customerId: "",
  siteId: "",
  actorId: "",
  eventType: "",
  referenceType: "",
  referenceId: "",
  from: "",
  to: "",
  sort: "-occurredAt",
};
export function HistoryFeedPage({ equipmentId, embedded = false }: { equipmentId?: string; embedded?: boolean }) {
  const { pathname } = useLocation();
  const { profile } = useSession();
  const [draft, setDraft] = useState<HistoryFilter>(emptyHistoryFilter);
  const [filter, setFilter] = useState<HistoryFilter>(emptyHistoryFilter);
  const [page, setPage] = useState(1);
  const [advanced, setAdvanced] = useState(false);
  const invalidDraftRange = Boolean(
    draft.from && draft.to && draft.from > draft.to,
  );
  const activeFilterCount = Object.entries(filter).filter(
    ([key, value]) =>
      Boolean(value) &&
      key !== "sort" &&
      !(equipmentId && key === "equipmentId"),
  ).length;
  const params = new URLSearchParams({ page: String(page), pageSize: "20" });
  for (const [key, value] of Object.entries(filter))
    if (value && !(equipmentId && key === "equipmentId"))
      params.set(
        key,
        key === "from" || key === "to" ? vietnamInstant(value) : value,
      );
  const path = equipmentId
    ? `/equipment/${equipmentId}/timeline?${params}`
    : `/equipment-history?${params}`;
  const state = useRemote<Page<Row>>(path, () => api.assetM2(path));
  const fields: [keyof HistoryFilter, string][] = [
    ["equipmentId", "ID thiết bị"],
    ["customerId", "ID khách hàng"],
    ["siteId", "ID địa điểm"],
    ["actorId", "Người thực hiện"],
    ["eventType", "Loại sự kiện"],
    ["referenceType", "Loại tham chiếu"],
    ["referenceId", "ID tham chiếu"],
  ];
  const base = pathname.startsWith("/portal") ? "/portal" : "/app";
  const historyDescription =
    "Các sự kiện đã ghi nhận từ hồ sơ thiết bị, bàn giao, bảo hành và lịch sử dịch vụ. Phạm vi này không bao gồm toàn bộ nhật ký của mọi phân hệ.";
  return (
    <div className="m2-page equipment-history-page">
      {embedded ? null : equipmentId ? (
        <ServiceHeader
          back={`${base}/equipment/${equipmentId}`}
          backLabel="Về hồ sơ thiết bị"
          title="Lịch sử thiết bị"
          description={historyDescription}
        />
      ) : (
        <PageHeading
          title={
            profile?.roles.includes("SERVICE_MANAGER")
              ? "Lịch sử sự kiện"
              : "Lịch sử thiết bị"
          }
          description={historyDescription}
        />
      )}
      <section className="ws-card equipment-history-filters">
        <div className="ws-card-header">
          <div>
            <h2>Tra cứu lịch sử</h2>
            <p className="equipment-history-filter-summary">
              {activeFilterCount
                ? `Đang áp dụng ${activeFilterCount} điều kiện lọc`
                : "Đang hiển thị toàn bộ lịch sử trong phạm vi tài khoản"}
            </p>
          </div>
          <div className="equipment-history-filter-controls">
            {(activeFilterCount > 0 || filter.sort !== "-occurredAt") && (
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() => {
                  setDraft({ ...emptyHistoryFilter });
                  setFilter({ ...emptyHistoryFilter });
                  setPage(1);
                }}
              >
                Xóa bộ lọc
              </button>
            )}
            <button
              type="button"
              className="ws-button ws-button--secondary"
              aria-expanded={advanced}
              aria-controls="equipment-history-advanced"
              onClick={() => setAdvanced((value) => !value)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {advanced ? "Đóng bộ lọc" : "Lọc nâng cao"}
              {activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
            </button>
          </div>
        </div>
        {advanced && (
          <form
            id="equipment-history-advanced"
            className="equipment-history-filter-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (invalidDraftRange) return;
              setFilter({ ...draft });
              setPage(1);
              setAdvanced(false);
            }}
          >
            <div className="equipment-history-filter-grid">
              {fields
                .filter(
                  ([key]) =>
                    !(equipmentId && key === "equipmentId") &&
                    !(
                      key === "actorId" &&
                      !profile?.roles.includes("TENANT_ADMIN")
                    ) &&
                    !(
                      profile?.roles.includes("SERVICE_MANAGER") &&
                      ["actorId", "referenceId", "referenceType"].includes(key)
                    ),
                )
                .map(([key, label]) =>
                  ["equipmentId", "customerId", "siteId", "actorId"].includes(
                    key,
                  ) ? (
                    <div className="equipment-history-picker" key={key}>
                      <EntityPicker
                        label={
                          key === "equipmentId"
                            ? "Thiết bị"
                            : key === "customerId"
                              ? "Khách hàng"
                              : key === "actorId"
                                ? "Người thực hiện"
                                : "Địa điểm"
                        }
                        area={
                          key === "equipmentId"
                            ? "assetM2"
                            : key === "actorId"
                              ? "identity"
                              : "organization"
                        }
                        path={
                          key === "equipmentId"
                            ? "/equipment"
                            : key === "customerId"
                              ? "/customers"
                              : key === "actorId"
                                ? "/users"
                                : draft.customerId
                                  ? `/customers/${draft.customerId}/sites`
                                  : null
                        }
                        selected={draft[key]}
                        onChange={(id) =>
                          setDraft((current) => ({
                            ...current,
                            [key]: id,
                            ...(key === "customerId"
                              ? {
                                  siteId: "",
                                  ...(!equipmentId ? { equipmentId: "" } : {}),
                                }
                              : {}),
                          }))
                        }
                      />
                    </div>
                  ) : (
                    <label className="ws-label" key={key}>
                      {label}
                      {key === "referenceId" ? (
                        <input
                          type="text"
                          maxLength={36}
                          pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
                          placeholder="ID hồ sơ nguồn (nếu có)"
                          value={draft[key]}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              [key]: event.target.value.trim(),
                            }))
                          }
                        />
                      ) : (
                        <select
                          value={draft[key]}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              [key]: event.target.value,
                            }))
                          }
                        >
                          <option value="">Tất cả</option>
                          {Object.entries(
                            key === "referenceType"
                              ? {
                                  EQUIPMENT: "Thiết bị",
                                  EQUIPMENT_MODEL: "Model thiết bị",
                                  WARRANTY: "Bảo hành",
                                  EQUIPMENT_HANDOVER: "Bàn giao",
                                  EQUIPMENT_REGISTRATION: "Đăng ký thiết bị",
                                  SERVICE_REQUEST: "Yêu cầu dịch vụ",
                                  WORK_ORDER: "Lệnh công việc",
                                  MAINTENANCE_PLAN: "Kế hoạch bảo trì",
                                  MAINTENANCE_TASK: "Công việc bảo trì",
                                }
                              : historyEventLabel,
                          ).map(([code, label]) => (
                            <option key={code} value={code}>
                              {label}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                  ),
                )}
              {(["from", "to"] as const).map((key) => (
                <label className="ws-label" key={key}>
                  {key === "from" ? "Từ thời điểm" : "Đến thời điểm"}
                  <input
                    type="datetime-local"
                    value={draft[key]}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        [key]: event.target.value,
                      }))
                    }
                  />
                </label>
              ))}
              <label className="ws-label">
                Sắp xếp
                <select
                  value={draft.sort}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      sort: event.target.value,
                    }))
                  }
                >
                  <option value="-occurredAt">Mới nhất</option>
                  <option value="occurredAt">Cũ nhất</option>
                </select>
              </label>
            </div>
            <div className="equipment-history-filter-actions">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() => {
                  setDraft({ ...filter });
                  setAdvanced(false);
                }}
              >
                Hủy thay đổi
              </button>
              <button type="submit" className="ws-button">
                Áp dụng bộ lọc
              </button>
            </div>
            {invalidDraftRange && (
              <p className="m1-error" role="alert">
                Thời điểm bắt đầu phải trước hoặc bằng thời điểm kết thúc.
              </p>
            )}
          </form>
        )}
      </section>
      <section className="ws-card equipment-history-results">
        <div className="ws-card-header">
          <div>
            <h2>Lịch sử thiết bị</h2>
            <p>
              {filter.sort === "occurredAt"
                ? "Cũ nhất trước"
                : "Mới nhất trước"}{" "}
              · Thời gian hiển thị theo Việt Nam
            </p>
          </div>
          <span className="ws-pill">{state.value?.total ?? "—"} hoạt động</span>
        </div>
        <Result state={state}>
          {state.value && (
            <>
              {state.value.items.length ? (
                <HistoryTable
                  items={state.value.items}
                  label="Bảng lịch sử thiết bị"
                  eventLabel={eventLabel}
                  showCustomer={
                    !equipmentId && profile?.userType === "TENANT_STAFF"
                  }
                />
              ) : (
                <div className="equipment-empty-state">
                  <strong>Không có lịch sử phù hợp</strong>
                  <span>
                    Thử mở rộng khoảng thời gian hoặc bỏ bớt điều kiện lọc.
                  </span>
                </div>
              )}
              <Pagination
                page={page}
                total={state.value.total}
                onChange={setPage}
              />
            </>
          )}
        </Result>
      </section>
    </div>
  );
}

export function ResourceHistoryPage({ kind }: { kind: "model" | "warranty" }) {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const [draft, setDraft] = useState({ eventType: "", from: "", to: "" });
  const [filter, setFilter] = useState(draft);
  const path =
    kind === "model"
      ? `/equipment-models/${id}/history`
      : `/warranties/${id}/history`;
  const params = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (kind === "warranty") {
    if (filter.eventType) params.set("eventType", filter.eventType);
    if (filter.from) params.set("from", new Date(filter.from).toISOString());
    if (filter.to) params.set("to", new Date(filter.to).toISOString());
  }
  const query = `${path}?${params}`;
  const state = useRemote<Row>(query, () => api.assetM2(query));
  const history = state.value?.history as Page<Row> | undefined;
  return (
    <div className="m2-page">
      <h1>Lịch sử {kind === "model" ? "Model" : "bảo hành"}</h1>
      {kind === "warranty" && (
        <form
          className="m2-filters"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter(draft);
            setPage(1);
          }}
        >
          <label>
            Loại sự kiện
            <input
              value={draft.eventType}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  eventType: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Từ
            <input
              type="datetime-local"
              value={draft.from}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  from: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Đến
            <input
              type="datetime-local"
              value={draft.to}
              onChange={(event) =>
                setDraft((current) => ({ ...current, to: event.target.value }))
              }
            />
          </label>
          <button type="submit">Áp dụng bộ lọc</button>
        </form>
      )}
      <Result state={state}>
        {history && (
          <>
            <HistoryRows items={history.items} />
            {state.value?.legacyHistoryMayBeIncomplete && (
              <p>Lịch sử trước khi bật ghi nhận có thể chưa đầy đủ.</p>
            )}
            <Pagination page={page} total={history.total} onChange={setPage} />
          </>
        )}
      </Result>
    </div>
  );
}

export function WorkOrderListPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const path = `/work-orders?page=${page}&pageSize=20${status ? `&status=${encodeURIComponent(status)}` : ""}`;
  const state = useRemote<Page<Row>>(path, () => api.workorders(path));
  return (
    <div className="m2-page">
      <h1>Lệnh công việc</h1>
      <label>
        Trạng thái{" "}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả</option>
          {[
            "CREATED",
            "ASSIGNED",
            "ACCEPTED",
            "TRAVELLING",
            "IN_PROGRESS",
            "ON_HOLD",
            "COMPLETED",
            "CANCELLED",
          ].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <Result state={state}>
        {state.value && (
          <>
            <LinkedRows
              items={state.value.items}
              type="workorder"
              equipmentId=""
            />
            <p>
              Trang {page} · Tổng {state.value.total}
            </p>
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Trước
            </button>
            <button
              disabled={page * 20 >= state.value.total}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </>
        )}
      </Result>
    </div>
  );
}

function WorkOrderControls({
  order,
  id,
  refresh,
}: {
  order: Row;
  id: string;
  refresh: () => void;
}) {
  const sessionGeneration = getSessionGeneration();
  const actions = Array.isArray(order.allowedActions)
    ? (order.allowedActions as string[])
    : [];
  const [technicianId, setTechnicianId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [report, setReport, reportDraft] = useFormDraft(`work-report:${id}`, {
    problemDescription: "",
    rootCause: "",
    solution: "",
    result: "RESOLVED",
    customerSummary: "",
    remainingWork: "",
    submissionPending: false,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const performing = useRef(false);
  const technicians = useRemote<Page<Row>>(
    `wo-technicians:${actions.includes("assign")}`,
    () =>
      actions.includes("assign")
        ? api.workorders("/technicians?page=1&pageSize=100")
        : Promise.resolve({ items: [], total: 0, page: 1, pageSize: 100 }),
  );
  async function perform(path: string, method: string, body?: unknown) {
    if (
      getSessionGeneration() !== sessionGeneration ||
      performing.current ||
      report.submissionPending
    )
      return;
    performing.current = true;
    if (path === "/complete")
      reportDraft.save({ ...report, submissionPending: true });
    setBusy(true);
    setError("");
    try {
      await api.workorders(`/work-orders/${id}${path}`, { method, body });
      if (getSessionGeneration() === sessionGeneration) {
        if (path === "/complete") reportDraft.clear();
        refresh();
      }
    } catch (cause) {
      if (getSessionGeneration() !== sessionGeneration) return;
      if (
        cause instanceof ApiError &&
        cause.status < 500 &&
        ![401, 408].includes(cause.status)
      )
        reportDraft.save({ ...report, submissionPending: false });
      setError(
        cause instanceof ApiError ? workOrderActionError(cause) : String(cause),
      );
      if (cause instanceof ApiError && cause.status === 409) refresh();
    } finally {
      performing.current = false;
      setBusy(false);
    }
  }
  const transitions: {
    action: string;
    path: string;
    label: string;
    body?: unknown;
  }[] = [
    { action: "accept", path: "/accept", label: "Nhận lệnh", body: {} },
    {
      action: "reject",
      path: "/reject",
      label: "Từ chối phân công",
      body: { reason },
    },
    {
      action: "start-travel",
      path: "/start-travel",
      label: "Bắt đầu di chuyển",
      body: {},
    },
    { action: "start", path: "/start", label: "Bắt đầu công việc", body: {} },
    { action: "hold", path: "/hold", label: "Tạm dừng", body: { reason } },
    {
      action: "resume",
      path: "/resume",
      label: "Tiếp tục công việc",
      body: {},
    },
    {
      action: "complete",
      path: "/complete",
      label: "Hoàn tất và gửi báo cáo",
      body: {
        problemDescription: report.problemDescription,
        rootCause: report.rootCause,
        solution: report.solution,
        result: report.result,
        customerSummary: [
          report.customerSummary,
          report.result !== "RESOLVED" && report.remainingWork
            ? `Phần còn lại / phối hợp tiếp: ${report.remainingWork}`
            : "",
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    },
    {
      action: "cancel",
      path: "/cancel",
      label: "Hủy Work Order",
      body: { reason, cancelServiceRequest: false },
    },
  ];
  if (
    !actions.some((action) =>
      [
        "assign",
        "update",
        "cancel",
        "accept",
        "reject",
        "start-travel",
        "start",
        "hold",
        "resume",
        "complete",
      ].includes(action),
    )
  )
    return null;
  return (
    <Card title="Thao tác Work Order">
      {report.submissionPending && (
        <p role="alert">
          Lần gửi báo cáo trước chưa xác định kết quả. Đọc lại hồ sơ trước khi
          thao tác thêm; bản nháp vẫn được giữ.
        </p>
      )}
      {report.submissionPending && (
        <button type="button" disabled={busy} onClick={refresh}>
          Kiểm tra trạng thái lệnh
        </button>
      )}
      {error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
      {actions.includes("assign") && (
        <form
          className="m2-editor"
          onSubmit={(event) => {
            event.preventDefault();
            void perform("/assign", "POST", { technicianId });
          }}
        >
          <label>
            Kỹ thuật viên{" "}
            <select
              required
              value={technicianId}
              onChange={(event) => setTechnicianId(event.target.value)}
            >
              <option value="">Chọn kỹ thuật viên</option>
              {technicians.value?.items
                .filter(
                  (row) => row.status === "AVAILABLE" || row.status === "BUSY",
                )
                .map((row) => (
                  <option key={String(row.id)} value={String(row.id)}>
                    {technicianName(row.fullName, row.employeeCode)} ·{" "}
                    {asText(row.status)}
                  </option>
                ))}
            </select>
          </label>
          {technicians.error && <p role="alert">{technicians.error}</p>}
          <button disabled={busy || technicians.loading}>
            {order.currentTechnicianId ? "Phân công lại" : "Phân công"}
          </button>
        </form>
      )}
      {actions.includes("update") && (
        <form
          className="m2-editor"
          onSubmit={(event) => {
            event.preventDefault();
            if (!start && !end) {
              setError("Nhập ít nhất một mốc thời gian.");
              return;
            }
            if (start && end && new Date(end) <= new Date(start)) {
              setError("Giờ kết thúc phải sau giờ bắt đầu.");
              return;
            }
            void perform("", "PATCH", {
              ...(start ? { scheduledStart: vietnamInstant(start) } : {}),
              ...(end ? { scheduledEnd: vietnamInstant(end) } : {}),
            });
          }}
        >
          <label>
            Bắt đầu dự kiến{" "}
            <input
              type="datetime-local"
              value={start}
              onChange={(event) => setStart(event.target.value)}
            />
          </label>
          <label>
            Kết thúc dự kiến{" "}
            <input
              type="datetime-local"
              value={end}
              onChange={(event) => setEnd(event.target.value)}
            />
          </label>
          <button disabled={busy}>Lưu lịch dự kiến</button>
          <p>Để trống mốc không cần thay đổi.</p>
        </form>
      )}
      {actions.some((action) =>
        ["reject", "hold", "cancel"].includes(action),
      ) && (
        <label>
          Lý do thao tác
          <input
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
      )}
      {actions.includes("complete") && (
        <fieldset
          className="m2-editor"
          disabled={busy || report.submissionPending}
        >
          <legend>Báo cáo dịch vụ bắt buộc khi hoàn tất</legend>
          <p role="status">
            {reportDraft.saved === false
              ? "Nháp chưa lưu được trên trình duyệt; sao chép nội dung trước khi rời."
              : "Nháp được giữ trong tab này theo tài khoản và lệnh, tối đa 12 giờ. Chưa gửi cho khách."}
          </p>
          <label>
            Mô tả sự cố
            <textarea
              rows={4}
              required
              maxLength={5000}
              value={report.problemDescription}
              onChange={(event) =>
                setReport({ ...report, problemDescription: event.target.value })
              }
            />
          </label>
          <label>
            Nguyên nhân
            <textarea
              rows={3}
              maxLength={5000}
              value={report.rootCause}
              onChange={(event) =>
                setReport({ ...report, rootCause: event.target.value })
              }
            />
          </label>
          <label>
            Giải pháp
            <textarea
              rows={4}
              required
              maxLength={5000}
              value={report.solution}
              onChange={(event) =>
                setReport({ ...report, solution: event.target.value })
              }
            />
          </label>
          <label>
            Kết quả
            <select
              value={report.result}
              onChange={(event) =>
                setReport({ ...report, result: event.target.value })
              }
            >
              <option value="RESOLVED">Đã xử lý</option>
              <option value="PARTIALLY_RESOLVED">Xử lý một phần</option>
              <option value="UNRESOLVED">Chưa xử lý được</option>
            </select>
          </label>
          <label>
            Tóm tắt hiển thị khách hàng
            <textarea
              rows={4}
              required
              maxLength={1500}
              value={report.customerSummary}
              onChange={(event) =>
                setReport({ ...report, customerSummary: event.target.value })
              }
            />
          </label>
          {report.result !== "RESOLVED" && (
            <label>
              Phần chưa giải quyết / bước cần phối hợp
              <textarea
                required
                rows={3}
                maxLength={400}
                value={report.remainingWork}
                onChange={(event) =>
                  setReport({ ...report, remainingWork: event.target.value })
                }
              />
            </label>
          )}
          <details>
            <summary>Xem trước nội dung khách sẽ đọc</summary>
            <h3>{serviceLabels[report.result]}</h3>
            <p>{report.customerSummary || "Chưa có tóm tắt."}</p>
            {report.result !== "RESOLVED" && (
              <p>
                Phần còn lại:{" "}
                {report.remainingWork || "Cần bổ sung trước khi gửi."}
              </p>
            )}
            <p>
              Nguyên nhân và ghi chú nội bộ không tự trở thành nội dung công bố
              cho khách.
            </p>
          </details>
        </fieldset>
      )}
      {actions.includes("cancel") && Boolean(order.serviceRequestId) && <p>Hủy lệnh vẫn giữ yêu cầu dịch vụ để điều phối lại.</p>}
      <div className="m1-actions">
        {transitions
          .filter(({ action }) => actions.includes(action))
          .map(({ action, path, label, body }) => (
            <button
              key={action}
              disabled={
                busy ||
                report.submissionPending ||
                (["reject", "hold", "cancel"].includes(action) &&
                  !reason.trim()) ||
                (action === "complete" &&
                  (!report.problemDescription.trim() ||
                    !report.solution.trim() ||
                    !report.customerSummary.trim() ||
                    (report.result !== "RESOLVED" &&
                      !report.remainingWork.trim())))
              }
              onClick={() =>
                void perform(
                  path,
                  "POST",
                  action === "cancel" ||
                    action === "reject" ||
                    action === "hold"
                    ? {
                        ...(body as Record<string, unknown>),
                        reason: reason.trim(),
                      }
                    : body,
                )
              }
            >
              {busy ? "Đang xử lý…" : label}
            </button>
          ))}
      </div>
    </Card>
  );
}

export function WorkOrderPage() {
  const { profile } = useSession();
  const { id } = useParams();
  const [revision, setRevision] = useState(0);
  const state = useRemote<Row>(`wo:${id}:${revision}`, () =>
    api.workorders(`/work-orders/${id}`),
  );
  const detail = useRemote<Section<Row>>(
    `wo-dossier:${id}:${state.value?.equipmentId}:${revision}`,
    () =>
      state.value?.equipmentId
        ? api.assetM2(`/equipment/${state.value.equipmentId}/work-orders/${id}`)
        : Promise.resolve({ status: "NOT_FOUND", data: null }),
  );
  const assignment = state.value?.currentAssignment as Row | null | undefined;
  const canUploadEvidence = Boolean(profile?.roles.includes("TECHNICIAN") && profile.id &&
    assignment?.technicianUserId === profile.id && assignment?.status === "ACCEPTED" &&
    ["ACCEPTED", "TRAVELLING", "IN_PROGRESS", "ON_HOLD"].includes(String(state.value?.status)));
  return (
    <div className="m2-page sd-page">
      <ServiceHeader
        back="/app/work-orders"
        backLabel="Công việc của tôi"
        code={asText(state.value?.workOrderNo ?? "LỆNH CÔNG VIỆC")}
        title={asText(state.value?.title ?? "Chi tiết công việc")}
        description="Nhận đúng thiết bị và địa điểm, thực hiện checklist, ghi nhận kết quả và bằng chứng."
        status={state.value?.status}
      />
      {state.value && (
        <TechnicianOrderContext order={state.value} revision={revision} />
      )}
      <Result state={state}>
        {state.value && (
          <Card title="Lệnh công việc">
            <Fields
              row={state.value}
              fields={[
                ["title", "Tiêu đề"],
                ["status", "Trạng thái"],
                ["priority", "Ưu tiên"],
                ["type", "Loại"],
                ["scheduledStart", "Bắt đầu dự kiến"],
                ["scheduledEnd", "Kết thúc dự kiến"],
                ["currentTechnicianId", "Kỹ thuật viên hiện tại"],
              ]}
            />
            <p>{asText(state.value.description)}</p>
            <p>Khung giờ dự kiến chưa phải lịch hẹn đã xác nhận.</p>
            <WorkOrderLocation order={state.value} />
            <ServiceNotice title="Thực hiện theo công việc được giao">
              <p>
                Các thao tác được phép nằm dưới hồ sơ. Khi báo cáo kết quả một
                phần hoặc chưa xử lý được, ghi rõ phần còn lại và nội dung cần
                phối hợp cho khách hàng.
              </p>
            </ServiceNotice>
            {Boolean(state.value.serviceRequestId) && (
              <Link
                to={`/app/service-requests/${state.value.serviceRequestId}`}
              >
                Mở yêu cầu dịch vụ
              </Link>
            )}
          </Card>
        )}
      </Result>
      {state.value && id && (
        <WorkOrderChecklist
          key={id + ":checklist"}
          id={id}
          changed={() => setRevision((v) => v + 1)}
        />
      )}
      {state.value && id && (
        <div className="sq-report">
          <AttachmentsPanel key={id} kind="WORK_ORDER" workOrderId={id} refreshKey={revision}
            title="Ảnh hiện trường và tệp công việc" canUpload={canUploadEvidence} />
        </div>
      )}
      {state.value && id && (
        <WorkOrderControls
          key={id}
          order={state.value}
          id={id}
          refresh={() => setRevision((value) => value + 1)}
        />
      )}
      <Result state={detail}>
        {detail.value && (
          <Source section={detail.value}>
            {(row) => (
              <div className="m2-grid">
                <Card title="Lịch sử phân công">
                  <Source section={row.assignments as Section<Row[]>}>
                    {(items) =>
                      items.length ? (
                        <ul className="m2-linked-list">
                          {items.map((item) => (
                            <li key={String(item.id)}>
                              <span>
                                <Link
                                  to={`/app/technicians/${item.technicianId}`}
                                >
                                  {technicianName(
                                    item.technicianName,
                                    item.technicianEmployeeCode,
                                  )}
                                </Link>{" "}
                                · {asText(item.status)}
                              </span>
                              <span>
                                Giao {date(item.assignedAt)} · Nhận{" "}
                                {date(item.acceptedAt)} · Gỡ{" "}
                                {date(item.unassignedAt)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>Chưa phân công.</p>
                      )
                    }
                  </Source>
                </Card>
                <Card title="Thay đổi trạng thái">
                  <Source section={row.history as Section<Row[]>}>
                    {(items) => <HistoryRows items={items} />}
                  </Source>
                </Card>
                <Card title="Nhật ký công việc">
                  <Source section={row.logs as Section<Row[]>}>
                    {(items) =>
                      items.length ? (
                        <ul className="m1-timeline">
                          {items.map((item) => (
                            <li key={String(item.id)}>
                              <strong>{asText(item.eventType)}</strong> ·{" "}
                              {date(item.createdAt)}
                              <p>
                                Người thực hiện:{" "}
                                {displayName("user", { name: item.actorName })}
                              </p>
                              {Boolean(item.note) && <p>{asText(item.note)}</p>}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>Chưa có nhật ký.</p>
                      )
                    }
                  </Source>
                </Card>
                <Card title="Báo cáo dịch vụ">
                  <Source section={row.report as Section<Row>}>
                    {(report) => (
                      <>
                        <Fields
                          row={report}
                          fields={[
                            ["result", "Kết quả"],
                            ["problemDescription", "Sự cố"],
                            ["rootCause", "Nguyên nhân"],
                            ["solution", "Giải pháp"],
                            ["customerSummary", "Tóm tắt cho khách hàng"],
                            ["submittedAt", "Ngày nộp"],
                          ]}
                        />
                        {id && (
                          <AttachmentsPanel
                            kind="SERVICE_REPORT"
                            canUpload={state.value?.status === "COMPLETED" &&
                              Boolean(profile?.id && profile.roles.includes("TECHNICIAN") &&
                                (row.assignments as Section<Row[]> | undefined)?.data?.some(item =>
                                  item.technicianUserId === profile.id && item.technicianId === report.technicianId))}
                            workOrderId={id}
                          />
                        )}
                      </>
                    )}
                  </Source>
                </Card>
              </div>
            )}
          </Source>
        )}
      </Result>
    </div>
  );
}

export function RequestDossierExtras({
  equipmentId,
  requestId,
  revision,
}: {
  equipmentId: string;
  requestId: string;
  revision: number;
}) {
  const state = useRemote<Section<Row>>(
    `request-dossier:${equipmentId}:${requestId}:${revision}`,
    () =>
      api.assetM2(`/equipment/${equipmentId}/service-requests/${requestId}`),
  );
  return (
    <ServiceCard
      title="Quyết định bảo hành và dự toán"
      description="Đối chiếu kết luận đã lưu trên yêu cầu với thời hạn bảo hành hiện tại."
    >
      <Result state={state}>
        {state.value && (
          <Source section={state.value}>
            {(data) => (
              <div className="sd-stack request-policy-summary">
                <ServiceFacts
                  items={[
                    {
                      label: "Bảo hành khi xét duyệt",
                      value:
                        statusLabel[
                          String((data.warrantyCheck as Row | null)?.result)
                        ] ??
                        asText((data.warrantyCheck as Row | null)?.result),
                    },
                    {
                      label: "Bảo hành theo lịch hiện tại",
                      value:
                        statusLabel[
                          String(
                            (data.calendarCoverageNow as Row | null)
                              ?.result,
                          )
                        ] ??
                        asText(
                          (data.calendarCoverageNow as Row | null)?.result,
                        ),
                    },
                    {
                      label: "Đang chờ",
                      value:
                        serviceLabels[
                          String((data.request as Row | null)?.waitingFor)
                        ] ?? "Không có bước chờ",
                    },
                    {
                      label: "Kết quả",
                      value:
                        serviceLabels[
                          String(
                            (data.request as Row | null)?.resolutionResult,
                          )
                        ] ??
                        asText(
                          (data.request as Row | null)?.resolutionResult,
                        ),
                    },
                  ]}
                />
                <ServiceNotice title="Phân biệt thời hạn và quyết định bảo hành">
                  Hai giá trị có thể khác nhau vì quyết định yêu cầu được
                  lưu tại thời điểm xét duyệt.
                </ServiceNotice>
                <section className="request-policy-result">
                  <h3>Tóm tắt cho khách hàng</h3>
                  <p>
                    {asText(
                      (data.request as Row | null)?.resolutionSummary,
                    )}
                  </p>
                </section>
                <section className="request-estimate-history">
                  <h3>Các phiên bản dự toán</h3>
                  <Source section={data.estimates as Section<Row[]>}>
                    {(revisions) =>
                      revisions.length ? (
                        <ul className="request-estimate-revisions">
                          {revisions.map((estimate) => (
                            <li key={String(estimate.id)}>
                              <header>
                                <strong>
                                  Bản {asText(estimate.revisionNo)}
                                </strong>
                                <StatusBadge
                                  status={String(estimate.status ?? "")}
                                  label={
                                    serviceLabels[String(estimate.status)] ??
                                    asText(estimate.status)
                                  }
                                />
                              </header>
                              <ServiceFacts
                                items={[
                                  {
                                    label: "Tổng giá trị",
                                    value: `${asText(estimate.totalAmount)} ${asText(estimate.currency)}`,
                                  },
                                  {
                                    label: "Hiệu lực đến",
                                    value: date(estimate.validUntil),
                                  },
                                ]}
                              />
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p>Chưa có dự toán.</p>
                      )
                    }
                  </Source>
                </section>
              </div>
            )}
          </Source>
        )}
      </Result>
    </ServiceCard>
  );
}

type MaintenanceFilter = {
  equipmentId: string;
  planId: string;
  taskId: string;
  eventType: string;
  from: string;
  to: string;
};
const emptyMaintenanceFilter: MaintenanceFilter = {
  equipmentId: "",
  planId: "",
  taskId: "",
  eventType: "",
  from: "",
  to: "",
};

export function MaintenanceHistoryPage({
  equipmentId,
}: {
  equipmentId?: string;
}) {
  const { pathname } = useLocation();
  const [draft, setDraft] = useState<MaintenanceFilter>(emptyMaintenanceFilter);
  const [filter, setFilter] = useState<MaintenanceFilter>(
    emptyMaintenanceFilter,
  );
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), pageSize: "20" });
  if (equipmentId) params.set("equipmentId", equipmentId);
  for (const [key, value] of Object.entries(filter)) {
    if (value && !(equipmentId && key === "equipmentId")) {
      params.set(
        key,
        key === "from" || key === "to" ? new Date(value).toISOString() : value,
      );
    }
  }
  const path = `/maintenance-history?${params}`;
  const state = useRemote<Page<Row>>(path, () => api.maintenance(path));
  const base = pathname.startsWith("/portal") ? "/portal" : "/app";
  const fields: [keyof MaintenanceFilter, string][] = [
    ["equipmentId", "ID thiết bị"],
    ["planId", "ID kế hoạch"],
    ["taskId", "ID công việc"],
    ["eventType", "Loại sự kiện"],
  ];
  return (
    <div className="m2-page">
      <ServiceHeader
        back={
          equipmentId
            ? `${base}/equipment/${equipmentId}`
            : `${base}/maintenance`
        }
        backLabel={equipmentId ? "Về hồ sơ thiết bị" : "Về danh sách bảo trì"}
        title={equipmentId ? "Lịch sử bảo trì của thiết bị" : "Lịch sử bảo trì"}
      />
      <form
        className="m2-filters"
        onSubmit={(event) => {
          event.preventDefault();
          setFilter(draft);
          setPage(1);
        }}
      >
        {fields
          .filter(([key]) => !(equipmentId && key === "equipmentId"))
          .map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                value={draft[key]}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    [key]: event.target.value,
                  }))
                }
              />
            </label>
          ))}
        {(["from", "to"] as const).map((key) => (
          <label key={key}>
            {key === "from" ? "Từ" : "Đến"}
            <input
              type="datetime-local"
              value={draft[key]}
              onChange={(event) =>
                setDraft((current) => ({
                  ...current,
                  [key]: event.target.value,
                }))
              }
            />
          </label>
        ))}
        <button type="submit">Áp dụng bộ lọc</button>
      </form>
      <Result state={state}>
        {state.value && (
          <>
            <HistoryRows items={state.value.items} />
            <p>Lịch sử cũ có thể không đầy đủ.</p>
            <Pagination
              page={page}
              total={state.value.total}
              onChange={setPage}
            />
          </>
        )}
      </Result>
    </div>
  );
}

function MaintenancePlanForm({
  plan,
  onSaved,
  onRefresh,
}: {
  plan?: Row;
  onSaved: () => void;
  onRefresh: () => void;
}) {
  const sessionGeneration = getSessionGeneration();
  const [equipmentId, setEquipmentId] = useState("");
  const [name, setName] = useState(maintenanceLabel(String(plan?.name ?? "")));
  const [frequencyUnit, setFrequencyUnit] = useState(
    String(plan?.frequencyUnit ?? "MONTH"),
  );
  const [frequencyValue, setFrequencyValue] = useState(
    Number(plan?.frequencyValue ?? 1),
  );
  const [nextDueDate, setNextDueDate] = useState(
    String(plan?.nextDueDate ?? "").slice(0, 10),
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (getSessionGeneration() !== sessionGeneration) return;
    setError("");
    setBusy(true);
    try {
      const body = plan
        ? { name, frequencyUnit, frequencyValue, nextDueDate }
        : { equipmentId, name, frequencyUnit, frequencyValue, nextDueDate };
      await api.maintenance(
        plan ? `/maintenance-plans/${plan.id}` : "/maintenance-plans",
        { method: plan ? "PATCH" : "POST", body },
      );
      if (getSessionGeneration() !== sessionGeneration) return;
      onSaved();
    } catch (cause) {
      if (getSessionGeneration() !== sessionGeneration) return;
      setError(
        cause instanceof ApiError
          ? `${cause.status} · ${cause.message}`
          : String(cause),
      );
      onRefresh();
    } finally {
      setBusy(false);
    }
  }
  async function status(value: string) {
    if (getSessionGeneration() !== sessionGeneration) return;
    setError("");
    setBusy(true);
    try {
      await api.maintenance(`/maintenance-plans/${plan?.id}`, {
        method: "PATCH",
        body: { status: value },
      });
      if (getSessionGeneration() !== sessionGeneration) return;
      onSaved();
    } catch (cause) {
      if (getSessionGeneration() !== sessionGeneration) return;
      setError(
        cause instanceof ApiError
          ? `${cause.status} · ${cause.message}`
          : String(cause),
      );
      onRefresh();
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card title={plan ? "Cập nhật kế hoạch" : "Tạo kế hoạch bảo trì"}>
      {error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
      {plan && (
        <p>
          Trạng thái hiện tại:{" "}
          {statusLabel[String(plan.status)] ?? asText(plan.status)}. Ngày đến
          hạn được tính theo lịch đã chốt.
        </p>
      )}
      {plan?.status === "ACTIVE" && (
        <button disabled={busy} onClick={() => void status("PAUSED")}>
          Tạm dừng
        </button>
      )}
      {plan?.status === "PAUSED" && (
        <button disabled={busy} onClick={() => void status("ACTIVE")}>
          Tiếp tục
        </button>
      )}
      {plan && plan.status !== "INACTIVE" && (
        <button
          disabled={busy}
          onClick={() => {
            if (window.confirm("Ngừng kế hoạch này?")) void status("INACTIVE");
          }}
        >
          Ngừng kế hoạch
        </button>
      )}
      {plan?.status !== "INACTIVE" && (
        <form className="m2-editor" onSubmit={save}>
          {!plan && (
            <label>
              ID thiết bị{" "}
              <input
                required
                value={equipmentId}
                onChange={(event) => setEquipmentId(event.target.value)}
              />
            </label>
          )}
          <label>
            Tên kế hoạch{" "}
            <input
              required
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            Chu kỳ{" "}
            <select
              value={frequencyUnit}
              onChange={(event) => setFrequencyUnit(event.target.value)}
            >
              <option value="DAY">Ngày</option>
              <option value="WEEK">Tuần</option>
              <option value="MONTH">Tháng</option>
              <option value="YEAR">Năm</option>
            </select>
          </label>
          <label>
            Số chu kỳ{" "}
            <input
              required
              type="number"
              min={1}
              max={10000}
              value={frequencyValue}
              onChange={(event) =>
                setFrequencyValue(Number(event.target.value))
              }
            />
          </label>
          <label>
            Ngày đến hạn{" "}
            <input
              required
              type="date"
              value={nextDueDate}
              onChange={(event) => setNextDueDate(event.target.value)}
            />
          </label>
          <button disabled={busy}>{busy ? "Đang lưu…" : "Lưu kế hoạch"}</button>
        </form>
      )}
    </Card>
  );
}

export function MaintenancePage() {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [tab, setTab] = useState<"plans" | "tasks">("plans");
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const summary = useRemote<Row>("maintenance-summary", () =>
    api.maintenance("/maintenance-summary"),
  );
  const path = `/${tab === "plans" ? "maintenance-plans" : "maintenance-tasks"}?page=${page}&pageSize=20${status ? `&status=${status}` : ""}`;
  const state = useRemote<Page<Row>>(`${path}:${revision}`, () =>
    api.maintenance(path),
  );
  if (
    profile?.userType === "CUSTOMER" &&
    !profile.roles.includes("CUSTOMER_ADMIN")
  )
    return <p>Không có quyền xem kế hoạch bảo trì.</p>;
  const statuses =
    tab === "plans"
      ? ["ACTIVE", "PAUSED", "INACTIVE"]
      : ["PENDING", "WORK_ORDER_CREATED", "COMPLETED", "FAILED", "CANCELLED"];
  return (
    <div className="m2-page">
      <h1>Bảo trì định kỳ</h1>
      {profile?.roles.includes("SERVICE_MANAGER") && (
        <button
          className="m2-create-toggle"
          type="button"
          onClick={() => setShowCreate((value) => !value)}
        >
          {showCreate ? "Đóng biểu mẫu" : "+ Tạo kế hoạch bảo trì"}
        </button>
      )}
      {showCreate && (
        <MaintenancePlanForm
          onSaved={() => {
            setRevision((value) => value + 1);
            setShowCreate(false);
          }}
          onRefresh={() => setRevision((value) => value + 1)}
        />
      )}
      <Link
        to={`${profile?.userType === "CUSTOMER" ? "/portal" : "/app"}/maintenance-history`}
      >
        Xem lịch sử bảo trì
      </Link>
      <Card title="Tổng quan">
        <Result state={summary}>
          {summary.value && (
            <>
              <p>
                Lần đến hạn kế tiếp:{" "}
                {date((summary.value.nextDue as Row | null)?.date)} ·{" "}
                {maintenanceLabel(
                  asText((summary.value.nextDue as Row | null)?.name),
                )}
              </p>
              <p>
                Kế hoạch đến hạn chờ scheduler:{" "}
                {asText(summary.value.duePlansAwaitingScheduler)}
              </p>
              <p>
                Công việc mở quá hạn:{" "}
                {asText(summary.value.overdueOpenTaskCount)}
              </p>
              <p>Cần chú ý: {asText(summary.value.attentionTotal)}</p>
              <p>Ngày đến hạn của kế hoạch chưa phải lịch hẹn đã xác nhận.</p>
            </>
          )}
        </Result>
      </Card>
      <div className="m1-tabs">
        <button
          aria-selected={tab === "plans"}
          onClick={() => {
            setTab("plans");
            setStatus("");
            setPage(1);
          }}
        >
          Kế hoạch
        </button>
        <button
          aria-selected={tab === "tasks"}
          onClick={() => {
            setTab("tasks");
            setStatus("");
            setPage(1);
          }}
        >
          Công việc
        </button>
      </div>
      <label>
        Trạng thái{" "}
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả</option>
          {statuses.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </select>
      </label>
      <Result state={state}>
        {state.value && (
          <>
            <LinkedRows
              items={state.value.items}
              type={tab === "plans" ? "plan" : "task"}
              equipmentId=""
            />
            <p>
              Trang {page} · Tổng {state.value.total}
            </p>
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Trước
            </button>
            <button
              disabled={page * 20 >= state.value.total}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </>
        )}
      </Result>
    </div>
  );
}

function PlanOverview({ plan, equipment }: { plan: Row; equipment?: Row | null }) {
  const dates = Array.isArray(plan.fixedDates) ? plan.fixedDates.map(String) : [];
  const hasNext = plan.hasNextOccurrence !== false;
  const unit = ({ DAY: "ngày", WEEK: "tuần", MONTH: "tháng", YEAR: "năm" } as Record<string, string>)[String(plan.frequencyUnit)];
  const cycle = dates.length ? `Ngày cố định · ${dates.length} kỳ` : `Mỗi ${plan.frequencyValue} ${unit ?? ""}`;
  const device = equipment?.displayName ?? (equipment?.model as Row | undefined)?.name ?? equipment?.assetCode;
  return (
    <div className="maintenance-overview">
      <ServiceCard title="Lịch bảo trì">
        <div className="maintenance-next">
          <span>Kỳ tiếp theo</span>
          <strong>{hasNext ? date(plan.nextDueDate) : plan.status === "PAUSED" ? "Tạm dừng" : plan.status === "AWAITING_HANDOVER" ? "Chờ bàn giao" : "Không còn kỳ mới"}</strong>
        </div>
        <ServiceFacts items={[
          { label: "Thiết bị", value: device ? String(device) : "Chưa có thông tin", hint: equipment?.assetCode && equipment.assetCode !== device ? String(equipment.assetCode) : undefined },
          { label: "Chu kỳ", value: cycle },
          ...(plan.lastCompletedAt ? [{ label: "Hoàn tất gần nhất", value: date(plan.lastCompletedAt) }] : []),
          { label: "Ngày kết thúc", value: plan.endDate ? date(plan.endDate) : plan.termMode === "UNLIMITED" ? "Không giới hạn" : "Chưa xác định" },
        ]}/>
        <p className="maintenance-schedule-note">Hoàn tất muộn không làm dời kỳ kế tiếp. Điều chỉnh chỉ áp dụng cho các kỳ chưa tạo công việc.</p>
      </ServiceCard>
      <MaintenancePolicyDetails record={plan} planOverview />
    </div>
  );
}

const emptyMaintenanceHistoryFilter = { eventType: "", from: "", to: "" };

type MaintenanceVisit = { day: string; task?: Row };

async function loadPlanTasks(planId: string) {
  const tasks: Row[] = [];
  for (let page = 1; ; page++) {
    const params = new URLSearchParams({ planId, page: String(page), pageSize: "100" });
    const result = await api.maintenance<Page<Row>>("/maintenance-tasks?" + params);
    tasks.push(...result.items);
    if (tasks.length >= result.total || result.items.length === 0) return tasks;
  }
}

function planVisits(plan: Row, tasks: Row[]): MaintenanceVisit[] {
  const days = new Map<string, MaintenanceVisit>();
  // For recurring schedules only the next date is authoritative until more tasks exist.
  const fixed = Array.isArray(plan.fixedDates) ? plan.fixedDates.map(String) : [];
  for (const day of fixed) days.set(day, { day });
  if (plan.hasNextOccurrence !== false && plan.nextDueDate) {
    const day = String(plan.nextDueDate);
    days.set(day, { day });
  }
  for (const task of tasks) {
    const day = String(task.scheduledDate);
    days.set(day, { day, task });
  }
  return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function VisitStatus({ plan, visit }: { plan: Row; visit: MaintenanceVisit }) {
  const status = visit.task ? String(visit.task.status) : String(plan.status);
  if (visit.task)
    return <StatusBadge status={status} label={statusLabel[status] ?? "Đã tạo công việc"} />;
  if (status !== "ACTIVE")
    return <StatusBadge status={status} label={statusLabel[status] ?? "Chưa tạo công việc"} />;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  if (visit.day <= today) return <StatusBadge status="NEW" label="Chờ tạo công việc" />;
  return plan.nextDueDate === visit.day
    ? <StatusBadge status="REVIEWING" label="Kỳ tiếp theo" />
    : <StatusBadge status="UPCOMING" label="Chưa đến hạn" />;
}

function PlanVisits({ plan, revision, staff, open }: {
  plan: Row; revision: number; staff: boolean; open: (id: string) => void;
}) {
  const tasks = useRemote<Row[]>("plan-visits:" + plan.id + ":" + revision,
    () => loadPlanTasks(String(plan.id)));
  const [page, setPage] = useState(1);
  const visits = planVisits(plan, tasks.value ?? []);
  const pageSize = 10;
  const current = Math.min(page, Math.max(1, Math.ceil(visits.length / pageSize)));
  const offset = (current - 1) * pageSize;
  return (
    <div className="maintenance-visits">
      <ServiceCard title="Các kỳ bảo trì" flushBody>
        <Result state={tasks}>
          {visits.length ? <>
            <div className="ws-table-wrap">
              <table className="ws-table" aria-label="Các kỳ bảo trì">
                <thead><tr>
                  <th>Kỳ</th><th>Ngày bảo trì</th><th>Trạng thái</th>
                  {staff && <th>Lệnh công việc</th>}<th>Thao tác</th>
                </tr></thead>
                <tbody>
                  {visits.slice(offset, offset + pageSize).map((visit, index) => {
                    const { day, task } = visit;
                    const next = !task && plan.hasNextOccurrence !== false && day === plan.nextDueDate;
                    return (
                      <tr key={day} aria-current={next ? "date" : undefined}>
                        <td data-label="Kỳ">{String(offset + index + 1).padStart(2, "0")}</td>
                        <td data-label="Ngày bảo trì"><time dateTime={day}>{date(day)}</time></td>
                        <td data-label="Trạng thái"><VisitStatus plan={plan} visit={visit} /></td>
                        {staff && <td data-label="Lệnh công việc">
                          {task?.workOrderId ? <RelatedName area="workorders"
                            path={"/work-orders/" + task.workOrderId}
                            to={"/app/work-orders/" + task.workOrderId}
                            fallback="Xem lệnh" /> : "—"}
                        </td>}
                        <td data-label="Thao tác">
                          {task ? <button className="ws-button ws-button--secondary" type="button"
                            aria-label={"Chi tiết kỳ " + date(day)} onClick={() => open(String(task.id))}>
                            <Eye size={15} aria-hidden="true" /> Chi tiết
                          </button> : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {visits.length > pageSize &&
              <Pagination page={current} total={visits.length} pageSize={pageSize} onChange={setPage} />}
          </> : <p>Chưa có kỳ bảo trì nào được lên lịch.</p>}
        </Result>
      </ServiceCard>
    </div>
  );
}

function useRecordHistory(kind: "plan" | "task", id: string, revision: number, open?: (id: string) => void) {
  const path = "/" + (kind === "plan" ? "maintenance-plans" : "maintenance-tasks") + "/" + id;
  const [historyPageNo, setHistoryPageNo] = useState(1);
  const [historyDraft, setHistoryDraft] = useState(emptyMaintenanceHistoryFilter);
  const [historyFilter, setHistoryFilter] = useState(emptyMaintenanceHistoryFilter);
  const invalidDates = Boolean(historyDraft.from && historyDraft.to && historyDraft.from > historyDraft.to);
  const historyParams = new URLSearchParams({
    page: String(historyPageNo),
    pageSize: "20",
  });
  if (historyFilter.eventType)
    historyParams.set("eventType", historyFilter.eventType);
  if (historyFilter.from)
    historyParams.set("from", historyFilter.from + "T00:00:00+07:00");
  if (historyFilter.to)
    historyParams.set("to", historyFilter.to + "T23:59:59.999+07:00");
  const historyPath = `${path}/${kind === "task" ? "journey" : "history"}?${historyParams}`;
  const history = useRemote<Row | Page<Row> | null>(`${historyPath}:${revision}`, () =>
    api.maintenance(historyPath),
  );
  const journey =
    kind === "task" ? (history.value as Row | undefined) : undefined;
  const historyPage =
    kind === "task"
      ? (journey?.history as Page<Row> | undefined)
      : (history.value as Page<Row> | undefined);
  const panel = (
    <section className="ws-card maintenance-record-history" aria-label="Lịch sử bảo trì">
      <form
        className="record-history-filters"
        onSubmit={(event) => {
          event.preventDefault();
          if (invalidDates) return;
          setHistoryFilter(historyDraft);
          setHistoryPageNo(1);
        }}
      >
        <label>
          Loại sự kiện
          <select
            value={historyDraft.eventType}
            onChange={(event) =>
              setHistoryDraft((current) => ({
                ...current,
                eventType: event.target.value,
              }))
            }
          >
            <option value="">Tất cả sự kiện</option>
            {Object.entries(maintenanceHistoryNames).map(
              ([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ),
            )}
          </select>
        </label>
        <label>
          Từ ngày
          <input
            type="date"
            value={historyDraft.from}
            onChange={(event) =>
              setHistoryDraft((current) => ({
                ...current,
                from: event.target.value,
              }))
            }
          />
        </label>
        <label>
          Đến ngày
          <input
            type="date"
            aria-invalid={invalidDates}
            value={historyDraft.to}
            onChange={(event) =>
              setHistoryDraft((current) => ({
                ...current,
                to: event.target.value,
              }))
            }
          />
        </label>
        <div className="record-history-actions">
          <button className="ws-button" type="submit" disabled={invalidDates}>
            <SlidersHorizontal size={15} aria-hidden="true" />
            Lọc
          </button>
          <button
            className="ws-button ws-button--secondary"
            type="button"
            onClick={() => {
              setHistoryDraft(emptyMaintenanceHistoryFilter);
              setHistoryFilter(emptyMaintenanceHistoryFilter);
              setHistoryPageNo(1);
            }}
          >
            Xóa bộ lọc
          </button>
        </div>
        {invalidDates && <p role="alert">Ngày kết thúc phải từ ngày bắt đầu trở đi.</p>}
      </form>
      <Result state={history}>
        {historyPage && (historyPage.items.length ? (
          <>
            <HistoryTable
              label="Lịch sử bảo trì"
              items={historyPage.items}
              eventLabel={eventLabel}
              recordKind={kind}
              openVisit={open}
              visibleChangeFields={maintenanceHistoryChangeFields}
            />
            <Pagination
              page={historyPageNo}
              total={historyPage.total}
              onChange={setHistoryPageNo}
            />
          </>
        ) : (
          <EmptyState
            title="Chưa có hoạt động bảo trì"
            description={historyFilter.eventType || historyFilter.from || historyFilter.to
              ? "Thử đổi khoảng ngày hoặc xóa bộ lọc để xem các hoạt động khác."
              : "Các thay đổi của hồ sơ sẽ xuất hiện tại đây."}
          />
        ))}
      </Result>
    </section>
  );
  return { history, journey, panel };
}

function PlanHistory({ id, revision, open }: { id: string; revision: number; open: (id: string) => void }) {
  return useRecordHistory("plan", id, revision, open).panel;
}

export function OrderRecordDialog({ kind, id, orderId, close }: {
  kind: "request" | "maintenance" | "equipment";
  id: string;
  orderId: string;
  close: (refresh?: boolean) => void;
}) {
  const { profile } = useSession();
  if (kind === "maintenance")
    return <MaintenanceVisitDialog id={id} sourceOrderId={orderId} staff={profile?.userType === "TENANT_STAFF"} close={close} />;
  return (
    <AdminDialog className="wo-record-dialog" close={() => close()}
      title={kind === "equipment" ? "Lịch sử thiết bị đã ghi nhận" : "Yêu cầu dịch vụ gốc"}>
      <div className="wo-record-body">
        {kind === "equipment" ? <HistoryFeedPage equipmentId={id} embedded /> : <OrderRequestDetails id={id} />}
      </div>
    </AdminDialog>
  );
}

function OrderRequestDetails({ id }: { id: string }) {
  const path = "/service-requests/" + id;
  const state = useRemote<Row>(path, () => api.requestsLive(path));
  const request = state.value;
  return (
    <Result state={state}>
      {request && <>
        <h3>{asText(request.title)}</h3>
        <ServiceFacts items={[
          { label: "Mã yêu cầu", value: asText(request.requestNo) },
          { label: "Trạng thái", value: <StatusBadge status={String(request.status)} /> },
          { label: "Ngày gửi", value: date(request.createdAt) },
        ]} />
        <ServiceCard title="Mô tả sự cố" actions={<PriorityBadge priority={String(request.priority)} />}>
          <p className="sd-prose">{asText(request.description)}</p>
        </ServiceCard>
      </>}
    </Result>
  );
}

function MaintenanceVisitDialog({ id, plan, staff, close, sourceOrderId }: {
  id: string; plan?: Row; staff: boolean; close: (refresh: boolean) => void; sourceOrderId?: string;
}) {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const path = "/maintenance-tasks/" + id;
  const { journey, history, panel } = useRecordHistory("task", id, revision);
  const task = journey?.task as Row | undefined;
  const orderId = staff ? task?.workOrderId : null;
  const order = useRemote<Row | null>("visit-order:" + orderId + ":" + revision, () =>
    orderId ? api.workorders("/work-orders/" + orderId) : Promise.resolve(null),
  );
  const previous = staff && Array.isArray(journey?.workOrders)
    ? journey.workOrders.filter((link: Row) => link.workOrderId !== orderId && link.workOrderId !== sourceOrderId)
    : [];
  const replacements = staff && Array.isArray(journey?.replacements) ? journey.replacements : [];
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionResult, setActionResult] = useState("");
  const replacementRequestId = useRef<string | null>(null);
  const replacementKey = `pbl6.m2.replacement.${profile?.tenantId ?? "none"}.${profile?.id ?? "none"}.${id ?? "none"}`;
  useEffect(() => {
    replacementRequestId.current = sessionStorage.getItem(replacementKey);
  }, [replacementKey]);
  const pendingReplacement = replacements.some((row: Row) => row.status === "PENDING");
  const canReplace = staff && Array.isArray(journey?.allowedActions) &&
    journey.allowedActions.includes("request-replacement");
  useEffect(() => {
    if (!pendingReplacement) return;
    const timer = window.setInterval(
      () => setRevision((value) => value + 1),
      3000,
    );
    return () => window.clearInterval(timer);
  }, [pendingReplacement]);
  useEffect(() => {
    const requestId = replacementRequestId.current;
    if (
      requestId &&
      Array.isArray(journey?.replacements) &&
      journey.replacements.some(
        (row: Row) => row.requestId === requestId && row.status === "LINKED",
      )
    ) {
      sessionStorage.removeItem(replacementKey);
      replacementRequestId.current = null;
      setActionResult("Đã liên kết lệnh thay thế.");
    }
  }, [journey, replacementKey]);
  async function replace() {
    if (busy) return;
    setBusy(true);
    setActionError("");
    setActionResult("");
    try {
      replacementRequestId.current ??= crypto.randomUUID();
      sessionStorage.setItem(replacementKey, replacementRequestId.current);
      await api.maintenance(`${path}/replacement`, {
        method: "POST",
        body: { requestId: replacementRequestId.current },
      });
      setActionResult(
        "Đã ghi nhận yêu cầu tạo lệnh thay thế.",
      );
      setRevision((value) => value + 1);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }
  const current = order.value;
  const workOrder = orderId === sourceOrderId ? asText(current?.workOrderNo ?? "Lệnh đang mở") : orderId ? (
    <Link className="ws-text-link" to={"/app/work-orders/" + orderId}>
      {asText(current?.workOrderNo ?? "Xem lệnh")}
    </Link>
  ) : null;
  return (
    <AdminDialog className="maintenance-visit-dialog" close={() => close(revision > 0)} busy={busy}
      title={task ? "Kỳ bảo trì ngày " + date(task.scheduledDate) : "Chi tiết kỳ bảo trì"}
      description={maintenanceLabel(String(plan?.name ?? (journey?.plan as Row | undefined)?.name ?? ""))}>
      <div className="maintenance-visit-tabs" role="group" aria-label="Nội dung kỳ bảo trì">
        <button type="button" aria-pressed={!showHistory} onClick={() => setShowHistory(false)}>Thông tin thực hiện</button>
        <button type="button" aria-pressed={showHistory} onClick={() => setShowHistory(true)}>Lịch sử kỳ</button>
        <RefreshButton refresh={() => setRevision(value => value + 1)} busy={busy || history.loading} />
      </div>
      <div className="maintenance-visit-body">
        {showHistory ? panel : (
          <Result state={history}>
            {task && <>
              <ServiceFacts items={[
                { label: "Trạng thái kỳ", value: <StatusBadge status={String(task.status)} label={statusLabel[String(task.status)]} /> },
                ...(orderId ? [{ label: "Lệnh công việc", value: workOrder }] : []),
                ...(current ? [
                  { label: "Trạng thái lệnh", value: statusLabel[String(current.status)] ?? "Chưa cập nhật" },
                  { label: "Kỹ thuật viên", value: current.currentTechnicianId
                    ? technicianName(current.currentTechnicianName, current.currentTechnicianEmployeeCode)
                    : "Chưa phân công" },
                ] : []),
                ...(current?.scheduledStart ? [{ label: "Bắt đầu dự kiến", value: date(current.scheduledStart) }] : []),
                ...(current?.scheduledEnd ? [{ label: "Kết thúc dự kiến", value: date(current.scheduledEnd) }] : []),
                ...(task.completedAt ? [{ label: "Hoàn tất lúc", value: date(task.completedAt) }] : []),
              ]} />
              <MaintenancePolicyDetails record={task} />
              {!staff && profile?.userType === "CUSTOMER" && (
                <AttachmentsPanel kind="MAINTENANCE_RESULT" taskId={id} refreshKey={revision} standalone />
              )}
              {staff && (canReplace || previous.length > 0 || replacements.length > 0 || journey?.waitingFor || actionResult || actionError) && (
                <div className="maintenance-visit-progress">
                  {Boolean(journey?.waitingFor) && <p>Đang chờ {statusLabel[String(journey?.waitingFor)] ?? "xử lý lệnh công việc"}</p>}
                  {previous.map((link: Row, index: number) => (
                    <Link className="ws-text-link" key={String(link.workOrderId)} to={"/app/work-orders/" + link.workOrderId}>
                      {asText(link.workOrderNo ?? "Lệnh trước " + (index + 1))} · {statusLabel[String(link.state)] ?? "Đã ghi nhận"}
                    </Link>
                  ))}
                  {replacements.map((item: Row) => (
                    <p key={String(item.requestId)}>
                      {item.status === "LINKED" ? "Đã liên kết lệnh thay thế" :
                        item.status === "PENDING" ? "Đang chờ xác nhận tạo lệnh thay thế" :
                          statusLabel[String(item.status)] ?? "Chưa tạo được lệnh thay thế"}
                    </p>
                  ))}
                  {canReplace && (
                    <button className="ws-button" type="button" disabled={busy || !replacementConsumerReady} onClick={replace}>
                      Yêu cầu lệnh công việc thay thế
                    </button>
                  )}
                  {actionError && <p role="alert" className="m1-error">{actionError}</p>}
                  {actionResult && <p role="status">{actionResult}</p>}
                </div>
              )}
            </>}
          </Result>
        )}
      </div>
    </AdminDialog>
  );
}

export function MaintenanceRecordPage() {
  const { id = "" } = useParams();
  const { search, pathname, state: entry } = useLocation();
  const navigate = useNavigate();
  const { profile } = useSession();
  const directory = pathname.startsWith("/portal") ? "/portal/maintenance" : "/app/maintenance";
  const back = typeof entry?.returnTo === "string" && entry.returnTo.split("?")[0] === directory
    ? entry.returnTo : directory;
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<{ planId: string; taskId: string } | null>(null);
  const directTask = new URLSearchParams(search).get("kind") === "task" ? id : "";
  // Existing links from work orders and notifications carry only the task ID.
  const state = useRemote<Row>("maintenance-record:" + pathname + ":" + directTask + ":" + revision, async () => {
    const task = directTask ? await api.maintenance<Row>("/maintenance-tasks/" + directTask) : null;
    const planId = directTask ? task?.maintenancePlanId : id;
    if (!planId) throw new Error("Không tìm thấy kế hoạch của kỳ bảo trì.");
    return api.maintenance<Row>("/maintenance-plans/" + planId);
  });
  const plan = state.value;
  const planId = String(plan?.id ?? "");
  const equipmentLabel = useRemote<Row | null>(
    "maintenance-equipment:" + plan?.equipmentId + ":" + revision,
    () => plan?.equipmentId ? api.assetM2("/equipment/" + plan.equipmentId) : Promise.resolve(null),
  );
  const staff = profile?.userType === "TENANT_STAFF";
  const taskId = directTask || (selected?.planId === planId ? selected.taskId : "");
  const open = (taskId: string) => setSelected({ planId, taskId });
  function close(refresh: boolean) {
    setSelected(null);
    if (directTask) navigate(directory + "/" + planId + "?kind=plan", { replace: true, state: entry });
    else if (refresh) setVisitRevision(value => value + 1);
  }
  const [visitRevision, setVisitRevision] = useState(0);
  return (
    <div className="sd-page maintenance-record">
      <ServiceHeader back={back} backLabel="Bảo trì định kỳ" code="KẾ HOẠCH BẢO TRÌ"
        title={maintenanceLabel(asText(plan?.name ?? "Chi tiết kế hoạch bảo trì"))}
        status={plan?.status}
        actions={plan && plan.status !== "INACTIVE" ? (
          <MaintenanceAdjustmentButton planId={planId} onSaved={() => setRevision(value => value + 1)} />
        ) : undefined}
      />
      {state.error ? <div className="ws-error" role="alert">
        <p>{state.error.startsWith("404") ? "Không tìm thấy hồ sơ trong phạm vi được phép. Hãy kiểm tra chi nhánh phụ trách." : state.error}</p>
        <Link className="ws-text-link" to={back}>Quay lại danh sách</Link>
      </div> : <Result state={state}>
        {plan && <>
          <ServiceSections key={planId} items={[
            { key: "overview", label: "Tổng quan", content: <>
              <PlanOverview plan={plan} equipment={equipmentLabel.value} />
              <PlanVisits plan={plan} revision={revision + visitRevision} staff={staff} open={open} />
            </> },
            { key: "history", label: "Lịch sử kế hoạch", content:
              <PlanHistory id={planId} revision={revision + visitRevision} open={open} /> },
          ]} />
          {taskId && <MaintenanceVisitDialog key={taskId} id={taskId} plan={plan} staff={staff} close={close} />}
        </>}
      </Result>}
    </div>
  );
}

export function TechniciansPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const path = `/technicians?page=${page}&pageSize=20${status ? `&status=${status}` : ""}`;
  const state = useRemote<Page<Row>>(path, () => api.workorders(path));
  return (
    <div className="m2-page">
      <h1>Kỹ thuật viên</h1>
      <label>
        Trạng thái{" "}
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả</option>
          {["AVAILABLE", "BUSY", "OFF_DUTY", "INACTIVE"].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <Result state={state}>
        {state.value && (
          <>
            <ul className="m2-linked-list">
              {state.value.items.map((row) => (
                <li key={String(row.id)}>
                  <Link to={`/app/technicians/${row.id}`}>
                    {technicianName(row.fullName, row.employeeCode)}
                  </Link>
                  <span>
                    <span
                      className={`m2-status m2-status--${String(row.status ?? "").toLowerCase()}`}
                    >
                      {statusLabel[String(row.status)] ?? asText(row.status)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
            <p>
              Trang {page} · Tổng {state.value.total}
            </p>
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Trước
            </button>
            <button
              disabled={page * 20 >= state.value.total}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </>
        )}
      </Result>
    </div>
  );
}

export function TechnicianPage() {
  const { id } = useParams();
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [sort, setSort] = useState("scheduledStart");
  const [revision, refresh] = useState(0);
  const state = useRemote<Row>(`technician:${id}:${revision}`, () =>
    api.workorders(`/technicians/${id}`),
  );
  const validDate = (input: string) => {
    if (!input) return true;
    const parsed = new Date(`${input}T00:00:00Z`);
    return (
      /^\d{4}-\d{2}-\d{2}$/.test(input) &&
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === input
    );
  };
  const valid =
    validDate(from) && validDate(to) && (!from || !to || from <= to);
  const params = new URLSearchParams({
    technicianId: id ?? "",
    page: String(page),
    pageSize: "20",
    sort,
  });
  if (status) params.set("status", status);
  if (valid && from)
    params.set("scheduledFrom", vietnamInstant(`${from}T00:00:00`));
  if (valid && to)
    params.set("scheduledTo", vietnamInstant(`${to}T23:59:59.999`));
  const orders = useRemote<Page<Row>>(
    `technician-orders:${params}:${valid}:${Boolean(state.value)}:${revision}`,
    () =>
      state.value && valid
        ? api.workorders(`/work-orders?${params}`)
        : Promise.resolve({ items: [], total: 0, page, pageSize: 20 }),
  );
  const skills = Array.isArray(state.value?.skills)
    ? (state.value.skills as Row[])
    : [];
  return (
    <div className="m2-page technician-dossier">
      <ServiceHeader
        back="/app/technicians"
        backLabel="Đội ngũ kỹ thuật"
        code="HỒ SƠ KỸ THUẬT VIÊN"
        title={
          state.value
            ? technicianName(state.value.fullName, state.value.employeeCode)
            : "Hồ sơ kỹ thuật viên"
        }
        description="Thông tin hồ sơ, kỹ năng và lịch công việc phục vụ điều phối."
        status={state.value?.status}
        actions={
          <RefreshButton
            refresh={() => refresh((value) => value + 1)}
            busy={state.loading}
          />
        }
      />
      <Result state={state}>
        {state.value && (
          <div className="sd-stack">
            <div className="sd-columns technician-profile-columns">
              <ServiceCard title="Thông tin kỹ thuật viên">
                <ServiceFacts
                  items={[
                    {
                      label: "Mã nhân viên",
                      value: asText(state.value.employeeCode),
                    },
                    {
                      label: "Chi nhánh",
                      value: displayName("branch", {
                        name: state.value.branchName,
                        code: state.value.branchCode,
                      }),
                    },
                    {
                      label: "Ngày tạo hồ sơ",
                      value: date(state.value.createdAt),
                    },
                    {
                      label: "Cập nhật gần nhất",
                      value: date(state.value.updatedAt),
                    },
                    ...(state.value.email
                      ? [{ label: "Email", value: asText(state.value.email) }]
                      : []),
                    ...(state.value.phone
                      ? [
                          {
                            label: "Điện thoại",
                            value: asText(state.value.phone),
                          },
                        ]
                      : []),
                  ]}
                />
              </ServiceCard>
              <ServiceCard
                title="Kỹ năng chuyên môn"
                description={`${skills.length} kỹ năng được ghi nhận trong hồ sơ.`}
                actions={
                  <TechnicianSkillsButton
                    technicianId={id ?? ""}
                    name={technicianName(
                      state.value.fullName,
                      state.value.employeeCode,
                    )}
                    onSaved={() => refresh((value) => value + 1)}
                  />
                }
              >
                {skills.length ? (
                  <div className="ws-pills">
                    {skills.map((skill, index) => (
                      <span
                        className="ws-pill"
                        key={asText(skill.skillId ?? index)}
                      >
                        {asText(
                          skill.name ?? skill.code ?? "Kỹ năng chưa có tên",
                        )}
                        {typeof skill.level === "number" && (
                          <> · Mức {skill.level}/5</>
                        )}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="sd-muted">Chưa ghi nhận kỹ năng chuyên môn.</p>
                )}
              </ServiceCard>
            </div>
            <ServiceCard
              title="Công việc của kỹ thuật viên"
              description="Theo người phụ trách hiện tại của lệnh; lịch sử phân công đầy đủ nằm trong từng lệnh."
            >
              <form
                className="management-filter-grid technician-schedule-filters"
                aria-label="Lọc công việc của kỹ thuật viên"
                onSubmit={(event) => event.preventDefault()}
              >
                <label>
                  Trạng thái công việc
                  <select
                    aria-label="Trạng thái công việc"
                    value={status}
                    onChange={(event) => {
                      setStatus(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả trạng thái</option>
                    <option value="ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD">
                      Đang được giao
                    </option>
                    {[
                      "ASSIGNED",
                      "ACCEPTED",
                      "TRAVELLING",
                      "IN_PROGRESS",
                      "ON_HOLD",
                      "COMPLETED",
                      "CANCELLED",
                    ].map((key) => (
                      <option key={key} value={key}>
                        {statusLabel[key]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Từ ngày dự kiến
                  <input
                    aria-label="Từ ngày dự kiến"
                    type="date"
                    value={from}
                    onChange={(event) => {
                      setFrom(event.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  Đến ngày dự kiến
                  <input
                    aria-label="Đến ngày dự kiến"
                    type="date"
                    value={to}
                    min={from || undefined}
                    onChange={(event) => {
                      setTo(event.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  Sắp xếp
                  <select
                    aria-label="Sắp xếp công việc"
                    value={sort}
                    onChange={(event) => {
                      setSort(event.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="scheduledStart">
                      Lịch dự kiến gần trước
                    </option>
                    <option value="-scheduledStart">
                      Lịch dự kiến xa trước
                    </option>
                    <option value="-createdAt">Mới tạo trước</option>
                    <option value="-priority">Ưu tiên cao trước</option>
                  </select>
                </label>
                {Boolean(status || from || to || sort !== "scheduledStart") && (
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    onClick={() => {
                      setStatus("");
                      setFrom("");
                      setTo("");
                      setSort("scheduledStart");
                      setPage(1);
                    }}
                  >
                    Xóa bộ lọc
                  </button>
                )}
              </form>
              <p className="sd-muted technician-schedule-hint">
                Lọc theo lịch dự kiến, gồm cả ngày bắt đầu và kết thúc. Kết quả
                trống hoặc trạng thái sẵn sàng chưa đủ để khẳng định kỹ thuật
                viên rảnh toàn bộ khung giờ.
              </p>
              {!valid ? (
                <p role="alert" className="m1-error">
                  Chọn khoảng ngày hợp lệ; ngày kết thúc phải sau hoặc bằng ngày
                  bắt đầu.
                </p>
              ) : (
                <Result state={orders}>
                  {orders.value && (
                    <>
                      <p className="sd-muted">
                        {orders.value.total} lệnh phù hợp trên toàn bộ kết quả.
                      </p>
                      {orders.value.items.length ? (
                        <div className="ws-table-wrap">
                          <table className="ws-table technician-order-table">
                            <colgroup>
                              <col />
                              <col />
                              <col />
                              <col />
                              <col />
                            </colgroup>
                            <thead>
                              <tr>
                                <th scope="col">LỆNH CÔNG VIỆC</th>
                                <th scope="col">ƯU TIÊN</th>
                                <th scope="col">TRẠNG THÁI</th>
                                <th scope="col">LỊCH DỰ KIẾN</th>
                                <th scope="col">THAO TÁC</th>
                              </tr>
                            </thead>
                            <tbody>
                              {orders.value.items.map((row) => (
                                <tr key={asText(row.id)}>
                                  <td data-label="Lệnh công việc">
                                    <Link
                                      className="ws-text-link"
                                      to={`/app/work-orders/${row.id}`}
                                    >
                                      {asText(row.workOrderNo)}
                                    </Link>
                                    <strong>{asText(row.title)}</strong>
                                    <small>
                                      {serviceLabels[String(row.type)] ??
                                        asText(row.type)}
                                    </small>
                                  </td>
                                  <td data-label="Ưu tiên">
                                    <PriorityBadge
                                      priority={String(
                                        row.priority ?? "NORMAL",
                                      )}
                                    />
                                  </td>
                                  <td data-label="Trạng thái">
                                    <StatusBadge
                                      status={String(row.status)}
                                      label={
                                        statusLabel[String(row.status)] ??
                                        asText(row.status)
                                      }
                                    />
                                  </td>
                                  <td data-label="Lịch dự kiến">
                                    <strong>
                                      {row.scheduledStart
                                        ? date(row.scheduledStart)
                                        : "Chưa có lịch dự kiến"}
                                    </strong>
                                    <small>
                                      {row.scheduledEnd
                                        ? `Đến ${date(row.scheduledEnd)}`
                                        : "Chưa có giờ kết thúc"}
                                    </small>
                                  </td>
                                  <td data-label="Thao tác">
                                    <Link
                                      className="ws-button ws-button--secondary ws-technician-detail"
                                      to={`/app/work-orders/${row.id}`}
                                    >
                                      Xem chi tiết
                                    </Link>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <EmptyState
                          title="Chưa có công việc phù hợp"
                          description="Thử thay đổi trạng thái hoặc khoảng ngày dự kiến để xem các lệnh khác."
                        />
                      )}
                      <Pagination
                        page={page}
                        total={orders.value.total}
                        onChange={setPage}
                      />
                    </>
                  )}
                </Result>
              )}
            </ServiceCard>
          </div>
        )}
      </Result>
    </div>
  );
}
