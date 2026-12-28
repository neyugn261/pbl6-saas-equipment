import {
  serviceLabels,
  workOrderNextStep,
  workOrderSiteId,
  workOrderActionError,
  equipmentLifecycleLabel,
} from "./service-detail-data";
import WorkOrderReadiness, { WorkOrderLocation } from "./WorkOrderReadiness";
import { DispatchCalendar } from "./service-request/DispatchCalendar";
import {
  useDispatchCalendar,
  type Selection,
} from "./service-request/use-dispatch-calendar";
import { instant, todayVN, vnLocal } from "./service-request/dispatch-calendar";
import { DirectoryPicker } from "../../routes/registration-shared";
import { PriorityBadge } from "../../components/Badges";
import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { ArrowLeft, Eye } from "lucide-react";
import { api, ApiError } from "../../api/client";
import { getSessionGeneration, useSession } from "../../auth/session";
import { technicianName } from "../../display-names";
import { WorkOrderChecklist } from "../../routes/ModelPolicyPanels";
import { WorkOrderPartRequests } from "../inventory/PartRequests";
import {
  RecommendedParts,
  type RecommendedRequestLine,
} from "../inventory/RecommendedParts";
import { AttachmentsPanel } from "../attachments/AttachmentsPanel";
import { Badge, DataState, EmptyState, RelatedName } from "./WorkspaceUI";
import {
  asRow,
  formatDate,
  useWorkspaceData,
  value,
  type Row,
} from "./workspace-data";
import {
  BusinessValues,
  RefreshButton,
  ServiceCard,
  ServiceFacts,
  ServiceNotice,
  ServiceProgress,
} from "./ServiceDetailUI";
import "./service-request/service-request-workspace.css";
import "./work-order-workspace.css";

const OrderRecordDialog = lazy(() =>
  import("../../routes/M2Pages").then(({ OrderRecordDialog }) => ({ default: OrderRecordDialog })),
);

type OrderRecord = { kind: "request" | "maintenance" | "equipment"; id: string };

function RelatedRecords({ order, orderId, refresh }: { order: Row; orderId: string; refresh: () => void }) {
  const [selected, setSelected] = useState<OrderRecord | null>(null);
  const records = [
    { kind: "request", id: order.serviceRequestId, label: "Yêu cầu dịch vụ gốc" },
    { kind: "maintenance", id: order.maintenanceTaskId, label: "Kỳ bảo trì gốc" },
    { kind: "equipment", id: order.equipmentId, label: "Lịch sử thiết bị đã ghi nhận" },
  ] as const;
  if (!records.some(record => record.id)) return null;
  return (
    <ServiceCard title="Hồ sơ liên quan">
      {records.map(({ kind, id, label }) => id ? (
        <button key={kind} type="button" className="sd-related-link wo-record-button"
          aria-haspopup="dialog" onClick={() => setSelected({ kind, id: String(id) })}>
          {label}<Eye size={16} aria-hidden="true" />
        </button>
      ) : null)}
      {selected && (
        <Suspense fallback={<p role="status">Đang tải hồ sơ…</p>}>
          <OrderRecordDialog {...selected} orderId={orderId} close={(updated) => {
            setSelected(null);
            if (updated) refresh();
          }} />
        </Suspense>
      )}
    </ServiceCard>
  );
}

