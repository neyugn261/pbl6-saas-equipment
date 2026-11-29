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
import {
  ArrowRight,
  Boxes,
  ClipboardList,
  CornerDownLeft,
  History,
  PackageSearch,
  RefreshCw,
  ShieldAlert,
  Truck,
} from "lucide-react";
import { ReceiptPartPicker, type ReceiptPart } from "./ReceiptPartPicker";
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
  onRequests,
}: {
  warehouseId: string;
  revision: number;
  onSupport: () => void;
  onLowStock: () => void;
  onQuarantine: () => void;
  onRequests?: (kind: "issue" | "return") => void;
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
          icon: ClipboardList,
          value: desk.data.openRequests,
          href: onRequests ? undefined : "/app/inventory/requests?status=OPEN",
          action: onRequests ? () => onRequests("issue") : undefined,
        },
        {
          label: "Đề nghị trả đang mở",
          icon: CornerDownLeft,
          value: desk.data.openReturns,
          href: onRequests
            ? undefined
            : "/app/inventory/requests?kind=return&status=OPEN",
          action: onRequests ? () => onRequests("return") : undefined,
        },
        {
          label: "Đang chuyển về kho",
          icon: Truck,
          value: desk.data.incomingTransfers,
          action: onSupport,
        },
        {
          label: "Hỗ trợ cần theo dõi",
          icon: Boxes,
          value: desk.data.supportToFollow,
          action: onSupport,
        },
        {
          label: "Mặt hàng dưới ngưỡng",
          icon: PackageSearch,
          value: desk.data.lowStockParts,
          action: onLowStock,
        },
        {
          label: "Mặt hàng cách ly",
          icon: ShieldAlert,
          value: desk.data.quarantinedParts,
          action: onQuarantine,
        },
      ]
    : [];
  return (
    <DataState {...desk} retry={() => setRefresh((v) => v + 1)}>
      <div
        className="inventory-preview-stats inventory-live-stats"
        aria-label="Tổng quan việc tại kho"
      >
        {items.map((item) =>
          item.href ? (
            <Link
              key={item.label}
              to={item.href}
              className={
                item.value
                  ? "inventory-metric inventory-metric--attention"
                  : "inventory-metric"
              }
            >
              <item.icon size={17} aria-hidden="true" />
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <small>
                Xem phiếu <ArrowRight size={13} aria-hidden="true" />
              </small>
            </Link>
          ) : (
            <button
              key={item.label}
              type="button"
              onClick={item.action}
              className={
                item.value
                  ? "inventory-metric inventory-metric--attention"
                  : "inventory-metric"
              }
            >
              <item.icon size={17} aria-hidden="true" />
              <span>{item.label}</span>
              <strong>{item.value}</strong>
              <small>
                Xem chi tiết <ArrowRight size={13} aria-hidden="true" />
              </small>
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
  const staff =
    profile?.roles.includes("INVENTORY_STAFF") &&
    !profile.roles.includes("TENANT_ADMIN");
  const [revision, setRevision] = useState(0),
    [page, setPage] = useState(1),
    [status, setStatus] = useState(""),
    [creating, setCreating] = useState(false);
  const [pickedPart, setPickedPart] = useState<ReceiptPart | null>(null);
  const fixedPart = useWorkspaceData<ReceiptPart>(
    "inventory",
    partId ? `/parts/${partId}` : null,
    revision,
  );
  const selected = pickedPart ?? fixedPart.data ?? null;
  const selectedPart = selected?.id ?? partId ?? "";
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
    `/warehouse-support?page=${page}&pageSize=20${status ? `&status=${status}` : ""}${workOrderId ? `&workOrderId=${workOrderId}` : ""}${partId ? `&partId=${partId}` : ""}${partRequestId ? `&partRequestId=${partRequestId}` : ""}`,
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
    <section className="m1-card inventory-ops-card inventory-support-panel">
      <div className="inventory-ops-heading">
        <div>
          <span className="inventory-eyebrow">Giao nhận giữa các kho</span>
          <h2>Hỗ trợ liên kho</h2>
          <p>
            Hai thủ kho trao đổi và xác nhận. Lệnh công việc theo dõi cùng phiếu
            hỗ trợ.
          </p>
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
              className={
                creating ? "ws-button ws-button--secondary" : "ws-button"
              }
              disabled={busy || !!mutation.pending}
              onClick={() => {
                setCreating((v) => !v);
                setError("");
              }}
            >
              {creating ? "Đóng yêu cầu mới" : "Xin kho khác hỗ trợ"}
            </button>
          )}
        </div>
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
        <form
          className="inventory-support-create"
          onSubmit={(e) => void create(e)}
        >
          <header>
            <h3>Yêu cầu kho khác cấp phụ tùng</h3>
            <p>
              Chọn phụ tùng và kho nguồn. Hàng được giữ khi thủ kho nguồn đồng
              ý.
            </p>
          </header>
          <fieldset
            className="inventory-ops-form"
            disabled={busy || !!mutation.pending}
          >
            <div className="inventory-form-span">
              {partId ? (
                <DataState {...fixedPart} retry={reload}>
                  <strong>{selected?.name ?? "Phụ tùng đã chọn"}</strong>
                  <p className="inventory-muted">
                    {selected?.sku} · {selected?.unit}
                  </p>
                </DataState>
              ) : (
                <ReceiptPartPicker
                  selected={selected}
                  onSelect={setPickedPart}
                  disabled={busy || !!mutation.pending}
                />
              )}
            </div>
            <label>
              Kho hỗ trợ
              <select
                key={selectedPart}
                name="sourceWarehouseId"
                required
                disabled={
                  !selectedPart || availability.loading || !!availability.error
                }
              >
                <option value="">
                  {availability.loading
                    ? "Đang tìm kho hỗ trợ…"
                    : "Chọn kho còn hàng"}
                </option>
                {availability.data?.items
                  .filter(
                    (w) =>
                      w.warehouseId !== warehouseId &&
                      Number(w.quantityAvailable) > 0,
                  )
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
              <input
                name="quantity"
                required
                inputMode="decimal"
                placeholder={
                  selected?.unit
                    ? `Số ${selected.unit} thực cần`
                    : "Nhập số lượng"
                }
              />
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
            {selected?.trackingMode === "LOT" && (
              <label>
                Mã lô cần nhận
                <input name="lotNumber" required maxLength={100} />
              </label>
            )}
            {selected?.trackingMode === "SERIAL" && (
              <label>
                Serial cần nhận
                <input name="serialNumber" required maxLength={100} />
              </label>
            )}
            {selected?.trackExpiry && (
              <label>
                Hạn dùng của lô
                <input type="date" name="expiresOn" required />
              </label>
            )}
            <label>
              Cần trước ngày
              <input type="date" name="neededOn" />
            </label>
            <label className="inventory-form-span">
              Lý do
              <textarea
                name="reason"
                rows={2}
                required
                maxLength={2000}
                placeholder="Nêu phần thiếu, nhu cầu của khách và căn cứ liên quan…"
              />
            </label>
            <label className="inventory-check inventory-form-span">
              <input type="checkbox" name="urgent" /> Cần gấp cho khách
            </label>
            <div className="ws-actions inventory-form-span">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() => setCreating(false)}
              >
                Hủy
              </button>
              <button
                className="ws-button"
                disabled={
                  !selectedPart ||
                  availability.loading ||
                  !!availability.error ||
                  !availability.data?.items.some(
                    (w) =>
                      w.warehouseId !== warehouseId &&
                      Number(w.quantityAvailable) > 0,
                  )
                }
              >
                {busy ? "Đang gửi…" : "Gửi yêu cầu hỗ trợ"}
              </button>
            </div>
          </fieldset>
          <DataState {...availability} retry={reload}>
            {selectedPart &&
              availability.data &&
              !availability.data.items.some(
                (w) =>
                  w.warehouseId !== warehouseId &&
                  Number(w.quantityAvailable) > 0,
              ) && (
                <p className="inventory-warning">
                  Chưa có kho khác còn lượng có thể cấp cho phụ tùng này.
                </p>
              )}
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
          <EmptyState
            title={
              status
                ? "Không có phiếu theo trạng thái này"
                : "Chưa có yêu cầu hỗ trợ liên kho"
            }
            description={
              status
                ? "Chọn trạng thái khác hoặc xem tất cả phiếu."
                : "Khi thiếu phụ tùng, tạo yêu cầu để kho khác trong doanh nghiệp hỗ trợ."
            }
          />
        )}
        {list.data?.items.map((r) => (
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
        {!!list.data?.total && (
          <Pagination page={page} total={list.data.total} onChange={setPage} />
        )}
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
    if (reconciled && source && !r.sourceConfirmedBy)
      actions.push("confirm-source");
    if (reconciled && destination && !r.destinationConfirmedBy)
      actions.push("confirm-destination");
  }
  if (r.deliveryMode === "WAREHOUSE" && r.status === "RECEIVED") {
    if (source && !r.sourceConfirmedBy) actions.push("confirm-source");
    if (destination && !r.destinationConfirmedBy)
      actions.push("confirm-destination");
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
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const history = useWorkspaceData<{
    history: {
      id: string;
      action: string;
      createdAt: string;
      after?: { note?: string };
    }[];
  }>(
    "inventory",
    historyOpen ? `/warehouse-support/${r.id}` : null,
    historyRevision,
  );
  const remaining = Math.max(
    0,
    Number(r.quantityShipped) -
      Number(r.quantityReceived) -
      Number(r.quantityResolved),
  );
  const hasNextAction = actions.some(
    (a) => !["cancel", "reject", "resolve"].includes(a),
  );
  const returning = Math.max(
    0,
    Number(r.quantityReceived) -
      Number(r.quantityUsed) -
      Number(r.quantityReturned),
  );
  const phase = (
    {
      REQUESTED: 0,
      APPROVED: 1,
      IN_TRANSIT: 2,
      RECEIVED: 3,
      REPORTED: 3,
      CLOSED: 4,
    } as Record<string, number>
  )[r.status];
  const waiting =
    r.status === "CLOSED"
      ? "Hai kho đã hoàn tất đối soát phiếu này."
      : ["CANCELLED", "REJECTED"].includes(r.status)
        ? "Phiếu đã dừng. Xem lịch sử để biết căn cứ."
        : r.status === "REPORTED" && !reconciled
          ? `Còn ${quantityText(String(returning))} ${r.part?.unit ?? ""} chưa dùng cần nhận trả về kho nguồn.`
          : hasNextAction
            ? "Đến lượt bạn xử lý. Chọn thao tác và kiểm tra số lượng bên dưới."
            : r.status === "REQUESTED"
              ? "Đang chờ thủ kho nguồn phản hồi yêu cầu."
              : r.status === "APPROVED"
                ? "Kho nguồn đã giữ hàng, đang chờ xác nhận xuất."
                : r.status === "IN_TRANSIT"
                  ? r.deliveryMode === "TECHNICIAN"
                    ? "Đang chờ KTV xác nhận số thực nhận."
                    : "Đang chờ kho nhận xác nhận hàng đến."
                  : r.status === "RECEIVED" && r.deliveryMode === "TECHNICIAN"
                    ? "KTV cần hoàn tất báo cáo kỹ thuật và báo số đã dùng."
                    : "Đang chờ hai thủ kho xác nhận đối soát.";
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
        <span
          className={`inventory-state inventory-state--${r.status.toLowerCase()}`}
        >
          {labels[r.status] ?? r.status}
        </span>
      </header>
      <p>
        <strong>{r.part?.name}</strong> · {r.part?.sku}{" "}
        {r.workOrderNo && `· ${r.workOrderNo}`}
      </p>
      <p>{r.reason}</p>
      {phase !== undefined && (
        <ol className="inventory-transfer-progress" aria-label="Tiến độ phiếu">
          {["Gửi yêu cầu", "Đồng ý & giữ hàng", "Giao nhận", "Đối soát"].map(
            (label, index) => (
              <li
                key={label}
                className={index < phase ? "is-complete" : ""}
                aria-current={index === phase ? "step" : undefined}
              >
                <span>{index < phase ? "✓" : index + 1}</span>
                {label}
              </li>
            ),
          )}
        </ol>
      )}
      <p
        className={
          hasNextAction
            ? "inventory-next-step inventory-next-step--yours"
            : "inventory-next-step"
        }
      >
        {waiting}
      </p>
      <dl className="inventory-transfer-quantities">
        {[
          ["Xin", r.quantityRequested],
          ["Đồng ý", r.quantityApproved],
          ["Đã xuất", r.quantityShipped],
          ["Thực nhận", r.quantityReceived],
          ...(r.deliveryMode === "TECHNICIAN"
            ? [
                ["Đã dùng", r.quantityUsed],
                ["Đã trả", r.quantityReturned],
              ]
            : []),
          ...(Number(r.quantityResolved) > 0
            ? [["Thiếu đã xử lý", r.quantityResolved]]
            : []),
        ].map(([l, v]) => (
          <div key={l}>
            <dt>{l}</dt>
            <dd>
              {quantityText(v)} <small>{r.part?.unit}</small>
            </dd>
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
              bin: f.bin || undefined,
              serviceReportId: f.serviceReportId || undefined,
              condition: f.condition || undefined,
            });
          }}
        >
          <fieldset
            key={action}
            className="inventory-ops-form inventory-transfer-action"
            disabled={busy}
          >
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
                    action === "approve"
                      ? r.quantityRequested
                      : ["receive", "resolve"].includes(action)
                        ? String(remaining)
                        : action === "return"
                          ? String(returning)
                          : undefined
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
                <label>
                  Ô/ngăn
                  <input name="bin" maxLength={50} />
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
            <label>
              Ghi chú / căn cứ
              <textarea
                rows={2}
                name="note"
                placeholder="Ghi căn cứ giao nhận hoặc nội dung cần đối soát…"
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
              disabled={action === "report" && !reportReady}
            >
              {busy ? "Đang ghi nhận…" : names[action]}
            </button>
          </fieldset>
        </form>
      )}
      <details
        className="inventory-transfer-history"
        onToggle={(e) => setHistoryOpen(e.currentTarget.open)}
      >
        <summary>
          <History size={15} aria-hidden="true" />
          Lịch sử giao nhận & xác nhận
        </summary>
        {historyOpen && (
          <DataState
            {...history}
            retry={() => setHistoryRevision((v) => v + 1)}
          >
            <ol>
              {history.data?.history.map((item) => (
                <li key={item.id}>
                  <strong>
                    {item.action === "REQUEST"
                      ? "Tạo yêu cầu hỗ trợ"
                      : item.action === "SHIP_DIRECT"
                        ? "Kho nguồn xuất trực tiếp cho KTV"
                        : (names[
                            item.action.toLowerCase().replaceAll("_", "-")
                          ] ?? "Cập nhật phiếu")}
                  </strong>
                  <time>{formatDate(item.createdAt, true)}</time>
                  {item.after?.note && <p>{item.after.note}</p>}
                </li>
              ))}
            </ol>
          </DataState>
        )}
      </details>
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
      ]
        .filter(([v]) => showAssignment || v !== "assignment")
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
  if (
    rows.data?.total === 0 &&
    !rows.loading &&
    !rows.error &&
    !error &&
    !mutation.pending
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
