import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { StatusBadge } from "../../components/Badges";
import { useSession, type Profile } from "../../auth/session";
import type { Page } from "../../types/domain";
import { useWorkspaceData, formatDate } from "../workspace/workspace-data";
import { DataState, Pagination } from "../workspace/WorkspaceUI";
import { quantityText } from "../workspace/ui-values";
import { StockMutation } from "./stock-mutation";
import { getSessionGeneration } from "../../auth/session";
import "./warehouse-operations.css";
import {
  RefreshCw,
  ShieldAlert,
} from "lucide-react";
import { type ReceiptPart } from "./ReceiptPartPicker";
import { InventoryDialog } from "./InventoryDialog";
import { SupportDocumentForm } from "./SupportDocumentForm";
import { EmptyState } from "../workspace/WorkspaceUI";

type Warehouse = {
  id: string;
  name: string;
  code: string;
  branchId: string;
  status: string;
};
type Assignment = {
  userId: string;
  userName: string;
  warehouseId: string;
  warehouse: Warehouse;
};
type Transfer = {
  id: string;
  transferNo: string;
  sourceWarehouseId: string;
  destinationWarehouseId: string;
  source?: Warehouse;
  destination?: Warehouse;
  part?: { name: string; sku: string; unit: string };
  deliveryMode: string;
  status: string;
  quantityRequested: string;
  quantityApproved: string;
  quantityShipped: string;
  quantityReceived: string;
  quantityUsed: string;
  quantityReturned: string;
  quantityResolved: string;
  partRequestId?: string;
  reason: string;
  workOrderId?: string;
  workOrderNo?: string;
  technicianUserId?: string;
  urgent: boolean;
  neededOn?: string | null;
  lotNumber?: string | null;
  serialNumber?: string | null;
  equipmentModelCode?: string | null;
  version: number;
  sourceConfirmedBy?: string;
  destinationConfirmedBy?: string;
};
const labels: Record<string, string> = {
  REQUESTED: "Chờ duyệt",
  APPROVED: "Chờ xuất kho",
  IN_TRANSIT: "Đang giao",
  RECEIVED: "Đã nhận, chờ xử lý hoặc đối soát",
  REPORTED: "Chờ đối soát với kỹ thuật viên",
  CLOSED: "Hoàn tất",
  CANCELLED: "Đã hủy",
  REJECTED: "Đã từ chối",
};
const documentStatuses = {
  PENDING: { label: "Chờ xử lý", tone: "NEW" },
  PROCESSING: { label: "Đang xử lý", tone: "PROCESSING" },
  COMPLETED: { label: "Hoàn tất", tone: "CLOSED" },
  STOPPED: { label: "Đã dừng", tone: "CANCELLED" },
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Không thể hoàn tất thao tác.";

export function WarehouseAssignmentPanel({
  warehouseId,
  onSaved,
}: {
  warehouseId?: string;
  onSaved?: () => void;
}) {
  const { profile } = useSession();
  const admin = profile?.roles.includes("TENANT_ADMIN");
  const [revision, setRevision] = useState(0),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const [selectedWarehouse, setSelectedWarehouse] = useState(warehouseId ?? "");
  const [staffSearch, setStaffSearch] = useState("");
  const warehouses = useWorkspaceData<Page<Warehouse>>(
    "inventory",
    admin ? "/warehouses?pageSize=100&status=ACTIVE" : null,
    revision,
  );
  const users = useWorkspaceData<
    Page<{ id: string; fullName: string; roles: string[]; status: string }>
  >(
    "identity",
    admin
      ? `/users?pageSize=100&role=INVENTORY_STAFF&status=ACTIVE&q=${encodeURIComponent(staffSearch)}`
      : null,
    revision,
  );
  const selectedBranch = warehouses.data?.items.find(
    (w) => w.id === selectedWarehouse,
  )?.branchId;
  const branchUsers = useWorkspaceData<
    { userId: string; isPrimary: boolean }[]
  >(
    "organization",
    admin && selectedBranch ? `/branches/${selectedBranch}/users` : null,
    revision,
  );
  const assignments = useWorkspaceData<Assignment[]>(
    "inventory",
    admin ? "/warehouse-assignments" : null,
    revision,
  );
  const history = useWorkspaceData<
    Page<{
      id: string;
      createdAt: string;
      actorId: string;
      after: { userName?: string; warehouseId?: string; reason?: string };
    }>
  >(
    "inventory",
    admin ? "/warehouse-assignment-history?pageSize=20" : null,
    revision,
  );
  if (!admin) return null;
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError("");
    try {
      const result = await api.inventory<{ warning?: string }>(
        `/warehouse-assignments/${values.userId}`,
        {
          method: "PUT",
          body: { warehouseId: values.warehouseId, reason: values.reason },
        },
      );
      setNotice(
        result.warning ??
          "Đã cập nhật phân công. Quyền áp dụng từ lần truy cập kế tiếp.",
      );
      setRevision((v) => v + 1);
      onSaved?.();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="m1-card inventory-ops-card">
      <h2>Phân công thủ kho</h2>
      <p>
        Mỗi nhân viên được phân công một kho thuộc chi nhánh chính của mình.
      </p>
      <DataState {...assignments} retry={() => setRevision((v) => v + 1)}>
        <ul className="inventory-assignees">
          {assignments.data
            ?.filter((a) => !warehouseId || a.warehouseId === warehouseId)
            .map((a) => (
              <li key={a.userId}>
                <strong>{a.userName}</strong>
                <span>{a.warehouse.name}</span>
              </li>
            ))}
        </ul>
      </DataState>
      {warehouses.error && <p role="alert">{warehouses.error}</p>}
      {users.error && <p role="alert">{users.error}</p>}
      {branchUsers.error && <p role="alert">{branchUsers.error}</p>}
      {warehouses.data?.items
        .filter(
          (w) =>
            !assignments.loading &&
            !assignments.error &&
            !assignments.data?.some((a) => a.warehouseId === w.id),
        )
        .map((w) => (
          <p className="inventory-warning" key={w.id}>
            {w.name}: chưa có nhân viên được phân công. Kiểm tra tồn và phiếu mở
            trước khi tiếp tục.
          </p>
        ))}
      <form onSubmit={(e) => void save(e)}>
        <fieldset
          className="inventory-ops-form"
          disabled={busy || warehouses.loading}
        >
          <label>
            Kho
            <select
              name="warehouseId"
              value={selectedWarehouse}
              onChange={(e) => setSelectedWarehouse(e.target.value)}
              required
            >
              <option value="">Chọn kho</option>
              {warehouses.data?.items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} · {w.code}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tìm nhân viên
            <input
              value={staffSearch}
              onChange={(e) => setStaffSearch(e.target.value)}
              placeholder="Tên hoặc email thủ kho"
            />
          </label>
          <label>
            Nhân viên
            <select
              key={selectedWarehouse + staffSearch}
              name="userId"
              disabled={
                !selectedBranch ||
                branchUsers.loading ||
                !!branchUsers.error ||
                users.loading
              }
              required
            >
              <option value="">
                {selectedBranch
                  ? "Chọn thủ kho cùng chi nhánh"
                  : "Chọn kho trước"}
              </option>
              {users.data?.items
                .filter(
                  (u) =>
                    u.status === "ACTIVE" &&
                    u.roles.includes("INVENTORY_STAFF") &&
                    branchUsers.data?.some(
                      (b) => b.userId === u.id && b.isPrimary,
                    ),
                )
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.fullName}
                    {!assignments.data?.some((a) => a.userId === u.id)
                      ? " · cần phân công"
                      : ""}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Lý do phân công/thay đổi
            <input name="reason" required maxLength={2000} />
          </label>
          <button
            className="ws-button"
            disabled={
              busy ||
              !selectedBranch ||
              users.loading ||
              branchUsers.loading ||
              !!branchUsers.error ||
              !!users.error
            }
          >
            Lưu phân công
          </button>
        </fieldset>
      </form>
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      <details>
        <summary>Lịch sử phân công thủ kho</summary>
        <DataState {...history} retry={() => setRevision((v) => v + 1)}>
          {history.data?.items.map((h) => (
            <p key={h.id}>
              {formatDate(h.createdAt, true)} · {h.after.userName} →{" "}
              {warehouses.data?.items.find((w) => w.id === h.after.warehouseId)
                ?.name ?? "Kho đã phân công"}{" "}
              · {h.after.reason}
            </p>
          ))}
        </DataState>
      </details>
    </section>
  );
}

type LineView = "history" | "process" | "cancel";
type SupportDocument = { id: string; documentNo: string; createdAt: string; documentStatus: keyof typeof documentStatuses; lines: Transfer[] };

const supportQueueLabels = {
  approval: "Chờ duyệt",
  dispatch: "Chờ xuất kho",
  incoming: "Chờ nhận hàng",
  waiting: "Đang chờ kho khác",
  open: "Phiếu đang theo dõi",
};
export type WarehouseSupportQueue = "" | keyof typeof supportQueueLabels;

export function WarehouseSupport({
  warehouseId,
  partId,
  partRequestId,
  workOrderId,
  documentId,
  onSaved,
  queueFilter,
}: {
  warehouseId?: string;
  partId?: string;
  partRequestId?: string;
  workOrderId?: string;
  documentId?: string;
  onSaved?: () => void;
  queueFilter?: { value: WarehouseSupportQueue; onChange: (value: WarehouseSupportQueue) => void };
}) {
  const { profile } = useSession();
  const staff =
    profile?.roles.includes("INVENTORY_STAFF") &&
    !profile.roles.includes("TENANT_ADMIN");
  const [revision, setRevision] = useState(0),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(""),
    [creating, setCreating] = useState(false);
  const [direction, setDirection] = useState("");
  const queueDirection = queueFilter?.value === "incoming" ? "inbound"
    : queueFilter?.value === "approval" || queueFilter?.value === "dispatch" ? "outbound" : "";
  const activeDirection = queueDirection || direction;
  const [openId, setOpenId] = useState("");
  const [selected, setSelected] = useState<Transfer | null>(null);
  const [lineView, setLineView] = useState<LineView>("history");
  const fixedPart = useWorkspaceData<ReceiptPart>(
    "inventory",
    partId ? `/parts/${partId}` : null,
    revision,
  );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  const locked = useRef(false);
  const scope = `${profile?.tenantId}:${profile?.id}`;
  const generation = getSessionGeneration();
  const mutation = useMemo(
    () => new StockMutation(scope, generation, "warehouse-support"),
    [scope, generation],
  );
  const reload = () => setRevision((v) => v + 1);
  const query = new URLSearchParams({
    page: String(page),
    pageSize: "20",
  });
  if (warehouseId && (queueFilter || activeDirection)) query.set("warehouseId", warehouseId);
  if (warehouseId && activeDirection && !documentId) query.set("direction", activeDirection);
  if (documentId) query.set("documentId", documentId);
  else if (queueFilter?.value) query.set("queue", queueFilter.value);
  else if (status) query.set("documentStatus", status);
  if (workOrderId) query.set("workOrderId", workOrderId);
  if (partId) query.set("partId", partId);
  if (partRequestId) query.set("partRequestId", partRequestId);
  const list = useWorkspaceData<Page<SupportDocument>>(
    "inventory",
    `/warehouse-support-documents?${query}`,
    revision,
  );
  const openDocument = list.data?.items.find(doc => doc.id === openId);
  function closeLine() {
    setSelected(null);
    if (error) reload();
    setError("");
  }
  async function run(path: string, body: Record<string, unknown>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await mutation.execute({ mode: "SUPPORT", path, body });
      if (creating) {
        setDirection("inbound");
        setStatus("");
        setPage(1);
        if (queueFilter?.value) queueFilter.onChange("");
      }
      setNotice(lineView === "cancel" && selected ? `Đã hủy yêu cầu ${selected.transferNo}.` : selected ? `Đã cập nhật dòng ${selected.transferNo}.` : "Đã gửi phiếu hỗ trợ liên kho.");
      setSelected(null);
      setCreating(false);
      reload();
      onSaved?.();
    } catch (e) {
      setError(errorText(e));
      if (!selected || mutation.pending) {
        setSelected(null);
        setOpenId("");
        reload();
      }
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="m1-card inventory-ops-card inventory-support-panel">
      <div className="inventory-ops-heading">
        <div>
          <h2>Phiếu hỗ trợ liên kho</h2>
        </div>
        <div className="ws-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={reload}
            disabled={busy}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Làm mới
          </button>
          {staff && warehouseId && (
            <button
              type="button"
              className="ws-button"
              disabled={busy || !!mutation.pending || !!(partId && !fixedPart.data)}
              onClick={() => {
                setCreating(true);
                setError("");
                setNotice("");
              }}
            >
              Xin kho khác hỗ trợ
            </button>
          )}
        </div>
      </div>
      {partId && fixedPart.error && <p role="alert" className="m1-error">{fixedPart.error}</p>}
      {!creating && !selected && error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {mutation.pending && (
        <div className="inventory-warning">
          Lần gửi trước chưa rõ kết quả.{" "}
          <button
            type="button"
            className="ws-button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void mutation
                .execute()
                .then(() => {
                  reload();
                  setNotice("Đã đọc lại kết quả.");
                  onSaved?.();
                })
                .catch((e) => setError(errorText(e)))
                .finally(() => setBusy(false));
            }}
          >
            Gửi lại đúng giao dịch
          </button>
        </div>
      )}
      {creating && warehouseId && (!partId || fixedPart.data) && (
        <InventoryDialog wide title="Xin kho khác hỗ trợ"
          context="Hàng được chuyển về kho của bạn. Kho hỗ trợ có thể duyệt toàn bộ, duyệt một phần hoặc từ chối từng dòng."
          busy={busy} onClose={() => setCreating(false)}>
          <SupportDocumentForm warehouseId={warehouseId} partRequestId={partRequestId}
            initialPart={fixedPart.data ?? null} busy={busy} pending={!!mutation.pending}
            submitError={error}
            onCancel={() => setCreating(false)}
            onSubmit={body => run("/warehouse-support-documents",body)} />
        </InventoryDialog>
      )}
      {openDocument && !selected && (
        <SupportDocumentDialog doc={openDocument} warehouseId={warehouseId}
          notice={notice} onClose={() => setOpenId("")}
          onSelect={(row, view) => {
            setNotice("");
            setError("");
            setSelected(row);
            setLineView(view);
          }} />
      )}
      {selected && lineView === "history" && (
        <TransferHistoryDialog row={selected} onClose={closeLine} />
      )}
      {selected && lineView === "cancel" && (
        <CancelTransferDialog row={selected} busy={busy} error={error} onClose={closeLine}
          onConfirm={note => void run(`/warehouse-support/${selected.id}/cancel`, {
            expectedVersion: selected.version, note,
          })} />
      )}
      {selected && lineView === "process" && (
        <TransferDialog
          row={selected}
          warehouseId={warehouseId}
          busy={busy}
          error={error}
          onClose={closeLine}
          onAction={(action,body) => void run(`/warehouse-support/${selected.id}/${action}`, {
            expectedVersion:selected.version,...body,
          })}
        />
      )}
      {documentId && queueFilter && (
        <button type="button" className="ws-button ws-button--secondary"
          onClick={() => queueFilter.onChange(queueFilter.value)}>Về danh sách phiếu hỗ trợ</button>
      )}
      {!documentId && <div className="inventory-support-filters">
        {warehouseId && (
          <div role="group" aria-label="Hướng chuyển hàng" className="support-directions">
            {[["", "Tất cả phiếu"], ["inbound", "Kho mình nhận"], ["outbound", "Kho mình gửi"]].map(([value, label]) => (
              <button type="button" key={value} aria-pressed={activeDirection === value}
                disabled={busy} onClick={() => {
                  setOpenId("");
                  setDirection(value);
                  setPage(1);
                  setNotice("");
                  if (queueDirection && queueFilter) {
                    setStatus("");
                    queueFilter.onChange("");
                  }
                }}>{label}</button>
            ))}
          </div>
        )}
        {queueFilter?.value && (
          <button type="button" className="ws-button ws-button--secondary"
            aria-label={`Bỏ lọc ${supportQueueLabels[queueFilter.value]}`}
            disabled={busy} onClick={() => {
              setPage(1);
              setStatus("");
              setOpenId("");
              if (queueDirection) setDirection(queueDirection);
              queueFilter.onChange("");
            }}>
            {supportQueueLabels[queueFilter.value]}
            <span aria-hidden="true">×</span>
          </button>
        )}
        <label className="inventory-ops-filter">
          <span>Trạng thái phiếu</span>
          <select value={queueFilter?.value ? "" : status} disabled={busy} onChange={event => {
            setOpenId("");
            setStatus(event.target.value);
            if (queueDirection) setDirection(queueDirection);
            setPage(1);
            if (queueFilter?.value) queueFilter.onChange("");
          }}>
            <option value="">Tất cả trạng thái</option>
            {Object.entries(documentStatuses).map(([value, item]) => (
              <option key={value} value={value}>{item.label}</option>
            ))}
          </select>
        </label>
      </div>}
      <DataState {...list} retry={reload}>
        {!list.loading && !list.error && !list.data?.items.length && (
          <EmptyState
            title={
              documentId ? "Không tìm thấy phiếu hỗ trợ" : queueFilter?.value
                ? "Không có phiếu thuộc nhóm công việc này" : status
                ? "Không có phiếu theo trạng thái này"
                : "Chưa có yêu cầu hỗ trợ liên kho"
            }
            description={
              documentId ? "Quay về danh sách để xem các phiếu của kho." : queueFilter?.value || status
                ? "Đổi bộ lọc để xem các phiếu khác của kho."
                : "Khi thiếu phụ tùng, tạo yêu cầu để kho khác trong doanh nghiệp hỗ trợ."
            }
          />
        )}
        {!!list.data?.items.length && (
          <div className="inventory-table-scroll" role="region" aria-label="Các phiếu hỗ trợ liên kho" tabIndex={0}>
            <table className="inventory-list-table inventory-support-table support-documents">
              <thead><tr>
                {["Mã phiếu", ...(warehouseId ? ["Hướng chuyển hàng"] : ["Kho gửi", "Kho nhận"]), "Ngày tạo", "Cần trước", "Phụ tùng", "Trạng thái phiếu", "Thao tác"].map(
                  label => <th key={label} scope="col">{label}</th>
                )}
              </tr></thead>
              <tbody>
                {list.data.items.map(doc => {
                  const first = doc.lines[0];
                  const inbound = first?.destinationWarehouseId === warehouseId;
                  const pending = doc.lines.filter(line => !["CANCELLED", "REJECTED", "CLOSED"].includes(line.status));
                  const fulfilled = doc.lines.filter(line => line.status === "CLOSED").length;
                  const todo = pending.flatMap(line => {
                    const action = transferActions(line, warehouseId, profile).actions.find(a => a !== "cancel");
                    return action ? [action] : [];
                  });
                  const urgent = pending.some(line => line.urgent);
                  return (
                    <tr key={doc.id}>
                      <td><strong>{doc.documentNo}</strong>{urgent && <span className="inventory-urgent">Khẩn</span>}</td>
                      {warehouseId ? <>
                        <td>{inbound ? "Nhận từ" : "Gửi đến"}{" "}
                          <strong>{(inbound ? first?.source : first?.destination)?.name ?? "—"}</strong>
                        </td>
                      </> : <>
                        <td>{first?.source?.name ?? "—"}</td>
                        <td>{first?.destination?.name ?? "—"}</td>
                      </>}
                      <td>{formatDate(doc.createdAt, true)}</td>
                      <td>{first?.neededOn ? formatDate(first.neededOn) : "—"}</td>
                      <td>{doc.lines.length} loại
                        {doc.documentStatus === "COMPLETED" && <small>Đã cấp {fulfilled}/{doc.lines.length} dòng</small>}
                        {doc.documentStatus === "STOPPED" && <small>Không cấp hàng</small>}
                      </td>
                      <td>
                        <DocumentStatus doc={doc} />
                        {todo.length > 0 && <small>{todo.every(a => a === todo[0])
                          ? `${actionLabels[todo[0]]} · ${todo.length} dòng` : `${todo.length} dòng cần bạn xử lý`}</small>}
                      </td>
                      <td>
                        <button type="button" className="ws-button ws-button--secondary"
                          disabled={busy || !!mutation.pending} aria-label={`Xem chi tiết phiếu ${doc.documentNo}`}
                          onClick={() => {setNotice(""); setOpenId(doc.id)}}>
                          Xem chi tiết
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!!list.data?.total && (
          <Pagination page={page} total={list.data.total} onChange={setPage} />
        )}
      </DataState>
    </section>
  );
}

function DocumentStatus({ doc }: { doc: SupportDocument }) {
  const state = documentStatuses[doc.documentStatus];
  return state ? <StatusBadge status={state.tone} label={state.label} /> : <>—</>;
}

function SupportDocumentDialog({ doc, warehouseId, notice, onSelect, onClose }: {
  doc: SupportDocument;
  warehouseId?: string;
  notice: string;
  onSelect: (row: Transfer, view: LineView) => void;
  onClose: () => void;
}) {
  const {profile} = useSession();
  const first = doc.lines[0];
  return (
    <InventoryDialog wide title={`Phiếu ${doc.documentNo}`}
      context={`${first?.source?.name ?? "Kho hỗ trợ"} → ${first?.destination?.name ?? "Kho nhận"} · ${formatDate(doc.createdAt, true)}`}
      busy={false} onClose={onClose}>
      <div className="inventory-dialog-body support-document-body">
        <div className="support-document-info">
          <strong>Phụ tùng yêu cầu ({doc.lines.length})</strong>
          <DocumentStatus doc={doc} />
          {first?.neededOn && <span>Cần trước {formatDate(first.neededOn)}</span>}
          {first?.reason && <p>Lý do · {first.reason}</p>}
          {notice && <p role="status">{notice}</p>}
        </div>
        <div className="inventory-table-scroll" role="region" aria-label="Phụ tùng yêu cầu" tabIndex={0}>
          <table className="inventory-list-table inventory-support-table support-items">
            <thead><tr>
              <th scope="col">Phụ tùng</th>
              <th scope="col">Model</th>
              <th scope="col">Đơn vị</th>
              {["Yêu cầu", "Đã duyệt", "Đã xuất", "Thực nhận"].map(label =>
                <th key={label} className="inventory-number" scope="col">{label}</th>)}
              <th scope="col">Trạng thái dòng</th>
              <th scope="col">Thao tác</th>
            </tr></thead>
            <tbody>
              {doc.lines.map(row => {
                const {actions} = transferActions(row, warehouseId, profile);
                const actionable = actions.find(action => action !== "cancel");
                const part = row.part?.name ?? "Phụ tùng";
                return (
                  <tr key={row.id}>
                    <td>
                      <strong>{part}</strong>
                      {row.urgent && <span className="inventory-urgent">Khẩn</span>}
                      <small>{[row.part?.sku,row.lotNumber,row.serialNumber].filter(Boolean).join(" · ")}</small>
                    </td>
                    <td>{row.equipmentModelCode || "—"}</td>
                    <td>{row.part?.unit || "—"}</td>
                    <td className="inventory-number"><strong>{quantityText(row.quantityRequested)}</strong></td>
                    <td className="inventory-number">{quantityText(row.quantityApproved)}</td>
                    <td className="inventory-number">{quantityText(row.quantityShipped)}</td>
                    <td className="inventory-number">{quantityText(row.quantityReceived)}</td>
                    <td><TransferStatus row={row} /></td>
                    <td>
                      <div className="support-item-actions">
                        <button type="button" className="ws-button ws-button--secondary"
                          aria-label={`Lịch sử ${part}`} onClick={() => onSelect(row, "history")}>Lịch sử</button>
                        {actionable && (
                          <button type="button" className="ws-button"
                            aria-label={`${actionLabels[actionable]} ${part}`} onClick={() => onSelect(row, "process")}>
                            {actionLabels[actionable]}
                          </button>
                        )}
                        {actions.includes("cancel") && (
                          <button type="button" className="ws-button ws-button--secondary support-danger"
                            aria-label={`Hủy yêu cầu ${part}`} onClick={() => onSelect(row, "cancel")}>Hủy yêu cầu</button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <div className="inventory-dialog-footer ws-actions">
        <button type="button" className="ws-button ws-button--secondary" onClick={onClose}>Đóng</button>
      </div>
    </InventoryDialog>
  );
}

function CancelTransferDialog({row, busy, error, onClose, onConfirm}: {
  row: Transfer;
  busy: boolean;
  error: string;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  return (
    <InventoryDialog title="Hủy yêu cầu phụ tùng" context={row.transferNo} busy={busy} onClose={onClose}>
      <form className="inventory-dialog-form" onSubmit={event => {
        event.preventDefault();
        if (!busy && note.trim()) onConfirm(note.trim());
      }}>
        <div className="inventory-dialog-body inventory-dialog-content support-line-detail">
          <p>Bạn muốn hủy yêu cầu <strong>{quantityText(row.quantityRequested)} {row.part?.unit} {row.part?.name}</strong> ({row.part?.sku})?</p>
          <label>Lý do hủy yêu cầu *
            <textarea rows={3} required maxLength={2000} value={note} disabled={busy}
              onChange={event => setNote(event.target.value)} />
          </label>
          {error && <p role="alert" className="m1-error">{error}</p>}
        </div>
        <div className="inventory-dialog-footer ws-actions">
          <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={onClose}>Quay lại</button>
          <button type="submit" className="ws-button ws-button--secondary support-danger" disabled={busy || !note.trim()}>
            {busy ? "Đang hủy…" : "Xác nhận hủy"}
          </button>
        </div>
      </form>
    </InventoryDialog>
  );
}

const actionLabels: Record<string, string> = {
  approve: "Xét duyệt", ship: "Xuất kho", receive: "Nhận hàng", resolve: "Xử lý thiếu hàng",
  report: "Báo cáo sử dụng", return: "Nhận hàng trả",
  "confirm-source": "Đối soát", "confirm-destination": "Đối soát",
};

function outstanding(row: Transfer) {
  return Math.max(0, Math.round(Number(row.quantityShipped) * 100) -
    Math.round(Number(row.quantityReceived) * 100) - Math.round(Number(row.quantityResolved ?? 0) * 100)) / 100;
}

function hasShortage(row: Transfer) {
  return row.deliveryMode === "WAREHOUSE" && row.status === "RECEIVED" && outstanding(row) > 0;
}

function transferLabel(row: Transfer) {
  if (hasShortage(row)) return "Đã báo thiếu hàng";
  if (row.status === "RECEIVED") return row.deliveryMode === "WAREHOUSE" ? "Chờ đối soát" : "Chờ kỹ thuật viên báo cáo";
  if (row.status === "CLOSED" && Number(row.quantityResolved) > 0) return "Đã xử lý thiếu hàng";
  if (row.status === "IN_TRANSIT" && Number(row.quantityReceived) > 0) return "Chờ nhận số còn lại";
  return labels[row.status] ?? row.status;
}

function TransferStatus({row}: {row: Transfer}) {
  const tone = ["REQUESTED", "APPROVED", "IN_TRANSIT", "RECEIVED", "REPORTED"].includes(row.status)
    ? "PROCESSING" : row.status;
  return <StatusBadge status={hasShortage(row) ? "REJECTED" : tone} label={transferLabel(row)} />;
}

function transferActions(r: Transfer, warehouseId: string | undefined, profile: Profile | null) {
  const physicalStaff =
    profile?.roles.includes("INVENTORY_STAFF") &&
    !profile.roles.includes("TENANT_ADMIN");
  const source = physicalStaff && warehouseId === r.sourceWarehouseId,
    destination = physicalStaff && warehouseId === r.destinationWarehouseId;
  const technician =
    r.technicianUserId === profile?.id &&
    profile?.roles.includes("TECHNICIAN") &&
    !profile.roles.includes("TENANT_ADMIN");
  const actions: string[] = [];
  if (source && r.status === "REQUESTED") actions.push("approve", "reject");
  if (destination && r.status === "REQUESTED")
    actions.push("cancel");
  if (source && r.status === "APPROVED") actions.push("ship");
  if (
    r.status === "IN_TRANSIT" &&
    (r.deliveryMode === "TECHNICIAN" ? technician : destination)
  )
    actions.push("receive");
  if (source && (hasShortage(r) || (r.deliveryMode === "TECHNICIAN" && r.status === "IN_TRANSIT"))) actions.push("resolve");
  if (technician && r.status === "RECEIVED") actions.push("report");
  const reconciled =
    Math.round(Number(r.quantityUsed) * 100) +
      Math.round(Number(r.quantityReturned) * 100) ===
    Math.round(Number(r.quantityReceived) * 100);
  if (r.status === "REPORTED") {
    if (source && !reconciled) actions.push("return");
    if (reconciled && source && !r.sourceConfirmedBy)
      actions.push("confirm-source");
    if (reconciled && destination && !r.destinationConfirmedBy)
      actions.push("confirm-destination");
  }
  if (r.deliveryMode === "WAREHOUSE" && r.status === "RECEIVED" && !hasShortage(r)) {
    if (source && !r.sourceConfirmedBy) actions.push("confirm-source");
    if (destination && !r.destinationConfirmedBy)
      actions.push("confirm-destination");
  }
  return { actions, technician };
}

type TransferEvent = {
  id: string;
  action: string;
  createdAt: string;
  after?: Partial<Transfer> & { note?: string; actionQuantity?: string };
};

function transferEventDetails(event: TransferEvent, row: Transfer): {
  title: string;
  warehouse?: string;
  quantity?: string;
} {
  const data = event.after;
  const action = event.action.replaceAll("-", "_");
  const source = row.source?.name;
  const destination = row.destination?.name;
  const unit = row.part?.unit ?? "";
  const amount = (value?: string) => value == null ? undefined : `${quantityText(value)} ${unit}`;
  switch (action) {
    case "REQUEST": return { title: "Gửi yêu cầu", warehouse: destination, quantity: amount(data?.quantityRequested) };
    case "APPROVE":
      if (data?.quantityApproved && Number(data.quantityApproved) < Number(data.quantityRequested))
        return {
          title: "Duyệt một phần", warehouse: source,
          quantity: `${quantityText(data.quantityApproved)} / ${quantityText(data.quantityRequested!)} ${unit}`,
        };
      return { title: "Đã duyệt", warehouse: source, quantity: amount(data?.quantityApproved) };
    case "REJECT": return { title: "Từ chối yêu cầu", warehouse: source };
    case "CANCEL": return { title: "Hủy yêu cầu", warehouse: destination };
    case "SHIP": return { title: "Xuất kho", warehouse: source, quantity: amount(data?.quantityShipped) };
    case "SHIP_DIRECT": return { title: "Xuất trực tiếp cho kỹ thuật viên", warehouse: source, quantity: amount(data?.quantityShipped) };
    case "RECEIVE": return {
      title: data?.status === "CLOSED" ? "Nhận đủ và hoàn tất" : "Nhận hàng",
      warehouse: row.deliveryMode === "TECHNICIAN" ? "Kỹ thuật viên" : destination,
      quantity: amount(data?.actionQuantity ?? data?.quantityReceived),
    };
    case "SHORTAGE": return {
      title: "Báo thiếu hàng", warehouse: destination,
      quantity: `Đã nhận ${quantityText(data?.quantityReceived)} / ${quantityText(data?.quantityShipped)} ${unit}`,
    };
    case "RESOLVE": return { title: "Đã xử lý thiếu hàng", warehouse: source, quantity: amount(data?.actionQuantity) };
    case "REPORT": return { title: "Báo cáo sử dụng", warehouse: "Kỹ thuật viên", quantity: amount(data?.quantityUsed) };
    case "RETURN": return { title: "Nhận lại hàng chưa dùng", warehouse: source };
    case "CONFIRM_SOURCE": return { title: "Kho hỗ trợ xác nhận đối soát", warehouse: source };
    case "CONFIRM_DESTINATION": return { title: "Kho nhận xác nhận đối soát", warehouse: destination };
    default: return { title: "Cập nhật yêu cầu" };
  }
}

function TransferHistoryDialog({ row, onClose }: { row: Transfer; onClose: () => void }) {
  const [revision, setRevision] = useState(0);
  const history = useWorkspaceData<{ history: TransferEvent[] }>(
    "inventory", `/warehouse-support/${row.id}`, revision,
  );
  return (
    <InventoryDialog title={`Lịch sử xử lý · ${row.part?.name ?? "Phụ tùng"}`}
      context={[row.transferNo, row.part?.sku].filter(Boolean).join(" · ")}
      busy={false} onClose={onClose}>
      <div className="inventory-dialog-body inventory-dialog-content inventory-transfer-history">
        <DataState {...history} retry={() => setRevision(v => v + 1)}>
          {history.data?.history.length === 0 && <p>Chưa có lịch sử xử lý.</p>}
          <ol className="service-history" aria-label="Các bước xử lý">
            {history.data?.history.map(item => {
              const { title, warehouse, quantity } = transferEventDetails(item, row);
              const note = item.action === "REQUEST" ? item.after?.reason : item.after?.note;
              return (
                <li key={item.id}>
                  <div className="transfer-history-heading">
                    <strong>{title}</strong>
                    {quantity && <span>{quantity}</span>}
                  </div>
                  <div className="transfer-history-meta">
                    {warehouse && <span>{warehouse} · </span>}
                    <time dateTime={item.createdAt}>{formatDate(item.createdAt, true)}</time>
                  </div>
                  {note && <p>{item.action === "REQUEST" ? "Lý do" : "Ghi chú"} · {note}</p>}
                </li>
              );
            })}
          </ol>
        </DataState>
      </div>
      <div className="inventory-dialog-footer ws-actions">
        <button type="button" className="ws-button ws-button--secondary" onClick={onClose}>Quay lại</button>
      </div>
    </InventoryDialog>
  );
}

function TransferDialog({
  row: r, warehouseId, busy, error, onClose, onAction,
}: {
  row: Transfer;
  warehouseId?: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onAction: (action: string, b: Record<string, unknown>) => void;
}) {
  const { profile } = useSession();
  const formId = useId();
  const { actions: allowed, technician } = transferActions(r,warehouseId,profile);
  const actions = allowed.filter(action => action !== "cancel");
  const names: Record<string, string> = {
    approve: "Đồng ý",
    reject: "Từ chối",
    ship: "Xác nhận xuất",
    receive: "Xác nhận nhập kho",
    resolve: "Xác nhận xử lý thiếu hàng",
    report: "Báo cáo sử dụng",
    return: "Nhận lại hàng chưa dùng",
    "confirm-source": "Kho nguồn xác nhận đối soát",
    "confirm-destination": "Kho yêu cầu xác nhận đối soát",
  };
  const [action, setAction] = useState(actions[0] ?? "");
  const [stockRevision, setStockRevision] = useState(0);
  const stock = useWorkspaceData<{ availableQuantity?: number; allowFractional?: boolean; history: TransferEvent[] }>(
    "inventory",
    actions.includes("approve") || hasShortage(r) ? `/warehouse-support/${r.id}` : null,
    stockRevision,
  );
  const remaining = outstanding(r);
  const receiving = action === "receive" && r.deliveryMode === "WAREHOUSE";
  const [position, setPosition] = useState({ shelf: "", level: "", bin: "" });
  const locationQuery = receiving && position.shelf.trim() && position.level.trim()
    ? new URLSearchParams({ shelf: position.shelf.trim(), level: position.level.trim(), bin: position.bin.trim() }).toString()
    : "";
  const [checkedQuery, setCheckedQuery] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setCheckedQuery(locationQuery), 300);
    return () => window.clearTimeout(timer);
  }, [locationQuery]);
  const check = useWorkspaceData<{message: string | null}>(
    "inventory", locationQuery && checkedQuery === locationQuery
      ? `/warehouses/${r.destinationWarehouseId}/check-position?${locationQuery}` : null,
  );
  const receiptBlocked = receiving && (!locationQuery || Boolean(check.data?.message));
  const shortageNote = stock.data?.history?.find(item => item.action === "SHORTAGE")?.after?.note;
  const returning = Math.max(
    0,
    Number(r.quantityReceived) -
      Number(r.quantityUsed) -
      Number(r.quantityReturned),
  );
  const available = stock.data?.availableQuantity;
  const fractional = stock.data?.allowFractional;
  const limit = Math.min(Number(r.quantityRequested), available ?? 0);
  const [entered, setEntered] = useState<string | null>(null);
  const [warning, setWarning] = useState("");
  const approval = entered ?? (limit > 0 ? String(limit) : "");
  const invalidApproval = action === "approve" && (Boolean(warning) || !(Number(approval) > 0 && Number(approval) <= limit));
  const reasonLabels: Record<string, string> = {
    reject: "Lý do từ chối",
    resolve: "Kết quả xử lý thiếu hàng",
    report: "Nội dung báo cáo",
    return: "Lý do trả hàng",
  };
  const report = useWorkspaceData<{ id: string }>(
    "workorders",
    technician && r.workOrderId
      ? `/work-orders/${r.workOrderId}/service-report`
      : null,
  );
  const order = useWorkspaceData<{ status: string }>(
    "workorders",
    technician && r.workOrderId ? `/work-orders/${r.workOrderId}` : null,
  );
  const reportReady = Boolean(
    report.data && order.data?.status === "COMPLETED",
  );

  return (
    <InventoryDialog title={`${actionLabels[actions[0]] ?? "Xử lý"} · ${r.part?.name ?? "Phụ tùng"}`}
      context={`${r.transferNo} · ${r.source?.name ?? "Kho nguồn"} → ${r.deliveryMode === "TECHNICIAN" ? "Kỹ thuật viên" : r.destination?.name ?? "Kho nhận"}`}
      busy={busy} onClose={onClose}>
      <div className="inventory-dialog-body inventory-dialog-content support-line-detail">
        <div className="support-line-summary">
          <strong>{[r.part?.sku, r.equipmentModelCode, r.workOrderNo, r.lotNumber, r.serialNumber].filter(Boolean).join(" · ")}</strong>
          <TransferStatus row={r}/>
          {r.urgent && <span className="inventory-urgent">Khẩn</span>}
        </div>
        <p><strong>Lý do</strong> · {r.reason}</p>
        {r.neededOn && <p>Cần trước {formatDate(r.neededOn)}</p>}
        {actions.includes("approve") && (
          <p className="support-availability" aria-live="polite">
            <span>Kho nguồn có thể cấp</span>
            <strong>{available != null
              ? `${quantityText(String(available))} ${r.part?.unit ?? ""}`
              : stock.loading ? "Đang tải…" : "Chưa lấy được số lượng"}</strong>
            {available == null && !stock.loading && (
              <button type="button" className="ws-button ws-button--secondary" onClick={() => setStockRevision(v => v + 1)}>Thử lại</button>
            )}
          </p>
        )}
      <dl className="inventory-transfer-quantities">
        {[
          ["Yêu cầu", r.quantityRequested, "approve"],
          ["Đã duyệt", r.quantityApproved, "ship"],
          ["Đã xuất", r.quantityShipped, "receive"],
          ["Thực nhận", r.quantityReceived, "report"],
          ...(r.deliveryMode === "TECHNICIAN"
            ? [
                ["Đã dùng", r.quantityUsed],
                ["Đã trả", r.quantityReturned],
              ]
            : []),
          ...(Number(r.quantityResolved) > 0
            ? [["Thiếu đã xử lý", r.quantityResolved]]
            : []),
        ].map(([l, v, step]) => (
          <div key={l} className={step && actions.includes(step) ? "support-quantity-focus" : undefined}>
            <dt>{l}</dt>
            <dd>
              {quantityText(v)} <small>{r.part?.unit}</small>
            </dd>
          </div>
        ))}
      </dl>
      {hasShortage(r) && (
        <div className="support-shortage">
          <strong>Kho nhận báo thiếu {quantityText(String(remaining))} {r.part?.unit}</strong>
          {shortageNote && <p>{shortageNote}</p>}
          {stock.error && <p role="alert">{stock.error} <button type="button" className="ws-button ws-button--secondary"
            onClick={() => setStockRevision(v => v + 1)}>Thử lại</button></p>}
        </div>
      )}
      {r.deliveryMode === "TECHNICIAN" && r.status === "REPORTED" && (
        <p>
          Kho nguồn: {r.sourceConfirmedBy ? "đã xác nhận" : "chờ xác nhận"} ·
          Kho yêu cầu:{" "}
          {r.destinationConfirmedBy ? "đã xác nhận" : "chờ xác nhận"}
        </p>
      )}
      {!!actions.length && (
        <form id={formId}
          onSubmit={(e) => {
            e.preventDefault();
            if (invalidApproval || receiptBlocked) return;
            const f = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Record<string, string>;
            onAction(action, {
              quantity: receiving ? String(remaining) : action === "approve" ? String(Number(approval)) : f.quantity?.replace(",", ".") || undefined,
              note: f.note?.trim() || undefined,
              shelf: f.shelf || undefined,
              level: f.level || undefined,
              bin: f.bin || undefined,
              serviceReportId: f.serviceReportId || undefined,
              condition: f.condition || undefined,
            });
          }}
        >
          <fieldset
            key={action}
            className="inventory-ops-form support-action-fields"
            disabled={busy}
          >
            {actions.length > 1 && <label>
              Thao tác tiếp theo
              <select
                value={action}
                onChange={(e) => setAction(e.target.value)}
              >
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {names[a]}
                  </option>
                ))}
              </select>
            </label>}
            {action === "approve" && (
              <label>
                Số lượng duyệt
                <input
                  name="quantity"
                  required
                  disabled={!limit}
                  inputMode={fractional ? "decimal" : "numeric"}
                  value={approval}
                  aria-invalid={!!warning}
                  onChange={(e) => {
                    const value = e.target.value.replace(",", ".");
                    if (!(fractional ? /^[0-9]*(\.[0-9]{0,2})?$/ : /^[0-9]*$/).test(value) || Number(value) > limit) {
                      setEntered("");
                      setWarning(`Nhập số ${fractional ? "" : "nguyên "}lớn hơn 0 và không quá ${quantityText(String(limit))}.`);
                      return;
                    }
                    setWarning("");
                    setEntered(value);
                  }}
                />
                {warning && <small role="alert" className="m1-error">{warning}</small>}
              </label>
            )}
            {hasShortage(r) && <input type="hidden" name="quantity" value={String(remaining)} />}
            {!receiving && !hasShortage(r) && ["receive", "resolve", "report", "return"].includes(action) && (
              <label>
                {action === "report" ? "Số lượng đã dùng" : "Số lượng"}
                <input required name="quantity" inputMode="decimal"
                  defaultValue={["receive", "resolve"].includes(action)
                    ? String(remaining) : action === "return" ? String(returning) : undefined}
                />
              </label>
            )}
            {receiving && (
              <div className="inventory-form-span receipt-location">
                <strong>Vị trí nhập kho · {quantityText(String(remaining))} {r.part?.unit}</strong>
                {([["shelf", "Kệ", "A01"], ["level", "Tầng", "2"], ["bin", "Ô/ngăn", "O03"]] as const).map(([key, label, example]) => (
                  <label key={key}>
                    {label}{key !== "bin" && " *"}
                    <input name={key} required={key !== "bin"} maxLength={50} value={position[key]}
                      onChange={e => setPosition({ ...position, [key]: e.target.value })} />
                    <small>Ví dụ: {example}</small>
                  </label>
                ))}
                {check.data?.message && <p role="alert" className="m1-error">{check.data.message}</p>}
                {check.error && <small>Chưa kiểm tra được vị trí. Hệ thống sẽ kiểm tra lại khi xác nhận.</small>}
              </div>
            )}
            {action === "report" && (
              <label>
                Báo cáo kỹ thuật của lệnh
                <input
                  type="hidden"
                  name="serviceReportId"
                  value={report.data?.id ?? ""}
                />
                <span>
                  {reportReady
                    ? "Đã có báo cáo · sẽ gắn số lượng sử dụng vào báo cáo"
                    : "Hoàn tất báo cáo kỹ thuật của lệnh trước khi xác nhận sử dụng"}
                </span>
                {!reportReady && r.workOrderId && (
                  <Link
                    className="ws-text-link"
                    to={`/app/work-orders/${r.workOrderId}`}
                  >
                    Mở lệnh & báo cáo kỹ thuật →
                  </Link>
                )}
              </label>
            )}
            <>
              {action === "return" && (
                <label>
                  Tình trạng trả
                  <select name="condition">
                    <option value="GOOD">Tốt, dùng lại được</option>
                    <option value="DAMAGED">Hỏng · đưa cách ly</option>
                    <option value="PENDING_INSPECTION">
                      Chờ kiểm tra · đưa cách ly
                    </option>
                  </select>
                </label>
              )}
            </>
            {action !== "approve" && !receiving && (
              <label className="inventory-form-span">
                {reasonLabels[action] ? `${reasonLabels[action]} *` : "Ghi chú"}
                <textarea rows={2} name="note" maxLength={2000} required={!!reasonLabels[action]} />
              </label>
            )}
          </fieldset>
        </form>
      )}
      </div>
      {error && <div className="inventory-dialog-bottom"><p role="alert" className="m1-error">{error}</p></div>}
      <div className="inventory-dialog-footer ws-actions">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={onClose}>Đóng</button>
        {!!actions.length && (
          <button type="submit" form={formId}
            className={["cancel","reject"].includes(action) ? "ws-button support-danger" : "ws-button"}
            disabled={busy || invalidApproval || receiptBlocked || (hasShortage(r) && !stock.data) || (action === "report" && !reportReady)}>
            {busy ? "Đang ghi nhận…" : actions.includes("approve") ? "Xác nhận" : names[action]}
          </button>
        )}
      </div>
    </InventoryDialog>
  );
}

export function WarehouseTabs({
  showRestock = false,
  active,
  onSelect,
  showAssignment = true,
  showQuarantine = false,
}: {
  active: string;
  onSelect: (v: string) => void;
  showRestock?: boolean;
  showAssignment?: boolean;
  showQuarantine?: boolean;
}) {
  return (
    <nav className="inventory-desk-tabs" aria-label="Công việc kho">
      {[
        ["stock", "Tồn kho"],
        ["requests", "Phiếu cần xử lý"],
        ["support", "Hỗ trợ liên kho"],
        ...(showRestock?[["restock","Đề xuất bổ sung"]]:[]),
        ["quarantine", "Hàng cách ly"],
        ["assignment", "Phân công"],
      ]
        .filter(([v]) => (showAssignment || v !== "assignment") &&
          (showQuarantine || v !== "quarantine"))
        .map(([v, l]) => (
          <button
            key={v}
            type="button"
            aria-current={active === v ? "page" : undefined}
            onClick={() => onSelect(v)}
          >
            {l}
          </button>
        ))}
      <Link to="/app/inventory/transactions">Lịch sử & đối soát</Link>
    </nav>
  );
}

export function QuarantinePanel({ warehouseId, partId, onClearPart }: {
  warehouseId: string;
  partId?: string;
  onClearPart?: () => void;
}) {
  const { profile } = useSession();
  const generation = getSessionGeneration();
  const scope = `${profile?.tenantId}:${profile?.id}`;
  const mutation = useMemo(
    () => new StockMutation(scope, generation, "quarantine"),
    [scope, generation],
  );
  const [revision, setRevision] = useState(0),
    [page, setPage] = useState(1),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const filters = new URLSearchParams({ warehouseId, type: "RETURN", pageSize: "20", page: String(page) });
  if (partId) filters.set("partId", partId);
  const rows = useWorkspaceData<
    Page<{
      id: string;
      quantityPendingInspection: string;
      part?: { name: string; sku: string };
      returnCondition: string;
      note?: string;
    }>
  >(
    "inventory",
    `/stock-transactions?${filters}`,
    revision,
  );
  async function execute(body?: {
    path: string;
    body: Record<string, unknown>;
  }) {
    setBusy(true);
    setError("");
    try {
      await mutation.execute(body ? { mode: "INSPECT", ...body } : undefined);
      setRevision((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const pending =
    rows.data?.items.filter((r) => Number(r.quantityPendingInspection) > 0) ??
    [];
  if (
    rows.data?.total === 0 &&
    !rows.loading &&
    !rows.error &&
    !error &&
    !mutation.pending &&
    !partId
  )
    return (
      <aside className="inventory-quarantine-quiet">
        <ShieldAlert size={17} aria-hidden="true" />
        <div>
          <strong>Hàng cách ly & chờ kiểm tra</strong>
          <span>Chưa có phiếu nhận trả cần kiểm tra.</span>
        </div>
      </aside>
    );
  return (
    <section className="m1-card inventory-ops-card">
      <h2>Hàng chờ kiểm tra / hàng hỏng</h2>
      <p>
        Lượng này không được cấp. Thủ kho ghi nhận xử lý dựa trên kết quả kiểm
        tra có người chịu trách nhiệm.
      </p>
      {partId && <button type="button" className="ws-button ws-button--secondary" onClick={onClearPart}>
        Xem tất cả hàng cách ly
      </button>}
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {mutation.pending && (
        <button
          type="button"
          className="ws-button"
          disabled={busy}
          onClick={() => void execute()}
        >
          Đọc lại kết quả xử lý đang chờ
        </button>
      )}
      <DataState {...rows} retry={() => setRevision((v) => v + 1)}>
        {!pending.length && (
          <p>Không có hàng chờ kiểm tra trong trang giao dịch trả này.</p>
        )}
        {pending.map((r) => (
          <article className="inventory-transfer" key={r.id}>
            <strong>
              {r.part?.name} · {r.part?.sku}
            </strong>
            <p>
              Còn {quantityText(r.quantityPendingInspection)} cần xử lý ·{" "}
              {r.returnCondition === "DAMAGED" ? "Hàng hỏng" : "Chưa kiểm tra"}
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const f = Object.fromEntries(new FormData(e.currentTarget));
                void execute({
                  path: `/stock-transactions/${r.id}/inspect`,
                  body: {
                    quantity: String(f.quantity).replace(",", "."),
                    disposition: f.disposition,
                    note: f.note,
                  },
                });
              }}
            >
              <fieldset
                className="inventory-ops-form"
                disabled={busy || !!mutation.pending}
              >
                <label>
                  Số lượng
                  <input
                    name="quantity"
                    required
                    inputMode="decimal"
                    defaultValue={r.quantityPendingInspection}
                  />
                </label>
                <label>
                  Kết quả xử lý
                  <select name="disposition">
                    <option value="RELEASE">
                      Đã kiểm tra tốt · cho phép cấp lại
                    </option>
                    <option value="SCRAP">Loại bỏ hàng hỏng</option>
                  </select>
                </label>
                <label>
                  Kết quả, người kiểm tra và căn cứ
                  <input name="note" required maxLength={2000} />
                </label>
                <button className="ws-button">Xác nhận xử lý</button>
              </fieldset>
            </form>
          </article>
        ))}
        <Pagination page={page} total={rows.data?.total} onChange={setPage} />
      </DataState>
    </section>
  );
}

export function LegacyRequestWarehouse({
  id,
  branchId,
  onSaved,
}: {
  id: string;
  branchId: string;
  onSaved: () => void;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const warehouses = useWorkspaceData<Page<Warehouse>>(
    "inventory",
    `/warehouses?branchId=${branchId}&status=ACTIVE&pageSize=100`,
  );
  return (
    <section className="m1-card inventory-ops-card">
      <h2>Phân bổ kho xử lý phiếu cũ</h2>
      <p>
        Phiếu chưa có kho xác định. Chọn đúng kho trước khi thủ kho tiếp tục xử
        lý.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          void api
            .inventory(`/part-requests/${id}/warehouse`, {
              method: "PUT",
              body: { warehouseId: f.warehouseId, reason: f.reason },
            })
            .then(onSaved)
            .catch((e) => setError(errorText(e)))
            .finally(() => setBusy(false));
        }}
      >
        <fieldset className="inventory-ops-form" disabled={busy}>
          <label>
            Kho xử lý
            <select name="warehouseId" required>
              <option value="">Chọn kho trong chi nhánh</option>
              {warehouses.data?.items.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Căn cứ phân bổ
            <input name="reason" required maxLength={2000} />
          </label>
          <button className="ws-button">Phân bổ kho</button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