type Source = { status: string; data: Row | null };
function sliceRows(source: unknown): Row[] {
  const slice = asRow(source);
  return slice.status === "AVAILABLE" && Array.isArray(slice.data)
    ? slice.data
    : [];
}
function Slice({
  source,
  children,
  empty,
}: {
  source: unknown;
  children: (data: unknown) => React.ReactNode;
  empty: string;
}) {
  const section = asRow(source);
  if (
    section.status === "NOT_FOUND" ||
    (section.status === "AVAILABLE" && section.data == null)
  )
    return (
      <EmptyState
        title={empty}
        description="Thông tin sẽ xuất hiện khi có phát sinh được ghi nhận."
      />
    );
  if (section.status !== "AVAILABLE")
    return (
      <ServiceNotice title="Chưa tải được mục này">
        <p>
          {section.status === "RESTRICTED"
            ? "Tài khoản chưa có quyền xem thông tin này."
            : "Nguồn dữ liệu chưa phản hồi. Các thông tin còn lại vẫn có thể xem; dùng Làm mới để thử lại."}
        </p>
      </ServiceNotice>
    );
  return children(section.data);
}
function OrderHistory({ items }: { items: Row[] }) {
  const { profile } = useSession();
  return (
    <ol className="sm-request-history">
      {items.map((item, i) => {
        const actor =
          item.actorName ??
          item.changedByName ??
          (profile?.id && (item.changedBy ?? item.actorId) === profile.id
            ? profile.fullName
            : null);
        return (
          <li key={value(item.id, String(i))}>
            <div>
              {item.newStatus ? (
                <Badge status={item.newStatus} />
              ) : (
                <strong>
                  {serviceLabels[String(item.eventType)] ??
                    value(item.eventLabel, "Ghi chú thực hiện")}
                </strong>
              )}
              {Boolean(actor) && <small>{value(actor)}</small>}
            </div>
            <time>
              {formatDate(
                item.occurredAt ?? item.changedAt ?? item.createdAt,
                true,
              )}
            </time>
            {Boolean(item.reason ?? item.note) && (
              <p className="sd-prose">{value(item.reason ?? item.note)}</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}
function initialSelection(order: Row): Selection {
  const start = Date.parse(String(order.scheduledStart));
  const end = Date.parse(String(order.scheduledEnd));
  const day = Number.isFinite(start) ? vnLocal(start).slice(0, 10) : "";
  // A maintenance due date alone is not a booked time slot.
  if (start >= Date.now() && end > start)
    return { day, start: vnLocal(start), end: vnLocal(end) };
  const today = todayVN();
  return { day: day > today ? day : today, start: "", end: "" };
}
function UsageLedger({ item }: { item: Row }) {
  const snapshot = asRow(item.partSnapshot);
  const warehouse = asRow(item.warehouseSnapshot);
  const returns = Array.isArray(item.returns) ? (item.returns as Row[]) : [];
  const confirmations = Array.isArray(item.confirmations)
    ? (item.confirmations as Row[])
    : [];
  return (
    <details className="sd-usage-ledger">
      <summary>
        {value(snapshot.name, "Phụ tùng chưa có tên")} ·{" "}
        {value(warehouse.name, "Kho chưa có tên")}
      </summary>
      <ServiceFacts
        items={[
          { label: "Mã phụ tùng", value: value(snapshot.sku) },
          { label: "Đơn vị tính", value: value(snapshot.unit) },
          { label: "Xuất lúc", value: formatDate(item.createdAt, true) },
          {
            label: "Chứng từ / ghi chú",
            value: value(item.documentReference ?? item.note, "Chưa ghi nhận"),
          },
        ]}
      />
      <h3>Các lần trả kho</h3>
      {returns.length ? (
        <ol className="sd-history">
          {returns.map((entry, i) => (
            <li key={value(entry.id, String(i))}>
              <strong>
                Trả {value(entry.quantity)} {value(snapshot.unit, "")}
              </strong>
              <time>{formatDate(entry.createdAt, true)}</time>
              <p>
                {entry.condition === "GOOD"
                  ? "Hàng tốt"
                  : entry.condition === "DAMAGED"
                    ? "Hàng hỏng / cần cách ly"
                    : "Chưa ghi nhận tình trạng"}
              </p>
              {Boolean(entry.note) && <p>{value(entry.note)}</p>}
            </li>
          ))}
        </ol>
      ) : (
        <p>Chưa ghi nhận lần trả kho.</p>
      )}
      <h3>Các lần xác nhận sử dụng</h3>
      {confirmations.length ? (
        <ol className="sd-history">
          {confirmations.map((entry, i) => (
            <li key={value(entry.id, String(i))}>
              <strong>
                Xác nhận {value(entry.quantity)} {value(snapshot.unit, "")}
              </strong>
              <time>{formatDate(entry.createdAt, true)}</time>
              {Boolean(entry.note) && <p>{value(entry.note)}</p>}
            </li>
          ))}
        </ol>
      ) : (
        <p>
          Chưa có xác nhận sử dụng. Không suy ra đã sử dụng từ lượng đã xuất.
        </p>
      )}
    </details>
  );
}
export function ManagerOrderActions({
  order,
  id,
  refresh,
}: {
  order: Row;
  id: string;
  refresh: () => void;
}) {
  const allowed = Array.isArray(order.allowedActions)
    ? (order.allowedActions as string[])
    : [];
  const canSchedule = allowed.includes("update");
  const assigned = value(order.currentTechnicianId, "");
  const [panel, setPanel] = useState(assigned ? "update" : "assign");
  const [technicianId, setTechnicianId] = useState("");
  const [selection, setSelection] = useState(() => initialSelection(order));
  const [notes, setNotes] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const generation = getSessionGeneration();
  const options = [
    {
      key: "assign",
      label: assigned ? "Phân công lại" : "Phân công kỹ thuật viên",
    },
    { key: "update", label: "Điều chỉnh lịch" },
    { key: "cancel", label: "Hủy công việc" },
  ].filter(
    ({ key }) =>
      allowed.includes(key) &&
      (key !== "update" || assigned || !allowed.includes("assign")),
  );
  const current =
    options.find((item) => item.key === panel)?.key ?? options[0]?.key;
  const assigning = current === "assign";
  const scheduling = current === "update" || (assigning && canSchedule);
  const calendarTech = assigning
    ? technicianId
    : current === "update"
      ? assigned
      : "";
  const schedule = useDispatchCalendar(calendarTech, id, selection);
  const { start, end } = selection;
  const validInterval =
    instant(end) > instant(start) && instant(start) >= schedule.now;
  const ready =
    current === "cancel"
      ? !!reason.trim()
      : (!assigning || !!technicianId) &&
        validInterval &&
        (!calendarTech || schedule.valid);
  function changeTime(next: Selection) {
    setSelection(next);
    setFeedback("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (
      lock.current ||
      uncertain ||
      getSessionGeneration() !== generation ||
      !current ||
      !allowed.includes(current)
    )
      return;
    if (!ready || (current !== "cancel" && instant(start) < Date.now())) {
      setFeedback(
        current === "cancel"
          ? "Cần nêu lý do hủy để lưu vào lịch sử."
          : !canSchedule
            ? "Cần quản lý xếp lịch trước khi phân công."
            : "Kiểm tra kỹ thuật viên và chọn khung giờ còn trống.",
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    setFeedback("");
    try {
      await api.workorders(
        `/work-orders/${id}${current === "update" ? "" : `/${current}`}`,
        {
          method: current === "update" ? "PATCH" : "POST",
          body:
            current === "assign"
              ? {
                  technicianId,
                  ...(notes.trim() ? { note: notes.trim() } : {}),
                  ...(canSchedule
                    ? {
                        scheduledStart: new Date(instant(start)).toISOString(),
                        scheduledEnd: new Date(instant(end)).toISOString(),
                      }
                    : {}),
                }
              : current === "update"
                ? {
                    scheduledStart: new Date(instant(start)).toISOString(),
                    scheduledEnd: new Date(instant(end)).toISOString(),
                  }
                : {
                    reason: reason.trim(),
                    cancelServiceRequest: false,
                  },
        },
      );
      if (getSessionGeneration() !== generation) return;
      setFeedback("Đã lưu thay đổi. Đang cập nhật hồ sơ.");
      refresh();
    } catch (cause) {
      if (getSessionGeneration() !== generation) return;
      const unknown =
        !(cause instanceof ApiError) ||
        [401, 408].includes(cause.status) ||
        cause.status >= 500;
      if (unknown) {
        setUncertain(true);
        setFeedback(
          "Chưa xác định thao tác đã được ghi nhận hay chưa. Đã khóa gửi lại; hãy làm mới và kiểm tra lịch sử trước khi thao tác tiếp.",
        );
      } else if (cause.code === "TECHNICIAN_SCHEDULE_CONFLICT") {
        schedule.refresh();
        setFeedback("Trùng lịch kỹ thuật viên. Chọn giờ khác.");
      } else setFeedback(workOrderActionError(cause));
    } finally {
      lock.current = false;
      if (getSessionGeneration() === generation) setBusy(false);
    }
  }
  if (!current) return null;
  const locked = busy || uncertain;
  const title = options.find((o) => o.key === current)!.label;
  return (
    <section aria-label="Điều phối công việc" className="sm-request-current">
      <ServiceCard title={title}>
        <div className="sm-dispatch">
          <form className="sm-request-form" onSubmit={submit}>
            <fieldset className="sm-request-fields" disabled={locked}>
              {assigning && (
                <div className="sm-request-full sm-dispatch-choice">
                  <h3 className="sm-dispatch-title">
                    <span>1</span>
                    {assigned ? "Chọn người thay thế" : "Chọn kỹ thuật viên"}
                  </h3>
                  <DirectoryPicker
                    label={
                      order.branchId
                        ? "Kỹ thuật viên cùng chi nhánh"
                        : "Kỹ thuật viên"
                    }
                    area="workorders"
                    path={
                      order.branchId
                        ? "/technicians?branchId=" +
                          encodeURIComponent(String(order.branchId))
                        : "/technicians"
                    }
                    selected={technicianId}
                    onChange={(next) => {
                      setTechnicianId(next);
                      setFeedback("");
                    }}
                    optionDisabled={(tech) =>
                      !["AVAILABLE", "BUSY"].includes(String(tech.status)) ||
                      tech.id === assigned
                    }
                  />
                  {!canSchedule && !validInterval && (
                    <p role="status">
                      Cần quản lý xếp lịch trước khi phân công.
                    </p>
                  )}
                </div>
              )}
              {scheduling && (!assigning || technicianId) && (
                <div className="sm-request-full sm-dispatch-choice">
                  <h3 className="sm-dispatch-title">
                    <span>{assigning ? 2 : 1}</span>Xếp lịch dự kiến
                  </h3>
                  {calendarTech ? (
                    <DispatchCalendar
                      key={calendarTech}
                      state={schedule}
                      change={changeTime}
                    />
                  ) : (
                    <div className="sm-request-fields">
                      <label>
                        Bắt đầu dự kiến (giờ Việt Nam)
                        <input
                          required
                          type="datetime-local"
                          value={start}
                          onChange={(e) =>
                            changeTime({
                              ...selection,
                              start: e.target.value,
                              day: e.target.value.slice(0, 10) || todayVN(),
                            })
                          }
                        />
                      </label>
                      <label>
                        Kết thúc dự kiến
                        <input
                          required
                          type="datetime-local"
                          value={end}
                          onChange={(e) =>
                            changeTime({ ...selection, end: e.target.value })
                          }
                        />
                      </label>
                    </div>
                  )}
                </div>
              )}
              {assigning && technicianId && (
                <label className="sm-request-full">
                  <span className="sm-dispatch-title">
                    <span>{canSchedule ? 3 : 2}</span>Ghi chú điều phối (tùy
                    chọn)
                  </span>
                  <textarea
                    rows={2}
                    maxLength={2000}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </label>
              )}
              {current === "cancel" && (
                <div className="sm-request-full sm-dispatch-choice">
                  <label>
                    Lý do hủy
                    <textarea
                      required
                      maxLength={2000}
                      rows={3}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                  <small>
                    {order.serviceRequestId
                      ? "Yêu cầu dịch vụ vẫn được giữ để điều phối lại."
                      : "Lý do hủy sẽ được lưu trong lịch sử lệnh."}
                  </small>
                </div>
              )}
            </fieldset>
            <div className="sm-request-actions sm-dispatch-actions">
              {(!assigning || technicianId) && (
                <button
                  type="submit"
                  disabled={locked || !ready}
                  className={
                    current === "cancel"
                      ? "ws-button ws-button--secondary sm-reject"
                      : "ws-button"
                  }
                >
                  {busy
                    ? "Đang lưu…"
                    : assigning
                      ? "Xác nhận phân công"
                      : current === "update"
                        ? "Lưu lịch dự kiến"
                        : "Xác nhận hủy lệnh"}
                </button>
              )}
              {options
                .filter((o) => o.key !== current)
                .map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    disabled={locked}
                    className={
                      "ws-button ws-button--secondary" +
                      (o.key === "cancel" ? " sm-reject" : "")
                    }
                    onClick={() => {
                      setPanel(o.key);
                      setFeedback("");
                      setSelection(initialSelection(order));
                    }}
                  >
                    {current === "cancel" && o.key === options[0].key
                      ? "Quay lại"
                      : o.label}
                  </button>
                ))}
            </div>
          </form>
          {feedback && (
            <p role="status" className="sd-feedback">
              {feedback}
            </p>
          )}
          {uncertain && <RefreshButton refresh={refresh} />}
        </div>
      </ServiceCard>
    </section>
  );
}

type OrderViewProps = {
  resultSection?: string;
  embeddedId?: string;
  requestId?: string;
  readOnly?: boolean;
  changed?: () => void;
};
export default function ServiceManagerWorkOrder({
  embeddedId, requestId, readOnly, changed, resultSection,
}: OrderViewProps = {}) {
  const params = useParams();
  const id = embeddedId ?? params.id ?? "";
  const embedded = !!embeddedId;
  const visible = (key:string) => !resultSection || resultSection === key;
  const { profile } = useSession();
  const manager =
    profile?.userType === "TENANT_STAFF" &&
    profile.roles.includes("SERVICE_MANAGER");
  const location = useLocation();
  const returnTo = location.state?.returnTo;
  const fromDesk =
    typeof returnTo === "string" && returnTo.split("?")[0] === "/app/dashboard";
  const back =
    typeof returnTo === "string" &&
    (fromDesk || ["/app/work-orders","/app/service-requests"].includes(returnTo.split("?")[0]))
      ? returnTo
      : manager ? "/app/service-requests" : "/app/work-orders";
  const [revision, setRevision] = useState(0);
  const [requestPrefill, setRequestPrefill] = useState<{
    key: number;
    lines: RecommendedRequestLine[];
  }>();
  const refresh = () => {
    setRevision((v) => v + 1);
    changed?.();
  };
  const order = useWorkspaceData<Row>(
    "workorders",
    `/work-orders/${id}`,
    revision,
  );
  const mismatch = embedded && order.data && order.data.serviceRequestId !== requestId;
  const redirect = !embedded && manager && order.data?.serviceRequestId;
  const row = mismatch || redirect ? undefined : order.data;
  const detail = useWorkspaceData<Source>(
    "assetM2",
    row?.equipmentId ? `/equipment/${row.equipmentId}/work-orders/${id}` : null,
    revision,
  );
  const equipment = useWorkspaceData<Row>(
    "assetM2",
    !embedded && row?.equipmentId ? `/equipment/${row.equipmentId}` : null,
    revision,
  );
  const parts = useWorkspaceData<Row[]>(
    "inventory",
    row ? `/work-orders/${id}/parts` : null,
    revision,
  );
  const next = workOrderNextStep(row ?? {});
  const visit = asRow(row?.onsite);
  const proposal = asRow(visit.proposal);
  const ticket = asRow(visit.ticket);
  const activeVisit = row?.status === "IN_PROGRESS";
  const canCoordinate =
    Array.isArray(row?.allowedActions) &&
    row.allowedActions.some((action) =>
      ["assign", "update", "cancel"].includes(action),
    );
  const composed = asRow(detail.data?.data);
  const reportSlice = asRow(composed.report);
  const signOff =
    reportSlice.status === "AVAILABLE"
      ? asRow(asRow(reportSlice.data).signOff)
      : {};
  const quote = asRow(proposal.signed);
  const customerId = row?.customerId ?? equipment.data?.customerId;
  const history = sliceRows(composed.history);
  const logs = sliceRows(composed.logs);
  const hasAssignments = sliceRows(composed.assignments).length > 0;
  const hasParts =
    Boolean(parts.data?.length) ||
    Boolean(Array.isArray(ticket.lines) && ticket.lines.length);
  const hasReport =
    reportSlice.status === "AVAILABLE" && Boolean(reportSlice.data);
  const executing = [
    "ACCEPTED",
    "TRAVELLING",
    "IN_PROGRESS",
    "ON_HOLD",
  ].includes(String(row?.status));
  const completed = row?.status === "COMPLETED";
  const showExecution =
    executing || completed || logs.length > 0 || Boolean(row?.startedAt);
  const hasChecklist =
    Array.isArray(row?.checklist) && row.checklist.length > 0;
  const siteId = workOrderSiteId(row ?? {});
  const asset = equipment.data;
  const planned = row?.scheduledStart && row.scheduledEnd;
  const isMaintenance = row?.type === "MAINTENANCE";
  useEffect(() => {
    const key = new URLSearchParams(location.hash?.slice(1)).get("section");
    if (!resultSection && key && row)
      document
        .getElementById("order-" + (key === "files" ? "report" : key))
        ?.scrollIntoView();
  }, [location.hash, row, detail.data, parts.data, resultSection]);
  if (redirect) return <Navigate replace state={location.state} to={{
    pathname: "/app/service-requests/" + redirect,
    search: "?order=" + encodeURIComponent(id),
    hash: location.hash,
  }} />;
  if (mismatch) return <p role="alert">Lệnh không thuộc hồ sơ này.</p>;
  return (
    <div className={embedded ? "wo-detail wo-embedded sd-stack" : "sd-page sm-request-workspace sq-request wo-detail"} key={id}>
      {!embedded && <header className="customer-request">
        <div className="customer-request-top">
          <div>
            <div className="cr-title">
              <Link
                className="ws-text-link"
                to={back}
                aria-label={fromDesk ? "Bàn làm việc" : manager ? "Quản lý dịch vụ" : "Lệnh công việc"}
              >
                <ArrowLeft size={22} />
              </Link>
              <h1>{value(row?.title, "Chi tiết lệnh công việc")}</h1>
              {row && <Badge status={row.status} />}
            </div>
            {row && (
              <div className="customer-request-meta">
                <strong>{value(row.workOrderNo)}</strong>
                <span>
                  {serviceLabels[String(row.type)] ?? value(row.type)}
                </span>
                <time>Tạo lúc {formatDate(row.createdAt, true)}</time>
              </div>
            )}
          </div>
          <RefreshButton refresh={refresh} busy={order.loading} />
        </div>
        {row && (
          <>
            <ServiceProgress status={row.status} />
            <div className="customer-request-next">
              <div>
                <strong>{next[0]}</strong>
                <p>
                  {isMaintenance && completed
                    ? "Kiểm tra báo cáo kỹ thuật và kết quả của kỳ bảo trì."
                    : next[1]}
                </p>
                {activeVisit && Boolean(proposal.diagnosis) && (
                  <p>Chẩn đoán · {value(proposal.diagnosis)}</p>
                )}
                {activeVisit &&
                  visit.step === "REJECTED" &&
                  Boolean(proposal.rejected) && (
                    <p>Lý do · {value(proposal.rejected)}</p>
                  )}
                {activeVisit &&
                  visit.step === "WAITING" &&
                  Array.isArray(ticket.lines) &&
                  ticket.lines.map((line) => {
                    const part =
                      Array.isArray(proposal.lines) &&
                      proposal.lines.find((p) => p.partId === line.partId);
                    return (
                      <p key={line.partId}>
                        {value(part?.name, "Linh kiện")} · Đã cấp{" "}
                        {value(line.quantityIssued)} /{" "}
                        {value(line.quantityRequested)}
                      </p>
                    );
                  })}
              </div>
              {activeVisit &&
                ["REVIEW", "QUOTE", "REJECTED"].includes(String(visit.step)) &&
                Boolean(row.serviceRequestId) &&
                manager && (
                  <Link
                    className="ws-button"
                    to={"/app/service-requests/" + row.serviceRequestId}
                  >
                    Xem phương án
                  </Link>
                )}
            </div>
          </>
        )}
      </header>}
      <DataState loading={order.loading} error={order.error} retry={refresh}>
        {row && (
          <>
            <div
              className={embedded ? "sd-stack" : "sm-request-columns customer-overview"}
              id="order-overview"
            >
              <div className="sm-request-main">
                {visible("overview") && <ServiceCard
                  title={embedded ? value(row.workOrderNo) + " · " + (serviceLabels[String(row.type)] ?? value(row.type)) : "Nội dung công việc"}
                  actions={
                    embedded ? <Badge status={row.status} /> : <PriorityBadge priority={value(row.priority, "NORMAL")} />
                  }
                >
                  {embedded ? <p className="request-overview-description">{next[0]}</p> : <p className="request-overview-description">
                    {value(
                      row.description,
                      isMaintenance
                        ? "Bảo trì định kỳ theo kế hoạch của thiết bị " +
                            value(row.assetCode, value(asset?.assetCode, "")) +
                            "."
                        : "Chưa có mô tả chi tiết.",
                    )}
                  </p>}
                  <ServiceFacts
                    items={[
                      ...(row.currentTechnicianId
                        ? [
                            {
                              label: "Kỹ thuật viên phụ trách",
                              value: (
                                <Link
                                  className="ws-text-link"
                                  to={
                                    "/app/technicians/" +
                                    row.currentTechnicianId
                                  }
                                >
                                  {technicianName(
                                    row.currentTechnicianName,
                                    row.currentTechnicianEmployeeCode,
                                  )}
                                </Link>
                              ),
                            },
                          ]
                        : []),
                      ...(planned
                        ? [
                            {
                              label: "Bắt đầu dự kiến",
                              value: formatDate(row.scheduledStart, true),
                            },
                            {
                              label: "Kết thúc dự kiến",
                              value: formatDate(row.scheduledEnd, true),
                            },
                          ]
                        : row.scheduledStart
                          ? [
                              {
                                label: isMaintenance
                                  ? "Ngày đến hạn"
                                  : "Bắt đầu dự kiến",
                                value: formatDate(
                                  row.scheduledStart,
                                  !isMaintenance,
                                ),
                              },
                            ]
                          : []),
                      ...(row.accessInfo
                        ? [
                            {
                              label: "Liên hệ và tiếp cận",
                              value: value(row.accessInfo),
                            },
                          ]
                        : []),
                      ...(row.originalRoom &&
                      row.originalRoom !== row.currentRoom
                        ? [
                            {
                              label: "Vị trí khi lập lệnh",
                              value: value(row.originalRoom),
                            },
                          ]
                        : []),
                      ...(row.lastMovedAt
                        ? [
                            {
                              label: "Đổi vị trí gần nhất",
                              value: formatDate(row.lastMovedAt, true),
                            },
                          ]
                        : []),
                      ...(!embedded && row.requestNo
                        ? [
                            {
                              label: "Nguồn công việc",
                              value: [
                                row.issueCode,
                                row.requestNo,
                                row.workOrderNo,
                              ]
                                .filter(Boolean)
                                .join(" → "),
                            },
                          ]
                        : []),
                      ...(row.updatedAt && row.updatedAt !== row.createdAt
                        ? [
                            {
                              label: "Cập nhật gần nhất",
                              value: formatDate(row.updatedAt, true),
                            },
                          ]
                        : []),
                    ]}
                  />
                  {Boolean(planned) && (
                    <small className="sd-muted">
                      Lịch dự kiến chưa phải lịch hẹn đã được khách hàng xác
                      nhận.
                    </small>
                  )}
                </ServiceCard>}
                {canCoordinate && !readOnly && (
                  <ManagerOrderActions
                    key={id + ":" + revision}
                    order={row}
                    id={id}
                    refresh={refresh}
                  />
                )}
                {resultSection==="execution" && !(showExecution && (hasChecklist || logs.length)) && !detail.loading && !detail.error && <p>Chưa có nhật ký thực hiện.</p>}
                {visible("execution") && showExecution && (hasChecklist || !!logs.length) && (
                  <div id="order-execution" className="sd-stack">
                    {hasChecklist && (
                      <WorkOrderChecklist key={id} id={id} changed={refresh} />
                    )}
                    {!!logs.length && (
                      <ServiceCard title="Nhật ký thực hiện">
                        <OrderHistory items={logs} />
                      </ServiceCard>
                    )}
                  </div>
                )}
                {resultSection==="report" && !hasReport && !detail.loading && !detail.error && <p>Chưa có báo cáo kỹ thuật.</p>}
                {visible("report") && hasReport && (
                  <div id="order-report">
                    <ServiceCard title="Báo cáo kỹ thuật">
                      <DataState
                        loading={detail.loading}
                        error={detail.error}
                        retry={refresh}
                      >
                        <Slice
                          source={composed.report}
                          empty="Chưa có báo cáo dịch vụ"
                        >
                          {(data) => {
                            const report = asRow(data);
                            return (
                              <>
                                <ServiceFacts
                                  items={[
                                    {
                                      label: "Kết quả",
                                      value:
                                        serviceLabels[String(report.result)] ??
                                        value(report.result),
                                    },
                                    {
                                      label: "Ngày nộp",
                                      value: formatDate(
                                        report.submittedAt,
                                        true,
                                      ),
                                    },
                                  ]}
                                />
                                {[
                                  ["problemDescription", "Sự cố"],
                                  ["rootCause", "Nguyên nhân"],
                                  ["solution", "Giải pháp"],
                                  ["customerSummary", "Tóm tắt cho khách hàng"],
                                ].map(([key, label]) => (
                                  <div key={key}>
                                    <h3>{label}</h3>
                                    <p className="sd-prose">
                                      {value(report[key], "Chưa ghi nhận")}
                                    </p>
                                  </div>
                                ))}
                                {Boolean(report.unresolvedReason) && (
                                  <p className="sd-prose">
                                    Lý do chưa giải quyết ·{" "}
                                    {value(report.unresolvedReason)}
                                  </p>
                                )}
                                {Boolean(
                                  signOff.status &&
                                  signOff.status !== "NOT_APPLICABLE",
                                ) && (
                                  <p className="sd-prose">
                                    <strong>Nghiệm thu · </strong>
                                    {signOff.status === "SIGNED"
                                      ? "Đã ký"
                                      : signOff.status === "CUSTOMER_ABSENT"
                                        ? "Khách vắng mặt"
                                        : signOff.status === "CUSTOMER_REFUSED"
                                          ? "Khách từ chối ký"
                                          : value(signOff.status)}
                                    {Boolean(signOff.notes) && (
                                      <span> · {value(signOff.notes)}</span>
                                    )}
                                  </p>
                                )}
                              </>
                            );
                          }}
                        </Slice>
                      </DataState>
                    </ServiceCard>
                  </div>
                )}
                {(showExecution || hasReport || Boolean(quote.signatureId)) && (
                  <div hidden={!visible("report")} className="sd-stack sq-report">
                    <AttachmentsPanel
                      kind="WORK_ORDER"
                      workOrderId={id}
                      title="Ảnh hiện trường và tệp công việc"
                      signatures={[
                        {
                          label: "Chữ ký báo giá",
                          id: quote.signatureId,
                          signer: quote.signer,
                          title: quote.title,
                          at: quote.at,
                        },
                        {
                          label: "Chữ ký nghiệm thu",
                          id: signOff.signatureAttachmentId,
                          signer: signOff.signerName,
                          title: signOff.signerTitle,
                          at: signOff.signedAt,
                        },
                      ]
                        .filter((sig) => typeof sig.id === "string" && sig.id)
                        .map((sig) => ({
                          id: String(sig.id),
                          label: sig.label,
                          signer: [sig.signer, sig.title]
                            .filter(Boolean)
                            .join(" · "),
                          date: sig.at ? formatDate(sig.at, true) : "",
                        }))}
                      refreshKey={revision}
                    />
                    {reportSlice.status === "AVAILABLE" &&
                      Boolean(reportSlice.data) && (
                        <AttachmentsPanel
                          kind="SERVICE_REPORT"
                          canUpload={manager && completed}
                          workOrderId={id}
                          title="Tài liệu kèm báo cáo"
                          refreshKey={revision}
                        />
                      )}
                  </div>
                )}
              </div>
              <aside className={embedded ? "sd-stack" : "sm-request-aside"}>
                {!embedded && <ServiceCard title="Thiết bị & khách hàng">
                  <DataState
                    loading={equipment.loading}
                    error={equipment.error}
                    retry={refresh}
                  >
                    <Link
                      className="ws-text-link"
                      to={"/app/equipment/" + row.equipmentId}
                    >
                      {value(
                        asset?.displayName,
                        value(
                          asRow(asset?.model).name,
                          value(asset?.assetCode, "Mở hồ sơ thiết bị"),
                        ),
                      )}
                    </Link>
                    <ServiceFacts
                      items={[
                        {
                          label: "Mã thiết bị",
                          value: value(asset?.assetCode, value(row.assetCode)),
                        },
                        { label: "Serial", value: value(asset?.serialNumber) },
                        {
                          label: "Khách hàng",
                          value: (
                            <RelatedName
                              area="organization"
                              path={
                                customerId ? "/customers/" + customerId : null
                              }
                              to={
                                customerId
                                  ? "/app/customers/" + customerId
                                  : undefined
                              }
                              fallback="Chưa tải được tên khách hàng"
                            />
                          ),
                        },
                        {
                          label: "Địa điểm",
                          value: (
                            <RelatedName
                              area="organization"
                              path={siteId ? "/sites/" + siteId : null}
                              fallback="Chưa tải được địa điểm của lệnh"
                            />
                          ),
                        },
                        ...(row.siteAddress
                          ? [
                              {
                                label: "Địa chỉ",
                                value: value(row.siteAddress),
                              },
                            ]
                          : []),
                        ...(row.currentRoom
                          ? [{ label: "Vị trí", value: value(row.currentRoom) }]
                          : []),
                        ...(asset?.status
                          ? [
                              {
                                label: "Tình trạng thiết bị",
                                value: equipmentLifecycleLabel(asset.status),
                              },
                            ]
                          : []),
                        ...(siteId &&
                        asset?.customerSiteId &&
                        siteId !== asset.customerSiteId
                          ? [
                              {
                                label:
                                  "Địa điểm hiện tại của thiết bị (khác với lệnh)",
                                value: (
                                  <RelatedName
                                    area="organization"
                                    path={"/sites/" + asset.customerSiteId}
                                  />
                                ),
                              },
                            ]
                          : []),
                      ]}
                    />
                    {(!row.siteAddress ||
                      (Boolean(row.locationId) && !row.currentRoom)) && (
                      <WorkOrderLocation order={row} />
                    )}
                  </DataState>
                </ServiceCard>}
                {detail.error && (
                  <DataState
                    loading={false}
                    error={detail.error}
                    retry={refresh}
                  >
                    {null}
                  </DataState>
                )}
                {visible("history") && (!!history.length || hasAssignments) && (
                  <div id="order-history" className="sd-stack">
                    {!!history.length && (
                      <ServiceCard title={embedded ? "Lịch sử lệnh" : "Lịch sử xử lý"}>
                        <OrderHistory items={history.slice().reverse()} />
                      </ServiceCard>
                    )}
                    {hasAssignments && (
                      <ServiceCard title="Lịch sử phân công">
                        <DataState
                          loading={detail.loading}
                          error={detail.error}
                          retry={refresh}
                        >
                          <Slice
                            source={composed.assignments}
                            empty="Chưa phân công"
                          >
                            {(data) =>
                              Array.isArray(data) && data.length ? (
                                <ol className="sd-history">
                                  {(data as Row[]).map((item) => (
                                    <li key={String(item.id)}>
                                      <Link
                                        to={`/app/technicians/${item.technicianId}`}
                                      >
                                        {technicianName(
                                          item.technicianName,
                                          item.technicianEmployeeCode,
                                        )}
                                      </Link>
                                      <p>
                                        {serviceLabels[String(item.status)] ?? (
                                          <Badge status={item.status} />
                                        )}
                                      </p>
                                      <ServiceFacts
                                        items={[
                                          {
                                            label: "Phân công lúc",
                                            value: formatDate(
                                              item.assignedAt,
                                              true,
                                            ),
                                          },
                                          {
                                            label: "Nhận việc lúc",
                                            value: formatDate(
                                              item.acceptedAt,
                                              true,
                                            ),
                                          },
                                          {
                                            label: "Gỡ phân công lúc",
                                            value: formatDate(
                                              item.unassignedAt,
                                              true,
                                            ),
                                          },
                                        ]}
                                      />
                                      {Boolean(item.reason) && (
                                        <BusinessValues data={item.reason} />
                                      )}
                                    </li>
                                  ))}
                                </ol>
                              ) : (
                                <EmptyState
                                  title="Chưa phân công"
                                  description="Chọn kỹ thuật viên trong mục Tổng quan để bắt đầu."
                                />
                              )
                            }
                          </Slice>
                        </DataState>
                      </ServiceCard>
                    )}
                  </div>
                )}
                {!embedded && <RelatedRecords key={id} order={row} orderId={id} refresh={refresh} />}
              </aside>
            </div>
            {visible("overview") && (completed || hasReport) && (
              <ServiceCard
                title={
                  isMaintenance ? "Kết quả bảo trì" : "Kết quả và xác nhận"
                }
              >
                <WorkOrderReadiness
                  order={row}
                  parts={parts.data}
                  partsUnavailable={Boolean(parts.error)}
                  revision={revision}
                />
              </ServiceCard>
            )}
            {(resultSection==="parts" || (!resultSection && (hasParts || (manager && executing) || Boolean(parts.error)))) && (
              <div id="order-parts" className="sd-stack">
                {manager && (
                  <details className="sm-request-fold" open={hasParts}>
                    <summary>
                      {hasParts ? "Phiếu phụ tùng" : "Yêu cầu phụ tùng"}
                    </summary>
                    <WorkOrderPartRequests
                      key={`${id}:${getSessionGeneration()}`}
                      workOrderId={id}
                      workOrderNo={value(row.workOrderNo, "Lệnh đang mở")}
                      status={row.status}
                      prefill={requestPrefill}
                    />
                    {Boolean(row.serviceRequestId) && (
                      <details className="sm-request-fold">
                        <summary>
                          Tham khảo phụ tùng theo báo giá đã duyệt
                        </summary>
                        <RecommendedParts
                          workOrderId={id}
                          onUseForRequest={(lines) =>
                            setRequestPrefill((current) => ({
                              key: (current?.key ?? 0) + 1,
                              lines,
                            }))
                          }
                        />
                      </details>
                    )}
                  </details>
                )}
                {(Boolean(parts.data?.length) || Boolean(parts.error)) && (
                  <ServiceCard
                    title="Phụ tùng của công việc"
                    description="Phân biệt lượng xuất, lượng trả, xác nhận sử dụng và lượng cần đối soát."
                  >
                    <DataState
                      loading={parts.loading}
                      error={parts.error}
                      retry={refresh}
                    >
                      {Array.isArray(parts.data) && parts.data.length ? (
                        <div className="ws-table-wrap">
                          <table className="ws-table">
                            <thead>
                              <tr>
                                {[
                                  "Phụ tùng",
                                  "Đã xuất",
                                  "Đã trả",
                                  "Đã xác nhận dùng",
                                  "Chưa đối soát",
                                ].map((label) => (
                                  <th key={label}>{label}</th>
                                ))}
                              </tr>
                            </thead>
                            <tbody>
                              {parts.data.map((item) => (
                                <tr key={String(item.id)}>
                                  <td data-label="Phụ tùng">
                                    <strong>
                                      {value(
                                        asRow(item.partSnapshot).name,
                                        "Phụ tùng chưa có tên",
                                      )}
                                    </strong>
                                    <small>
                                      {value(asRow(item.partSnapshot).sku, "")}
                                    </small>
                                  </td>
                                  <td data-label="Đã xuất">
                                    {value(
                                      item.quantityIssued,
                                      "Chưa có số liệu",
                                    )}
                                  </td>
                                  <td data-label="Đã trả">
                                    {value(
                                      item.quantityReturned,
                                      "Chưa có số liệu",
                                    )}
                                  </td>
                                  <td data-label="Đã xác nhận dùng">
                                    {value(
                                      item.quantityConfirmedUsed,
                                      "Chưa có số liệu",
                                    )}
                                  </td>
                                  <td data-label="Chưa đối soát">
                                    {value(
                                      item.quantityUnreconciled,
                                      "Chưa có số liệu",
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <EmptyState
                          title="Chưa ghi nhận phụ tùng"
                          description="Các lần xuất và trả kho gắn với lệnh này sẽ xuất hiện tại đây."
                        />
                      )}
                      {Array.isArray(parts.data) &&
                        parts.data.map((item) => (
                          <UsageLedger key={String(item.id)} item={item} />
                        ))}
                    </DataState>
                    <p className="sd-muted">
                      Việc xuất/nhận trả và đối soát do người có quyền kho hoặc
                      kỹ thuật viên thực hiện. Chưa có thông tin chi phí không
                      đồng nghĩa phụ tùng miễn phí.
                    </p>
                  </ServiceCard>
                )}
              </div>
            )}
          </>
        )}
      </DataState>
    </div>
  );
}
