import { useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { useSession } from "../../auth/session";
import type { Page } from "../../types/domain";
import { useWorkspaceData, formatDate } from "../workspace/workspace-data";
import { DataState, Pagination } from "../workspace/WorkspaceUI";
import { quantityText } from "../workspace/ui-values";
import { StockMutation } from "./stock-mutation";
import { getSessionGeneration } from "../../auth/session";
import "./warehouse-operations.css";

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
  version: number;
  sourceConfirmedBy?: string;
  destinationConfirmedBy?: string;
};
const labels: Record<string, string> = {
  REQUESTED: "Chờ kho phản hồi",
  APPROVED: "Đã đồng ý · hàng được giữ",
  IN_TRANSIT: "Đang giao · chờ nhận",
  RECEIVED: "Đã nhận · chờ đối soát",
  REPORTED: "KTV đã báo cáo · chờ hai kho xác nhận",
  CLOSED: "Đã đối soát",
  CANCELLED: "Đã hủy",
  REJECTED: "Đã từ chối",
};
const errorText = (e: unknown) =>
  e instanceof Error ? e.message : "Không thể hoàn tất thao tác.";

export function WarehouseDesk({
  warehouseId,
  revision,
  onSupport,
  onLowStock,
  onQuarantine,
}: {
  warehouseId: string;
  revision: number;
  onSupport: () => void;
  onLowStock: () => void;
  onQuarantine: () => void;
}) {
  const [refresh, setRefresh] = useState(0);
  const desk = useWorkspaceData<{
    openRequests: number;
    openReturns: number;
    incomingTransfers: number;
    supportToFollow: number;
    quarantinedParts: number;
    lowStockParts: number;
  }>("inventory", `/warehouses/${warehouseId}/desk`, revision + refresh);
  const items = desk.data
    ? [
        {
          label: "Phiếu xin đang mở",
          value: desk.data.openRequests,
          href: "/app/inventory/requests?status=OPEN",
        },
        {
          label: "Đề nghị trả đang mở",
          value: desk.data.openReturns,
          href: "/app/inventory/requests?kind=return&status=OPEN",
        },
        {
          label: "Đang chuyển về kho",
          value: desk.data.incomingTransfers,
          action: onSupport,
        },
        {
          label: "Hỗ trợ cần theo dõi",
          value: desk.data.supportToFollow,
          action: onSupport,
        },
        {
          label: "Mặt hàng dưới ngưỡng",
          value: desk.data.lowStockParts,
          action: onLowStock,
        },
        {
          label: "Mặt hàng cách ly",
          value: desk.data.quarantinedParts,
          action: onQuarantine,
        },
      ]
    : [];
  return (
    <DataState {...desk} retry={() => setRefresh(v => v + 1)}>
      <div
        className="inventory-preview-stats inventory-live-stats"
        aria-label="Tổng quan việc tại kho"
      >
        {items.map((item) =>
          item.href ? (
            <Link key={item.label} to={item.href}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <small>Mở danh sách →</small>
            </Link>
          ) : (
            <button key={item.label} type="button" onClick={item.action}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <small>Mở danh sách →</small>
            </button>
          ),
        )}
      </div>
    </DataState>
  );
}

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

export function WarehouseSupport({
  warehouseId,
  partId,
  partRequestId,
  workOrderId,
  onSaved,
}: {
  warehouseId?: string;
  partId?: string;
  partRequestId?: string;
  workOrderId?: string;
  onSaved?: () => void;
}) {
  const { profile } = useSession();
  const staff = profile?.roles.includes("INVENTORY_STAFF");
  const [revision, setRevision] = useState(0),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(""),
    [creating, setCreating] = useState(false),
    [selectedPart, setPart] = useState(partId ?? "");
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
  const list = useWorkspaceData<Page<Transfer>>(
    "inventory",
    `/warehouse-support?page=${page}&pageSize=20${status ? `&status=${status}` : ""}${workOrderId ? `&workOrderId=${workOrderId}` : ""}`,
    revision,
  );
  const parts = useWorkspaceData<
    Page<{ id: string; sku: string; name: string }>
  >(
    "inventory",
    creating ? "/parts?pageSize=100&status=ACTIVE" : null,
    revision,
  );
  const availability = useWorkspaceData<
    Page<{
      warehouseId: string;
      warehouseName: string;
      warehouseCode: string;
      quantityAvailable: string;
    }>
  >(
    "inventory",
    creating && selectedPart
      ? `/support-availability?partId=${selectedPart}&pageSize=100`
      : null,
    revision,
  );
  async function run(path: string, body: Record<string, unknown>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await mutation.execute({ mode: "SUPPORT", path, body });
      setNotice("Đã ghi nhận. Kiểm tra trạng thái và người đang chờ xử lý.");
      setCreating(false);
      reload();
      onSaved?.();
    } catch (e) {
      setError(errorText(e));
      reload();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    await run("/warehouse-support", {
      sourceWarehouseId: f.sourceWarehouseId,
      destinationWarehouseId: warehouseId,
      partId: selectedPart,
      partRequestId: partRequestId || undefined,
      quantity: f.quantity.replace(",", "."),
      reason: f.reason,
      urgent: f.urgent === "on",
      deliveryMode: f.deliveryMode,
      neededOn: f.neededOn || undefined,
      lotNumber: f.lotNumber || undefined,
      serialNumber: f.serialNumber || undefined,
      expiresOn: f.expiresOn || undefined,
    });
  }
  return (
    <section className="m1-card inventory-ops-card">
      <div className="inventory-ops-heading">
        <div>
          <h2>Hỗ trợ liên kho</h2>
          <p>
            Hai thủ kho trao đổi và xác nhận. Lệnh công việc theo dõi cùng phiếu
            hỗ trợ.
          </p>
        </div>
        {staff && warehouseId && (
          <button
            type="button"
            className="ws-button"
            onClick={() => setCreating((v) => !v)}
          >
            Xin kho khác hỗ trợ
          </button>
        )}
      </div>
      {error && (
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
      {creating && (
        <form onSubmit={(e) => void create(e)}>
          <fieldset
            className="inventory-ops-form"
            disabled={busy || !!mutation.pending}
          >
            <label>
              Phụ tùng
              <select
                required
                value={selectedPart}
                onChange={(e) => setPart(e.target.value)}
              >
                <option value="">Chọn phụ tùng</option>
                {parts.data?.items.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Kho hỗ trợ
              <select name="sourceWarehouseId" required>
                <option value="">Chọn kho còn hàng</option>
                {availability.data?.items
                  .filter((w) => w.warehouseId !== warehouseId)
                  .map((w) => (
                    <option key={w.warehouseId} value={w.warehouseId}>
                      {w.warehouseName} · còn{" "}
                      {quantityText(w.quantityAvailable)}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Số lượng cần
              <input name="quantity" required inputMode="decimal" />
            </label>
            <label>
              Cách nhận
              <select name="deliveryMode">
                <option value="WAREHOUSE">Chuyển về kho của tôi</option>
                {partRequestId && (
                  <option value="TECHNICIAN">
                    Giao trực tiếp KTV của lệnh
                  </option>
                )}
              </select>
            </label>
            <label>
              Lô nếu mặt hàng theo dõi
              <input name="lotNumber" />
            </label>
            <label>
              Serial nếu mặt hàng theo dõi
              <input name="serialNumber" />
            </label>
            <label>
              Hạn dùng nếu theo dõi
              <input type="date" name="expiresOn" />
            </label>
            <label>
              Cần trước ngày
              <input type="date" name="neededOn" />
            </label>
            <label>
              Lý do
              <input name="reason" required maxLength={2000} />
            </label>
            <label>
              <input type="checkbox" name="urgent" /> Cần gấp cho khách
            </label>
            <button className="ws-button">Gửi yêu cầu</button>
          </fieldset>
          <DataState {...availability} retry={reload}>
            {null}
          </DataState>
        </form>
      )}
      <label className="inventory-ops-filter">
        Trạng thái
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả</option>
          {Object.entries(labels).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <DataState {...list} retry={reload}>
        {!list.loading && !list.error && !list.data?.items.length && (
          <p>Chưa có phiếu hỗ trợ theo bộ lọc.</p>
        )}
        {list.data?.items
          .filter((r) => !partRequestId || r.partRequestId === partRequestId)
          .map((r) => (
            <TransferCard
              key={`${r.id}:${r.version}`}
              row={r}
              warehouseId={warehouseId}
              busy={busy || !!mutation.pending}
              onAction={(action, body) =>
                void run(`/warehouse-support/${r.id}/${action}`, {
                  expectedVersion: r.version,
                  ...body,
                })
              }
            />
          ))}
        <Pagination page={page} total={list.data?.total} onChange={setPage} />
      </DataState>
    </section>
  );
}

function TransferCard({
  row: r,
  warehouseId,
  busy,
  onAction,
}: {
  row: Transfer & { partRequestId?: string };
  warehouseId?: string;
  busy: boolean;
  onAction: (action: string, b: Record<string, unknown>) => void;
}) {
  const { profile } = useSession();
  const source = warehouseId === r.sourceWarehouseId,
    destination = warehouseId === r.destinationWarehouseId;
  const technician =
    r.technicianUserId === profile?.id && profile?.roles.includes("TECHNICIAN");
  const actions: string[] = [];
  if (source && r.status === "REQUESTED") actions.push("approve", "reject");
  if (destination && ["REQUESTED", "APPROVED"].includes(r.status))
    actions.push("cancel");
  if (source && r.status === "APPROVED") actions.push("ship");
  if (
    r.status === "IN_TRANSIT" &&
    (r.deliveryMode === "TECHNICIAN" ? technician : destination)
  )
    actions.push("receive");
  if (source && r.status === "IN_TRANSIT") actions.push("resolve");
  if (technician && r.status === "RECEIVED") actions.push("report");
  const reconciled =
    Math.round(Number(r.quantityUsed) * 100) +
      Math.round(Number(r.quantityReturned) * 100) ===
    Math.round(Number(r.quantityReceived) * 100);
  if (r.status === "REPORTED") {
    if (source && !reconciled) actions.push("return");
    if (reconciled && source) actions.push("confirm-source");
    if (reconciled && destination) actions.push("confirm-destination");
  }
  if (r.deliveryMode === "WAREHOUSE" && r.status === "RECEIVED") {
    if (source) actions.push("confirm-source");
    if (destination) actions.push("confirm-destination");
  }
  const names: Record<string, string> = {
    approve: "Đồng ý & giữ hàng",
    reject: "Từ chối",
    cancel: "Hủy yêu cầu",
    ship: "Xác nhận xuất",
    receive: "Xác nhận thực nhận",
    resolve: "Ghi nhận thiếu/mất có căn cứ",
    report: "Báo cáo sử dụng",
    return: "Nhận lại hàng chưa dùng",
    "confirm-source": "Kho nguồn xác nhận đối soát",
    "confirm-destination": "Kho yêu cầu xác nhận đối soát",
  };
  const [action, setAction] = useState(actions[0] ?? "");
  const report = useWorkspaceData<{ id: string }>(
    "workorders",
    technician && r.workOrderId
      ? `/work-orders/${r.workOrderId}/service-report`
      : null,
  );

  return (
    <article className="inventory-transfer">
      <header>
        <div>
          <strong>{r.transferNo}</strong>
          {r.urgent && <span className="inventory-urgent">Khẩn</span>}
          <p>
            {r.source?.name ?? "Kho nguồn"} →{" "}
            {r.deliveryMode === "TECHNICIAN"
              ? "Kỹ thuật viên nhận trực tiếp"
              : (r.destination?.name ?? "Kho nhận")}
          </p>
        </div>
        <span className="inventory-state">{labels[r.status] ?? r.status}</span>
      </header>
      <p>
        <strong>{r.part?.name}</strong> · {r.part?.sku}{" "}
        {r.workOrderNo && `· ${r.workOrderNo}`}
      </p>
      <p>{r.reason}</p>
      <dl className="inventory-transfer-quantities">
        {[
          ["Xin", r.quantityRequested],
          ["Đồng ý", r.quantityApproved],
          ["Đã xuất", r.quantityShipped],
          ["Thực nhận", r.quantityReceived],
          ["Đã dùng", r.quantityUsed],
          ["Đã trả", r.quantityReturned],
          ["Thiếu đã xử lý", r.quantityResolved],
        ].map(([l, v]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>{quantityText(v)}</dd>
          </div>
        ))}
      </dl>
      {r.deliveryMode === "TECHNICIAN" && r.status === "REPORTED" && (
        <p>
          Kho nguồn: {r.sourceConfirmedBy ? "đã xác nhận" : "chờ xác nhận"} ·
          Kho yêu cầu:{" "}
          {r.destinationConfirmedBy ? "đã xác nhận" : "chờ xác nhận"}
        </p>
      )}
      {!!actions.length && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Record<string, string>;
            onAction(action, {
              quantity: f.quantity?.replace(",", ".") || undefined,
              note: f.note || undefined,
              shelf: f.shelf || undefined,
              level: f.level || undefined,
              serviceReportId: f.serviceReportId || undefined,
              condition: f.condition || undefined,
            });
          }}
        >
          <fieldset className="inventory-ops-form" disabled={busy}>
            <label>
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
            </label>
            {["approve", "receive", "resolve", "report", "return"].includes(
              action,
            ) && (
              <label>
                {action === "report" ? "Số lượng đã dùng" : "Số lượng"}
                <input
                  required
                  name="quantity"
                  inputMode="decimal"
                  defaultValue={
                    action === "approve" ? r.quantityRequested : undefined
                  }
                />
              </label>
            )}
            {action === "receive" && r.deliveryMode === "WAREHOUSE" && (
              <>
                <label>
                  Kệ
                  <input name="shelf" required />
                </label>
                <label>
                  Tầng
                  <input name="level" required />
                </label>
              </>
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
                  {report.data
                    ? "Đã có báo cáo · sẽ gắn số lượng sử dụng vào báo cáo"
                    : "Hoàn tất báo cáo kỹ thuật của lệnh trước khi xác nhận sử dụng"}
                </span>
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
            <label>
              Ghi chú / căn cứ
              <input
                name="note"
                maxLength={2000}
                required={[
                  "reject",
                  "cancel",
                  "resolve",
                  "report",
                  "return",
                ].includes(action)}
              />
            </label>
            <button
              className="ws-button"
              disabled={action === "report" && !report.data}
            >
              {names[action]}
            </button>
          </fieldset>
        </form>
      )}
    </article>
  );
}

export function StockLocationActions({
  warehouseId,
  partId,
  quantity,
  trackingMode,
  trackExpiry,
  shelf,
  level,
  bin,
  onSaved,
}: {
  warehouseId: string;
  partId: string;
  quantity: string;
  trackingMode?: string;
  trackExpiry?: boolean;
  shelf?: string | null;
  level?: string | null;
  bin?: string | null;
  onSaved: () => void;
}) {
  const [mode, setMode] = useState("location"),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key = useRef(crypto.randomUUID());
  const [trace, setTrace] = useState("");
  const batches = useWorkspaceData<
    { traceCode: string; quantity: string; expiresOn?: string | null }[]
  >(
    "inventory",
    (trackingMode && trackingMode !== "NONE") || trackExpiry
      ? `/warehouses/${warehouseId}/parts/${partId}/batches`
      : null,
  );
  const batch = batches.data?.find((b) => b.traceCode === trace);

  return (
    <details className="inventory-ops-card">
      <summary>Vị trí lưu trữ & kiểm kê</summary>
      <p>
        {[shelf && `Kệ ${shelf}`, level && `Tầng ${level}`, bin && `Ô ${bin}`]
          .filter(Boolean)
          .join(" / ") || "Chưa có vị trí"}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const f = Object.fromEntries(new FormData(e.currentTarget));
          setBusy(true);
          setError("");
          void api
            .inventory(`/warehouses/${warehouseId}/parts/${partId}/${mode}`, {
              method: mode === "location" ? "PUT" : "POST",
              headers: { "Idempotency-Key": key.current },
              body:
                mode === "location"
                  ? {
                      shelf: f.shelf,
                      level: f.level,
                      bin: f.bin,
                      reason: f.reason,
                    }
                  : {
                      countedQuantity: String(f.countedQuantity).replace(
                        ",",
                        ".",
                      ),
                      expectedQuantity: batch?.quantity ?? quantity,
                      reason: f.reason,
                      ...(trackingMode === "SERIAL"
                        ? { serialNumber: trace }
                        : trackingMode === "LOT"
                          ? { lotNumber: trace }
                          : {}),
                      ...(batch?.expiresOn
                        ? { expiresOn: batch.expiresOn.slice(0, 10) }
                        : {}),
                    },
            })
            .then(() => {
              key.current = crypto.randomUUID();
              onSaved();
            })
            .catch((e) => setError(errorText(e)))
            .finally(() => setBusy(false));
        }}
      >
        <fieldset className="inventory-ops-form" disabled={busy}>
          <label>
            Thao tác
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="location">
                Chuyển vị trí toàn bộ mặt hàng trong kho
              </option>
              <option value="count">Đối chiếu kiểm kê</option>
            </select>
          </label>
          {mode === "count" &&
            ((trackingMode && trackingMode !== "NONE") || trackExpiry) && (
              <label>
                Lô / serial / hạn dùng
                <select
                  required
                  value={trace}
                  onChange={(e) => setTrace(e.target.value)}
                >
                  <option value="">Chọn lô cần đếm</option>
                  {batches.data?.map((b) => (
                    <option key={b.traceCode} value={b.traceCode}>
                      {b.traceCode} · {quantityText(b.quantity)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          {mode === "location" ? (
            <>
              <label>
                Kệ
                <input name="shelf" required defaultValue={shelf ?? ""} />
              </label>
              <label>
                Tầng
                <input name="level" required defaultValue={level ?? ""} />
              </label>
              <label>
                Ô/ngăn
                <input name="bin" defaultValue={bin ?? ""} />
              </label>
            </>
          ) : (
            <label>
              Số đếm hàng tốt (không gồm cách ly)
              <input name="countedQuantity" required inputMode="decimal" />
              <small>
                Mốc đối chiếu: {quantityText(batch?.quantity ?? quantity)}. Nếu
                tồn thay đổi, hệ thống yêu cầu đếm lại.
              </small>
            </label>
          )}
          <label>
            Lý do
            <input name="reason" required maxLength={2000} />
          </label>
          <button className="ws-button">Xác nhận</button>
        </fieldset>
      </form>
      {error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
    </details>
  );
}

export function WarehouseTabs({
  active,
  onSelect,
  showAssignment = true,
}: {
  active: string;
  onSelect: (v: string) => void;
  showAssignment?: boolean;
}) {
  return (
    <nav className="inventory-desk-tabs" aria-label="Công việc kho">
      {[
        ["stock", "Tồn kho"],
        ["requests", "Phiếu cần xử lý"],
        ["support", "Hỗ trợ liên kho"],
        ["assignment", "Phân công"],
      ].filter(([v]) => showAssignment || v !== "assignment").map(([v, l]) => (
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

export function QuarantinePanel({ warehouseId }: { warehouseId: string }) {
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
    `/stock-transactions?warehouseId=${warehouseId}&type=RETURN&pageSize=20&page=${page}`,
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
  return (
    <section className="m1-card inventory-ops-card">
      <h2>Hàng chờ kiểm tra / hàng hỏng</h2>
      <p>
        Lượng này không được cấp. Thủ kho ghi nhận xử lý dựa trên kết quả kiểm
        tra có người chịu trách nhiệm.
      </p>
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
