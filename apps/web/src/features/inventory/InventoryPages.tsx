import { useStockModelOptions, type StockModelOption } from "./stock-model-options";
import { PositionBalances, PositionSummary } from "./StockPositions";
import { positionLabel, type StockPosition } from "./stock-position-data";
import { WarehouseAssignmentDialog, type Assignment, WarehouseSupport, WarehouseTabs, QuarantinePanel } from "./WarehouseOperations";
import { PartCatalogDetails } from "./PartCatalogDetails";
import { PartRequestQueue } from "./PartRequests";
import { RefreshCw, MapPin, Package, Eye, Pencil, UserPlus } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, Navigate, useLocation, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api } from "../../api/client";
import { StatusBadge } from "../../components/Badges";
import { PageTitle } from "../../components/PageTitle";
import { getSessionGeneration, useSession } from "../../auth/session";
import type { Page } from "../../types/domain";
import { StockMutation, type StockRequest } from "./stock-mutation";
import { displayName, hideTechnicalIds, recordLabel } from "../../display-names";
import {
  quantityText,
  quantityEntry,
  quantityInput,
  stockLabels,
} from "../workspace/ui-values";
import "./inventory-parts.css";
import { partFieldLabels, priceText } from "./prices";
import { PartPricing, type Prices } from './PartPricing';
import { RestockPanel, type Picked, type Restock } from "./RestockPanel";
import { WarehouseReceipt } from "./WarehouseReceipt";
import { InventoryDialog, RequiredMark } from "./InventoryDialog";
import { ServiceCard, ServiceFacts, ServiceHeader, ServiceSections } from "../workspace/ServiceDetailUI";
import { useWorkspaceData } from "../workspace/workspace-data";
import { DataState, EmptyState, PageHeading, Pagination } from '../workspace/WorkspaceUI';
import TableToolbar from '../workspace/TableToolbar';

type Part = Prices & {
  id: string;
  sku: string;
  name: string;
  unit: string;
  allowFractional: boolean;
  trackingMode?: string; trackExpiry?:boolean;
  groupName?: string; manufacturer?: string; manufacturerCode?: string; specifications?: string; compatibleModels?: string[];
  description: string | null;
  status: "ACTIVE" | "INACTIVE";
};
type Warehouse = {
  id: string;
  branchId: string;
  branchName?: string | null;
  branchCode?: string | null;
  code: string;
  name: string;
  address: string | null;
  status: "ACTIVE" | "INACTIVE";
};
type Branch = { id: string; code: string; name: string; status: string };
type CatalogOption = { id: string; name: string };

type WorkOrderOption = { id: string; workOrderNo: string; status: string };
type Stock = {
  id: string;
  warehouseId: string;
  partId: string;
  quantity: string;
  positions?: StockPosition[]; quantityHeld: string; quantityAvailable: string; shelf?: string | null; level?: string | null; bin?: string | null; lastReceivedOn?: string | null;
  quantityQuarantined: string;
  minQuantity: string;
  isLowStock: boolean;
  shortageQuantity: string;
  part: Part;
  warehouse: Warehouse;
};
type LedgerRow = {
  positionChanges?: (StockPosition & {positionId: string; quantityDelta: string; quarantineDelta: string})[] | null;
  id: string;
  partSnapshot?: { name?: string; sku?: string } | null;
  warehouseSnapshot?: { name?: string; code?: string } | null;
  part?: { name?: string; sku?: string } | null;
  warehouse?: { name?: string; code?: string } | null;
  type: string;
  reasonCode?: string | null;
  quantity: string;
  balanceAfter?: string | null;
  receivedOn?: string | null; shelf?:string; level?:string;
  createdAt: string;
  referenceType: string | null;
  referenceId: string | null;
  note: string | null;
  partId: string;
  warehouseId: string;
};
type Usage = {
  id: string;
  partId: string;
  warehouseId: string;
  quantityIssued: string;
  quantityReturned: string;
  quantityOutstanding: string;
  quantityConfirmedUsed: string;
  quantityUnreconciled: string;
  partSnapshot: { sku?: string; name?: string; unit?: string } | null;
  returns: { id: string; quantity: string }[];
};

const pageSize = 20;
const message = (error: unknown) => {
  if (!(error instanceof ApiError))
    return error instanceof Error
      ? error.message
      : "Không thể hoàn tất thao tác.";
  switch (error.status) {
    case 401:
      return "Phiên đăng nhập hết hạn. Đăng nhập lại rồi tải lại dữ liệu.";
    case 403:
      if (error.code === "WAREHOUSE_ASSIGNMENT_REQUIRED") return "Bạn chưa được phân công kho. Liên hệ Tenant Admin để được gán kho thuộc chi nhánh làm việc.";
      return "Tài khoản không có quyền thực hiện thao tác kho này.";
    case 404:
      return "Không tìm thấy phụ tùng, kho hoặc Work Order trong phạm vi tài khoản.";
    case 409:
      return `Xung đột tồn kho hoặc trạng thái Work Order (${error.code}). Tải lại tồn kho trước khi thử lại.`;
    case 422:
      return `Tham chiếu không hợp lệ: ${error.message}`;
    case 503:
      return `Dịch vụ phụ thuộc chưa sẵn sàng: ${error.message}`;
    default:
      return `${error.status} · ${error.message}`;
  }
};
const date = (value: string) =>
  new Date(value).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const isZero = (value: string) => /^0(?:\.0+)?$/.test(value);
const isManager = (roles: string[]) => roles.includes("INVENTORY_STAFF");

function usePage<T>(path: string | null, revision: number) {
  const sessionGeneration = getSessionGeneration();
  const key = `${path}:revision-${revision}:session-${sessionGeneration}`;
  const [state, setState] = useState<{
    key: string;
    data: Page<T> | null;
    error: string;
  }>({
    key: "",
    data: null,
    error: "",
  });
  useEffect(() => {
    let active = true;
    if (path === null) return;
    api.inventory<Page<T>>(path).then(
      (value) => {
        if (active) setState({ key, data: value, error: "" });
      },
      (cause: unknown) => {
        if (active) setState({ key, data: null, error: message(cause) });
      },
    );
    return () => {
      active = false;
    };
  }, [path, key]);
  const current = state.key === key;
  return {
    data: current ? state.data : null,
    loading: path !== null && !current,
    error: current ? state.error : "",
  };
}

function PageStatus({
  loading,
  error,
  children,
}: {
  loading: boolean;
  error: string;
  children: ReactNode;
}) {
  if (loading) return <p role="status">Đang tải dữ liệu kho…</p>;
  if (error)
    return (
      <p role="alert" className="m1-error">
        {error}
      </p>
    );
  return <>{children}</>;
}

export function InventoryPartPage() {
  const { id, warehouseId } = useParams();
  const { profile } = useSession();
  const canManage = isManager(profile?.roles ?? []);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  const stock = usePage<Stock>(
    id && warehouseId
      ? `/stocks?page=1&pageSize=1&partId=${encodeURIComponent(id)}&warehouseId=${encodeURIComponent(warehouseId)}`
      : null,
    revision,
  );
  const row = stock.data?.items[0];
  const part = row?.part;
  const compatibleModels = useStockModelOptions(Boolean(part && (canManage || part.compatibleModels?.length)), revision);
  const partDetails = useWorkspaceData<Part>("inventory", part ? `/parts/${part.id}` : null, revision);

  const [thresholdOpen, setThresholdOpen] = useState(false);
  return (
    <div className="m2-page sd-page inventory-page inventory-part-detail">
      <ServiceHeader
        back={`${warehousesPath}/${warehouseId}?tab=stock`}
        backLabel="Về tồn kho"
        code={part?.sku}
        title={part?.name ?? "Chi tiết phụ tùng"}
        description={row?.warehouse.name}
        actions={
          part && (
            <>
              <StatusBadge status={part.status} />
              {canManage && (
                <button
                  type="button"
                  className="ws-button"
                  aria-haspopup="dialog"
                  onClick={() => setThresholdOpen(true)}
                >
                  Cập nhật mức tồn
                </button>
              )}
            </>
          )
        }
      />
      <DataState {...stock} retry={reload}>
        {row && part ? (
          <>
            {canManage && thresholdOpen && (
              <MinimumQuantityForm
                warehouseId={row.warehouseId}
                partId={row.partId}
                context={`${part.sku} · ${row.warehouse.name} · ${part.unit}`}
                initial={quantityEntry(row.minQuantity)}
                close={() => setThresholdOpen(false)}
                onSaved={() => {
                  setThresholdOpen(false);
                  reload();
                }}
              />
            )}
            <ServiceSections
              key={row.id}
              items={[
                {
                  key: "overview",
                  label: "Thông tin & tồn kho",
                  content: (
                    <div className="inventory-part-layout">
                      <div className="sd-stack">
                        <PartCatalogDetails models={compatibleModels} part={part} />
                      </div>
                      <div className="sd-stack">
                        <ServiceCard
                          title="Tồn kho"
                          actions={
                            <StatusBadge
                              status={row.isLowStock ? "NEW" : "ACTIVE"}
                              label={
                                row.isLowStock
                                  ? `Thiếu ${quantityText(row.shortageQuantity)} ${part.unit}`
                                  : "Đủ tồn"
                              }
                            />
                          }
                        >
                          <div className="inventory-part-balances">
                            <ServiceFacts
                              items={[
                                {
                                  label: "Có thể cấp",
                                  value: `${quantityText(row.quantityAvailable ?? row.quantity)} ${part.unit}`,
                                },
                                {
                                  label: "Đang giữ",
                                  value: `${quantityText(row.quantityHeld ?? "0")} ${part.unit}`,
                                },
                                {
                                  label: "Cách ly",
                                  value: `${quantityText(row.quantityQuarantined)} ${part.unit}`,
                                },
                                {
                                  label: "Mức tối thiểu",
                                  value: `${quantityText(row.minQuantity)} ${part.unit}`,
                                },
                                {
                                  label: "Ngày nhập gần nhất",
                                  value: row.lastReceivedOn
                                    ? new Date(row.lastReceivedOn).toLocaleDateString("vi-VN", {
                                        timeZone: "UTC",
                                      })
                                    : "Chưa có dữ liệu",
                                },
                              ]}
                            />
                            <PositionBalances positions={row.positions} unit={part.unit} />
                          </div>
                        </ServiceCard>
                        <DataState {...partDetails} retry={reload}>
                          {partDetails.data && (
                            <PartPricing part={partDetails.data} canManage={canManage} />
                          )}
                        </DataState>
                      </div>
                    </div>
                  ),
                },
                ...(canManage
                  ? [
                      {
                        key: "audit",
                        label: "Lịch sử thay đổi",
                        content: <PartHistory partId={part.id} modelOptions={compatibleModels.items} />,
                      },
                      {
                        key: "support",
                        label: "Hỗ trợ liên kho",
                        content: (
                          <WarehouseSupport
                            warehouseId={row.warehouseId}
                            partId={row.partId}
                            onSaved={reload}
                          />
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          </>
        ) : (
          <EmptyState
            title="Không tìm thấy phụ tùng trong kho"
            description="Chọn phụ tùng từ danh sách tồn của kho."
          />
        )}
      </DataState>
    </div>
  );
}

type PartAudit = {
  id: string;
  actorName?: string;
  action: string;
  createdAt: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

function PartHistory({partId, modelOptions}: {partId: string; modelOptions: StockModelOption[]}) {
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const history = usePage<PartAudit>(`/inventory-audit?entityType=PART&entityId=${partId}&page=${page}&pageSize=${pageSize}`, revision);
  const codes = new Map(modelOptions.map(item => [item.id, item.modelCode]));
  function display(field: string, value: unknown) {
    if (value == null || value === "") return "Chưa có";
    if (Array.isArray(value)) return value.map(id => codes.get(id) ?? "Model ngoài danh mục").join(", ") || "Chưa có";
    if (field === "costPrice" || field === "standardPrice") return priceText(String(value));
    return String(value);
  }
  return (
    <ServiceCard title="Lịch sử thay đổi phụ tùng" flushBody>
      <DataState {...history} retry={() => setRevision(v => v + 1)}>
        {history.data?.items.length ? (
          <>
            <div className="inventory-table-scroll" role="region" aria-label="Nhật ký phụ tùng" tabIndex={0}>
              <table className="inventory-list-table inventory-audit-table">
                <thead><tr>{["Thời gian", "Người thực hiện", "Thao tác", "Thông tin", "Trước", "Sau"].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>
                  {history.data.items.flatMap(record => {
                    const fields = Object.keys(partFieldLabels).filter(key =>
                      JSON.stringify(record.before?.[key]) !== JSON.stringify(record.after?.[key]) &&
                      (record.before?.[key] != null || record.after?.[key] != null));
                    const action = record.action === "CREATE" ? "Tạo mới" : record.action === "PRICING_UPDATED" ? "Cập nhật giá" : "Cập nhật";
                    return (fields.length ? fields : [""]).map((key, index) => (
                      <tr key={record.id + key}>
                        {!index && <>
                          <td rowSpan={fields.length || 1}>
                            <time dateTime={record.createdAt}>
                              {new Date(record.createdAt).toLocaleDateString("vi-VN")}
                              <small>{new Date(record.createdAt).toLocaleTimeString("vi-VN")}</small>
                            </time>
                          </td>
                          <td rowSpan={fields.length || 1}>{record.actorName || "Chưa có tên"}</td>
                          <td rowSpan={fields.length || 1}>{action}
                            {record.after?.receiptReference != null && <small>{String(record.after.receiptReference)}</small>}
                          </td>
                        </>}
                        <td>{partFieldLabels[key] ?? "Hồ sơ"}</td>
                        <td>{key ? display(key, record.before?.[key]) : "—"}</td>
                        <td><strong>{key ? display(key, record.after?.[key]) : "—"}</strong></td>
                      </tr>
                    ));
                  })}
                </tbody>
              </table>
            </div>
            <Pagination page={page} total={history.data.total} onChange={setPage} />
          </>
        ) : <EmptyState title="Chưa có thay đổi" description="Các lần cập nhật phụ tùng sẽ hiển thị tại đây." />}
      </DataState>
    </ServiceCard>
  );
}

function MinimumQuantityForm({
  warehouseId,
  partId,
  initial,
  context,
  close,
  onSaved,
}: {
  warehouseId: string;
  partId: string;
  initial: string;
  context: string;
  close: () => void;
  onSaved: () => void;
}) {
  const sessionGeneration = getSessionGeneration();
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <InventoryDialog title="Cập nhật mức tồn tối thiểu" context={context} busy={busy} onClose={close}>
      <form
        className="inventory-dialog-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (getSessionGeneration() !== sessionGeneration) return;
          setBusy(true);
          setError("");
          try {
            await api.inventory(`/warehouses/${warehouseId}/stocks/${partId}`, {
              method: "PUT",
              body: { minQuantity: value.trim().replace(",", ".") },
            });
            if (getSessionGeneration() !== sessionGeneration) return;
            onSaved();
          } catch (cause) {
            if (getSessionGeneration() !== sessionGeneration) return;
            setError(message(cause));
            if (cause instanceof ApiError && cause.status === 409) onSaved();
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="inventory-dialog-body">
          <div className="inventory-dialog-content">
            <label className="ws-label">
              <span>
                Mức tồn tối thiểu mới <RequiredMark />
              </span>
              <input
                required
                inputMode="decimal"
                pattern="[0-9]+([.,][0-9]{1,2})?"
                value={value}
                disabled={busy}
                onChange={(event) => setValue(event.target.value)}
              />
              <small>Ví dụ: nhập 5 để cảnh báo khi số lượng có thể cấp dưới 5.</small>
            </label>
            {error && (
              <p role="alert" className="m1-error">
                {error}
              </p>
            )}
          </div>
        </div>
        <footer className="ws-actions inventory-dialog-footer">
          <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>
            Hủy
          </button>
          <button type="submit" className="ws-button" disabled={busy}>
            {busy ? "Đang lưu…" : "Lưu"}
          </button>
        </footer>
      </form>
    </InventoryDialog>
  );
}

const warehousesPath = "/app/inventory/warehouses";
const usesAssignedWarehouse = (roles: string[]) =>
  roles.includes("INVENTORY_STAFF") && !roles.includes("TENANT_ADMIN");

async function availableWarehouseBranches() {
  const generation = getSessionGeneration();
  async function all<T>(read: (path: string) => Promise<Page<T>>, path: string) {
    const rows: T[] = [];
    for (let page = 1; ; page++) {
      const result = await read(`${path}?page=${page}&pageSize=100`);
      if (generation !== getSessionGeneration()) throw new Error("Session changed");
      rows.push(...result.items);
      if (rows.length >= result.total) return rows;
      if (!result.items.length) throw new Error("Incomplete page");
    }
  }
  const [branches, warehouses] = await Promise.all([
    all<Branch>(api.organization, "/branches"),
    all<Warehouse>(api.inventory, "/warehouses"),
  ]);
  const occupied = new Set(warehouses.map((warehouse) => warehouse.branchId));
  return branches.filter((branch) => branch.status === "ACTIVE" && !occupied.has(branch.id));
}

function EditWarehouseDialog({ warehouse, close, saved }: {
  warehouse: Warehouse;
  close: () => void;
  saved: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    if (!name) return setError("Vui lòng nhập tên kho.");
    const generation = getSessionGeneration();
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await api.inventory(`/warehouses/${warehouse.id}`, {
        method: "PATCH",
        body: { name, address: String(fields.get("address") ?? "").trim() || null, status: fields.get("status") },
      });
      if (generation === getSessionGeneration()) saved();
    } catch (cause) {
      setError(message(cause));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <InventoryDialog title="Chỉnh sửa thông tin kho" busy={busy} onClose={close}
      context={`${warehouse.code} · ${displayName("branch", { name: warehouse.branchName, code: warehouse.branchCode })}`}>
      <form className="inventory-dialog-form" onSubmit={update}>
        <div className="inventory-dialog-body">
          <fieldset className="inventory-dialog-content" disabled={busy}>
            <label className="ws-label">
              <span>Tên kho <RequiredMark /></span>
              <input name="name" required maxLength={150} defaultValue={warehouse.name} />
            </label>
            <label className="ws-label">Địa chỉ
              <input name="address" maxLength={4000} defaultValue={warehouse.address ?? ""} />
            </label>
            <label className="ws-label">Trạng thái
              <select name="status" defaultValue={warehouse.status}>
                <option value="ACTIVE">Đang hoạt động</option>
                <option value="INACTIVE">Ngừng hoạt động</option>
              </select>
            </label>
            {error && <p className="m1-error" role="alert">{error}</p>}
          </fieldset>
        </div>
        <footer className="ws-actions inventory-dialog-footer">
          <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>Hủy</button>
          <button type="submit" className="ws-button" disabled={busy}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button>
        </footer>
      </form>
    </InventoryDialog>
  );
}

export function InventoryWarehousesPage() {
  const { profile } = useSession();
  const createDialog = useRef<HTMLDialogElement>(null);
  const createLock = useRef(false);
  const canManage = profile?.roles.includes("TENANT_ADMIN");
  const [navigation] = useSearchParams();
  const assignedOnly = usesAssignedWarehouse(profile?.roles ?? []);
  const [revision, setRevision] = useState(0);
  const [showCreate, setShowCreate] = useState(false);
  const [editing, setEditing] = useState<Warehouse | null>(null);
  const [assigning, setAssigning] = useState<Warehouse | null>(null);
  const assignments = useWorkspaceData<Assignment[]>(
    "inventory", canManage ? "/warehouse-assignments" : null, revision,
  );
  const keepers = new Map<string, string[]>();
  for (const { warehouseId, userName } of assignments.data ?? []) {
    const names = keepers.get(warehouseId) ?? [];
    names.push(userName);
    keepers.set(warehouseId, names);
  }
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ branchId: "", code: "", name: "", address: "" });
  const state = usePage<Warehouse>(
    assignedOnly
      ? "/warehouses?page=1&pageSize=1"
      : `/warehouses?page=${page}&pageSize=${pageSize}${status ? `&status=${status}` : ""}`,
    revision,
  );
  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (!showCreate || !canManage) return;
    let active = true;
    availableWarehouseBranches().then(
      (options) => {
        if (!active) return;
        setBranches(options);
        setForm((draft) => options.some((b) => b.id === draft.branchId)
          ? draft : { ...draft, branchId: options.length === 1 && !draft.code && !draft.name && !draft.address ? options[0].id : "" });
      },
      () => { if (active) setLoadFailed(true); },
    );
    return () => { active = false; };
  }, [showCreate, canManage, revision]);
  const validBranch = branches?.some((branch) => branch.id === form.branchId);
  const reload = () => setRevision((value) => value + 1);
  function closeCreate() {
    setShowCreate(false);
    createDialog.current?.close();
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (createLock.current || !validBranch) return;
    createLock.current = true;
    setBusy(true);
    setError("");
    try {
      await api.inventory("/warehouses", {
        method: "POST",
        body: { ...form, address: form.address || undefined },
      });
      closeCreate();
      setForm({ branchId: "", code: "", name: "", address: "" });
      setStatus("");
      setPage(1);
      reload();
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 409) {
        setError("Chi nhánh đã có kho hoặc mã kho đã được sử dụng. Vui lòng kiểm tra lại.");
        setBranches(null);
        reload();
      } else setError(message(cause));
    } finally {
      createLock.current = false;
      setBusy(false);
    }
  }

  if (assignedOnly) {
    const warehouse = state.data?.items[0];
    if (warehouse && state.data?.total === 1) {
      const documentId = navigation.get("documentId");
      const support = navigation.get("tab") === "support" && documentId
        ? `?tab=support&documentId=${encodeURIComponent(documentId)}` : "";
      return <Navigate replace to={`${warehousesPath}/${warehouse.id}${support}`} />;
    }
    return (
      <div className="m2-page inventory-page">
        <PageHeading title="Kho và tồn kho" />
        <DataState {...state} retry={reload}>
          <EmptyState title="Chưa xác định được kho phụ trách"
            description="Liên hệ quản trị viên để kiểm tra phân công kho của bạn." />
        </DataState>
      </div>
    );
  }

  return (
    <div className="m2-page inventory-page">
      <PageHeading title="Kho và tồn kho" actions={canManage && (
        <button type="button" className="ws-button" aria-haspopup="dialog" aria-expanded={showCreate} disabled={busy} onClick={() => {
          setError("");
          setBranches(null);
          setLoadFailed(false);
          setShowCreate(true);
          createDialog.current?.showModal();
        }}>Thêm kho</button>
      )} />
      {canManage && (
        <InventoryDialog dialogRef={createDialog} title="Thêm kho" context="Mỗi chi nhánh chỉ có một kho, kể cả kho đã ngừng hoạt động." busy={busy} onClose={() => setShowCreate(false)}>
          {showCreate && <form className="inventory-dialog-form" onSubmit={(event) => void create(event)}>
            <div className="inventory-dialog-body">
              <fieldset className="inventory-dialog-content" disabled={busy}>
                {loadFailed ? (
                  <p role="alert" className="m1-error">Không tải được danh sách chi nhánh và kho.{" "}
                    <button type="button" className="ws-text-link" onClick={() => { setLoadFailed(false); reload(); }}>Thử lại</button>
                  </p>
                ) : !branches ? (
                  <p role="status">Đang kiểm tra chi nhánh…</p>
                ) : !branches.length ? (
                  <p role="status">Không còn chi nhánh đang hoạt động nào chưa có kho.</p>
                ) : <div className="ws-form-grid">
                  <label className="ws-label ws-full">
                    <span>Chi nhánh <RequiredMark /></span>
                    <select required value={form.branchId}
                      onChange={(event) => setForm({ ...form, branchId: event.target.value })}>
                      <option value="">Chọn chi nhánh chưa có kho</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>{branch.name} · {branch.code}</option>
                      ))}
                    </select>
                  </label>
                  <label className="ws-label">
                    <span>Mã kho <RequiredMark /></span>
                    <input required maxLength={50} value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} />
                    <small>Ví dụ KHO-DN</small>
                  </label>
                  <label className="ws-label">
                    <span>Tên kho <RequiredMark /></span>
                    <input required maxLength={150} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
                    <small>Ví dụ Kho phụ tùng Đà Nẵng</small>
                  </label>
                  <label className="ws-label ws-full">Địa chỉ
                    <input maxLength={4000} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
                    <small>Ví dụ 12 Nguyễn Lương Bằng, Đà Nẵng</small>
                  </label>
                </div>}
                {error && <p className="m1-error" role="alert">{error}</p>}
              </fieldset>
            </div>
            <footer className="ws-actions inventory-dialog-footer">
              <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={closeCreate}>Hủy</button>
              <button type="submit" className="ws-button" disabled={busy || !validBranch}>{busy ? "Đang tạo…" : "Lưu kho"}</button>
            </footer>
          </form>}
        </InventoryDialog>
      )}
      {canManage && editing && (
        <EditWarehouseDialog warehouse={editing} close={() => setEditing(null)}
          saved={() => { setEditing(null); reload(); }} />
      )}
      {canManage && assigning && assignments.data && (
        <WarehouseAssignmentDialog warehouse={assigning} assignments={assignments.data}
          close={() => { setAssigning(null); reload(); }}
          saved={() => { setAssigning(null); reload(); }} />
      )}
      <section className="m1-card inventory-card" aria-label="Danh sách kho">
        <header className="inventory-section-heading">
          <h2>Danh sách kho</h2>
          {state.data && <p>{state.data.total.toLocaleString("vi-VN")} kho phù hợp</p>}
        </header>
        <div className="ws-toolbar inventory-toolbar">
          <label className="ws-label">Trạng thái
            <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}>
              <option value="">Tất cả kho</option><option value="ACTIVE">Đang hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option>
            </select>
          </label>
        </div>
        {canManage && assignments.error && (
          <p className="m1-error" role="alert">Không tải được danh sách thủ kho.{" "}
            <button type="button" className="ws-text-link" onClick={reload}>Thử lại</button>
          </p>
        )}
        <DataState {...state} retry={reload}>
          {state.data?.items.length ? (
            <div className="inventory-table-scroll" role="region" aria-label="Bảng danh sách kho" tabIndex={0}>
              <table className="inventory-list-table inventory-warehouses-table">
                <thead><tr>
                  <th>Kho</th><th>Chi nhánh</th><th>Địa chỉ</th>
                  {canManage && <th>Thủ kho</th>}
                  <th>Trạng thái</th>
                  {canManage && <th className="inventory-row-actions">Thao tác</th>}
                </tr></thead>
                <tbody>
                  {state.data.items.map((warehouse) => (
                    <tr key={warehouse.id}>
                      <td data-label="Kho"><Link className="ws-text-link" to={`${warehousesPath}/${warehouse.id}`}>{warehouse.name}</Link></td>
                      <td data-label="Chi nhánh">{displayName("branch", { name: warehouse.branchName, code: warehouse.branchCode })}</td>
                      <td data-label="Địa chỉ">{warehouse.address || "—"}</td>
                      {canManage && (
                        <td data-label="Thủ kho">
                          {assignments.loading ? "Đang tải…" : assignments.error ? "Không tải được" :
                            keepers.get(warehouse.id)?.join(", ") || "Chưa phân công"}
                        </td>
                      )}
                      <td data-label="Trạng thái"><StatusBadge status={warehouse.status} /></td>
                      {canManage && (
                        <td className="inventory-row-actions" data-label="Thao tác">
                          <button type="button" className="row-icon-action" aria-haspopup="dialog"
                            aria-label={`Chỉnh sửa ${warehouse.name}`} title="Chỉnh sửa thông tin kho"
                            onClick={() => setEditing(warehouse)}>
                            <Pencil size={15} aria-hidden="true" />
                          </button>
                          <button type="button" className="row-icon-action" aria-haspopup="dialog"
                            disabled={!assignments.data || warehouse.status !== "ACTIVE" || (keepers.get(warehouse.id)?.length ?? 0) > 1}
                            title={warehouse.status !== "ACTIVE" ? "Kho đã ngừng hoạt động" :
                              keepers.has(warehouse.id) ? "Thay đổi thủ kho" : "Phân công thủ kho"}
                            aria-label={`${keepers.has(warehouse.id) ? "Thay đổi" : "Phân công"} thủ kho cho ${warehouse.name}`}
                            onClick={() => setAssigning(warehouse)}>
                            <UserPlus size={15} aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState title="Chưa có kho phù hợp" description="Kho xuất hiện ở đây sau khi được tạo cho chi nhánh." />}
          <Pagination page={page} total={state.data?.total} onChange={setPage} />
        </DataState>
      </section>
    </div>
  );
}

export function InventoryWarehousePage() {
  const { warehouseId } = useParams();
  return <WarehouseStock key={warehouseId} warehouseId={warehouseId ?? ""} />;
}

function WarehouseStock({ warehouseId }: { warehouseId: string }) {
  const { profile } = useSession();
  const canManage = isManager(profile?.roles ?? []);
  const [revision, setRevision] = useState(0);
  const [warehouseRevision, setWarehouseRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState("");
  const [navigation, setNavigation] = useSearchParams();
  const requestedTab = navigation.get("tab") ?? "stock";
  const admin=!!profile?.roles.includes("TENANT_ADMIN");
  const {state:desk}=useLocation();
  const [picked,setPicked]=useState<Picked[]>(()=>desk?.warehouseId===warehouseId&&Array.isArray(desk.restockSelection)?desk.restockSelection:[]);
  const allowedTabs = [...(canManage||admin?["restock"]:[]),"stock", "requests", "support", ...(canManage ? ["quarantine"] : [])];
  const tab = allowedTabs.includes(requestedTab) ? requestedTab : "stock";
  const requestedQueue = navigation.get("supportQueue");
  const supportQueue = requestedQueue === "approval" || requestedQueue === "dispatch" ||
    requestedQueue === "incoming" || requestedQueue === "waiting" || requestedQueue === "open"
    ? requestedQueue : "";
  const documentId = navigation.get("documentId") || undefined;
  const requestedLowStock = navigation.get("lowStock");
  const lowStock = requestedLowStock === "true" || requestedLowStock === "false" ? requestedLowStock : "";
  function setTab(value: string, filters: Record<string, string> = {}) {
    setNavigation((previous) => {
      const next = new URLSearchParams(previous);
      for (const key of ["page", "kind", "status", "workOrderId", "supportQueue", "documentId", "partId", "lowStock", "code"]) next.delete(key);
      next.set("tab", value);
      for (const [key, filter] of Object.entries(filters)) next.set(key, filter);
      return next;
    });
  }
  const [groupName, setGroup] = useState("");
  const [manufacturerId, setManufacturer] = useState("");
  const [categoryId, setCategory] = useState("");
  const [model, setModel] = useState("");
  const id = encodeURIComponent(warehouseId);
  const warehouse = useWorkspaceData<Warehouse>("inventory", `/warehouses/${id}`, warehouseRevision);
  const restocks=useWorkspaceData<Restock[]>("inventory",warehouse.data&&(canManage||admin)&&(tab==="stock"||tab==="restock")?`/warehouses/${id}/restocks${tab==="stock"?"/open":""}`:null,revision);
  const proposals=Array.isArray(restocks.data)?restocks.data:[];
  const showStock = tab === "stock" && Boolean(warehouse.data);
  const groups = useWorkspaceData<string[]>("inventory", showStock ? `/warehouses/${id}/stock-groups` : null, revision);
  const manufacturers = useWorkspaceData<CatalogOption[]>("assetM2", showStock ? "/equipment-catalog/manufacturers" : null, revision);
  const categoriesQuery = manufacturerId ? `?manufacturerId=${encodeURIComponent(manufacturerId)}` : "";
  const categories = useWorkspaceData<CatalogOption[]>("assetM2",
    showStock ? `/equipment-catalog/categories${categoriesQuery}` : null, revision);
  const modelOptions = useStockModelOptions(showStock, revision);
  const matchingModels = modelOptions.items.filter(item =>
    (!manufacturerId || item.manufacturerId === manufacturerId) && (!categoryId || item.categoryId === categoryId));
  const modelCodes = new Map(modelOptions.items.map(({ id, modelCode }) => [id, modelCode]));
  const groupOptions = [...new Set([...(groups.data ?? []), ...(groupName ? [groupName] : [])])]
    .sort((a, b) => a.localeCompare(b, "vi"));
  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize), warehouseId });
  if (query) params.set("q", query);
  if(groupName)params.set("groupName",groupName);
  if (model) params.set("compatibleModelId", model);
  else {
    if (manufacturerId) params.set("manufacturerId", manufacturerId);
    if (categoryId) params.set("categoryId", categoryId);
  }
  if (lowStock) params.set("lowStock", lowStock);
  const stock = usePage<Stock>(showStock ? `/stocks?${params}` : null, revision);
  const reload = () => setRevision((value) => value + 1);
  const title = warehouse.data?.name ?? "Chi tiết kho";
  const filtered = Boolean(query || groupName || manufacturerId || categoryId || model || lowStock);
  function setLowStock(value: string) {
    setNavigation((previous) => {
      const next = new URLSearchParams(previous);
      if (value) next.set("lowStock", value);
      else next.delete("lowStock");
      return next;
    });
    setPage(1);
  }
  function resetStockFilters() {
    setQuery("");
    setGroup("");
    setManufacturer("");
    setCategory("");
    setModel("");
    setLowStock("");
  }

  return (
    <div className="m2-page inventory-page inventory-warehouse-page">
      <header className="ws-heading page-title-header">
        <div className="inventory-warehouse-identity">
          <div className="inventory-warehouse-title">
            <PageTitle title={title} back={usesAssignedWarehouse(profile?.roles ?? [])
              ? undefined : { to: warehousesPath, label: "Về danh sách kho" }} />
            {warehouse.data && <StatusBadge status={warehouse.data.status} />}
          </div>
          {warehouse.data && (
            <p className="inventory-warehouse-context">
              <Package size={14} aria-hidden="true" />{warehouse.data.code}
              {(warehouse.data.branchName || warehouse.data.address) && (
                <> <span aria-hidden="true">·</span><MapPin size={14} aria-hidden="true" />{warehouse.data.branchName || warehouse.data.address}</>
              )}
            </p>
          )}
        </div>
        {warehouse.data && canManage && tab === "stock" && (
          <div className="page-title-actions">
            <button className="ws-button ws-button--secondary" type="button"
              onClick={() => { reload(); setWarehouseRevision((value) => value + 1); }}>
              <RefreshCw size={15} aria-hidden="true" /> Làm mới
            </button>
            <WarehouseReceipt key={warehouse.data.id} warehouse={warehouse.data} requests={proposals}
              onSaved={() => { setPage(1); reload(); }} />
          </div>
        )}
      </header>
      <WarehouseTabs showRestock={canManage||admin} active={tab}
        showQuarantine={canManage} onSelect={value => { setPage(1); setTab(value); reload(); }} />
      {tab==="restock" && warehouse.data && <>
        <RestockPanel initialCode={navigation.get("code")} warehouse={warehouse.data}
          rows={proposals} loading={restocks.loading} loadError={restocks.error}
          admin={admin} picked={picked} clear={()=>setPicked([])} refresh={reload}/>
      </>}
      {tab === "quarantine" && <QuarantinePanel key={navigation.get("partId") || "all"} warehouseId={warehouseId}
        partId={navigation.get("partId") || undefined} onClearPart={() => setTab("quarantine")} />}
      {tab === "support" && <WarehouseSupport key={documentId || "all"} warehouseId={warehouseId}
        documentId={documentId} onSaved={reload}
        queueFilter={{ value: supportQueue, onChange: value => setTab("support", value ? { supportQueue: value } : {}) }} />}
      {tab==="requests"&&<PartRequestQueue embedded/>}
      {tab==="stock"&&<DataState {...warehouse} retry={() => setWarehouseRevision((value) => value + 1)}>
        {warehouse.data && <>
          <section className="m1-card inventory-card inventory-stock-filters" aria-label="Tìm và lọc phụ tùng">
            <h2>Tìm và lọc phụ tùng</h2>
            <TableToolbar
              query={query}
              onQuery={(value) => { setQuery(value); setPage(1); }}
              onReset={resetStockFilters}
              placeholder="Mã, tên, mã hãng hoặc thông số…"
            >
              <label>Nhóm phụ tùng
                <select value={groupName} disabled={groups.loading || Boolean(groups.error)}
                  onChange={(event) => { setGroup(event.target.value); setPage(1); }}>
                  <option value="">{groups.loading ? "Đang tải nhóm…" : groups.error ? "Chưa tải được nhóm" : "Tất cả nhóm"}</option>
                  {groupOptions.map((group) => <option key={group} value={group}>{group}</option>)}
                </select>
              </label>
              <label>Mức tồn
                <select value={lowStock} onChange={(event) => setLowStock(event.target.value)}>
                  <option value="">Tất cả</option>
                  <option value="true">Dưới ngưỡng</option>
                  <option value="false">Đủ tồn tối thiểu</option>
                </select>
              </label>
              <fieldset className="inventory-stock-model-filters">
                <legend>Model tương thích</legend>
                <label>Hãng sản xuất
                  <select value={manufacturerId} disabled={manufacturers.loading || Boolean(manufacturers.error)}
                    onChange={(event) => {
                      const brand = event.target.value;
                      setManufacturer(brand);
                      if (brand && !modelOptions.items.some(item => item.manufacturerId === brand && item.categoryId === categoryId)) setCategory("");
                      if (brand && !modelOptions.items.some(item => item.id === model && item.manufacturerId === brand)) setModel("");
                      setPage(1);
                    }}>
                    <option value="">{manufacturers.loading ? "Đang tải hãng…" : manufacturers.error ? "Chưa tải được hãng" : "Tất cả hãng"}</option>
                    {manufacturers.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label>Loại thiết bị
                  <select value={categoryId} disabled={categories.loading || Boolean(categories.error)}
                    onChange={(event) => {
                      const category = event.target.value;
                      setCategory(category);
                      if (category && !modelOptions.items.some(item => item.id === model && item.categoryId === category)) setModel("");
                      setPage(1);
                    }}>
                    <option value="">{categories.loading ? "Đang tải loại…" : categories.error ? "Chưa tải được loại" : "Tất cả loại thiết bị"}</option>
                    {categories.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label>Model
                  <select value={model} disabled={!matchingModels.length}
                    onChange={(event) => { setModel(event.target.value); setPage(1); }}>
                    <option value="">{modelOptions.loading ? "Đang tải model…"
                      : modelOptions.error ? "Chưa tải được model"
                        : !matchingModels.length ? "Không có model" : "Tất cả model"}</option>
                    {matchingModels.map((item) => <option key={item.id} value={item.id}>{item.modelCode} · {item.name}</option>)}
                  </select>
                </label>
              </fieldset>
            </TableToolbar>
          </section>
          <section className="m1-card inventory-card" aria-label="Phụ tùng trong kho">
            <header className="inventory-section-heading">
              <div>
                <h2>Phụ tùng trong kho</h2>
                {stock.data && <p>{stock.data.total.toLocaleString("vi-VN")} mặt hàng phù hợp</p>}
              </div>
              {canManage && !admin && (
                <div className="restock-tools">
                  {picked.length > 0 && (
                    <button type="button" className="ws-text-link" onClick={() => setPicked([])}>Bỏ chọn</button>
                  )}
                  <button className="ws-button" type="button" onClick={() => setTab("restock")}>
                    Đề xuất bổ sung{picked.length > 0 && ` (${picked.length})`}
                  </button>
                </div>
              )}
            </header>
            <DataState {...stock} retry={reload}>
              {stock.data?.items.length ? (
                <div className="inventory-table-scroll" role="region" aria-label="Bảng tồn kho" tabIndex={0}>
                  <table className="inventory-list-table inventory-stock-table">
                    <thead><tr><th>Phụ tùng</th><th>Tương thích</th><th>Đơn vị</th><th className="inventory-number">Có thể cấp</th><th className="inventory-number">Đang giữ</th><th>Kệ / tầng</th><th>Nhập gần nhất</th><th className="inventory-number">Cách ly</th><th className="inventory-number">Tối thiểu</th><th>Cảnh báo</th><th scope="col" className="inventory-row-actions">Thao tác</th></tr></thead>
                    <tbody>
                      {stock.data.items.map((row) => (
                        <tr key={row.partId}>
                          <td data-label="Phụ tùng">
                            <div className="inventory-stock-part">
                              {canManage && !admin && (
                                <label className="inventory-stock-choice">
                                  <input type="checkbox" aria-label={"Đề xuất " + row.part.name}
                                    checked={picked.some(l => l.partId === row.partId)}
                                    onChange={e => setPicked(e.target.checked
                                      ? [...picked, { part: row.part, partId: row.partId, quantity: Number(row.shortageQuantity) > 0 ? row.shortageQuantity : "1" }]
                                      : picked.filter(l => l.partId !== row.partId))} />
                                </label>
                              )}
                              <div>
                                <Link className="ws-text-link" to={`${warehousesPath}/${warehouseId}/parts/${row.partId}`}>{row.part.name}</Link>
                                <small>{row.part.sku}</small>
                                {row.part.groupName && <small>{row.part.groupName}</small>}
                              </div>
                            </div>
                          </td>
                          <td data-label="Tương thích">{row.part.compatibleModels?.length
                            ? row.part.compatibleModels.map((id) => modelCodes.get(id)).filter(Boolean).join(", ") ||
                              `${row.part.compatibleModels.length} model đã liên kết`
                            : "Chưa xác minh"}</td>
                          <td data-label="Đơn vị">{row.part.unit}</td>
                          <td data-label="Có thể cấp" className="inventory-number"><strong>{quantityText(row.quantityAvailable ?? row.quantity)}</strong></td>
                          <td data-label="Đang giữ" className="inventory-number">{quantityText(row.quantityHeld??"0")}</td><td data-label="Kệ / tầng">{<PositionSummary positions={row.positions}/>}</td><td data-label="Nhập gần nhất">{row.lastReceivedOn?new Date(row.lastReceivedOn).toLocaleDateString("vi-VN",{timeZone:"UTC"}):"Chưa có ngày thực nhập"}</td>
                          <td data-label="Cách ly" className="inventory-number">{quantityText(row.quantityQuarantined)}</td>
                          <td data-label="Tối thiểu" className="inventory-number">{quantityText(row.minQuantity)}</td>
                          <td data-label="Cảnh báo"><StatusBadge status={row.isLowStock ? "NEW" : "ACTIVE"} label={row.isLowStock ? `Thiếu ${quantityText(row.shortageQuantity)}` : "Đủ"} />
                            {proposals.filter(p=>["DRAFT","SUBMITTED","RETURNED","WAITING"].includes(p.status)).map(p=>{
                              const line=p.lines.find(l=>l.partId===row.partId);
                              return line&&(line.approved===null||Number(line.approved)>0)?<small key={p.id}>{p.code} · {p.hasReceipt?"Đã nhập kho · Chờ hoàn tất":p.status==="WAITING"?"Chờ nhập "+Math.max(0,-Number(line.difference)):p.status==="SUBMITTED"?"Chờ duyệt":p.status==="RETURNED"?"Cần sửa":"Nháp"}</small>:null;
                            })}</td>
                          <td className="inventory-row-actions">
                            <Link className="row-icon-action" to={`${warehousesPath}/${warehouseId}/parts/${row.partId}`}
                              aria-label={`Xem chi tiết ${row.part.name}`} title="Xem chi tiết phụ tùng">
                              <Eye size={15} aria-hidden="true" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState title={filtered ? "Không có phụ tùng phù hợp" : "Kho chưa có phụ tùng"}
                  description={filtered ? "Thử từ khóa khác hoặc xóa bộ lọc để xem toàn kho." : "Phụ tùng sẽ xuất hiện sau lần nhập kho đầu tiên."} />
              )}
              <Pagination page={page} total={stock.data?.total} onChange={setPage} />
            </DataState>
          </section>
        </>}
      </DataState>}
    </div>
  );
}

export function InventoryTransactionsPage({
  initialWorkOrderId = "",
}: { initialWorkOrderId?: string } = {}) {
  const { profile } = useSession();
  const canManage = isManager(profile?.roles ?? []);
  const canIssue = canManage;
  const [revision, setRevision] = useState(0);
  const [page, setPage] = useState(1);
  const [type, setType] = useState("");
  const [formMode, setFormMode] = useState<
    "ADJUST" | "ISSUE" | "RETURN"
  >("ADJUST");
  const sessionGeneration = getSessionGeneration();
  const mutationScope = JSON.stringify([profile?.tenantId, profile?.id]);
  const mutation = useMemo(
    () => new StockMutation(mutationScope, sessionGeneration),
    [mutationScope, sessionGeneration],
  );
  const pending = mutation.pending;
  const [formExpanded, setFormExpanded] = useState(Boolean(initialWorkOrderId));
  const showTransactionForm = formExpanded || Boolean(pending) || Boolean(mutation.storageError);
  const [options, setOptions] = useState<{
    generation: number;
    parts: Part[];
    warehouses: Warehouse[];
    workOrders: WorkOrderOption[];
  }>({
    generation: -1,
    parts: [],
    warehouses: [],
    workOrders: [],
  });
  const parts = options.generation === sessionGeneration ? options.parts : [];
  const warehouses =
    options.generation === sessionGeneration ? options.warehouses : [];
  const workOrders =
    options.generation === sessionGeneration ? options.workOrders : [];
  const [workOrderId, setWorkOrderId] = useState(initialWorkOrderId);
  const [usageState, setUsageState] = useState<{
    workOrderId: string;
    generation: number;
    items: Usage[];
    error: string;
  }>({
    workOrderId: "",
    generation: -1,
    items: [],
    error: "",
  });
  const usages =
    usageState.workOrderId === workOrderId &&
    usageState.generation === sessionGeneration
      ? usageState.items
      : [];
  const [form, setForm] = useState({
    warehouseId: "",
    partId: "",
    quantity: "",
    note: "",
    direction: "ADJUST_IN",
    reasonCode: "COUNT_VARIANCE",
    relatedTransactionId: "",
    condition: "GOOD",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{
    generation: number;
    message: string;
  } | null>(null);
  const formLocked = busy || Boolean(pending) || Boolean(mutation.storageError);
  const correctionSourceKey = `${form.warehouseId}:${form.partId}:${form.direction}:session-${sessionGeneration}`;
  const [correctionSource, setCorrectionSource] = useState<{
    key: string;
    rows: LedgerRow[];
    error: string;
  }>({
    key: "",
    rows: [],
    error: "",
  });
  const correctionSourceLoading = correctionSourceKey !== correctionSource.key;
  const correctionSources = correctionSourceLoading
    ? []
    : correctionSource.rows;
  const ledger = usePage<LedgerRow>(
    `/stock-transactions?page=${page}&pageSize=${pageSize}${type ? `&type=${type}` : ""}`,
    revision,
  );
  const operations = usePage<Record<string, unknown>>(
    `/inventory-operations?page=1&pageSize=100&reservationPending=true${workOrderId ? `&workOrderId=${encodeURIComponent(workOrderId)}` : ""}`,
    revision,
  );
  const operationRows = operations.data?.items ?? [];
  const unresolvedSelectedWorkOrder = Boolean(
    formMode === "ISSUE" &&
    workOrderId &&
    (operations.loading ||
      Boolean(operations.error) ||
      operationRows.some((row) => row.workOrderId === workOrderId)),
  );

  useEffect(() => {
    let active = true;
    Promise.all([
      api.inventory<Page<Part>>("/parts?page=1&pageSize=100&status=ACTIVE"),
      api.inventory<Page<Warehouse>>(
        "/warehouses?page=1&pageSize=100&status=ACTIVE",
      ),
      api.workorders<Page<WorkOrderOption>>("/work-orders?page=1&pageSize=100"),
    ]).then(
      ([partPage, warehousePage, workOrderPage]) => {
        if (active)
          setOptions({
            generation: sessionGeneration,
            parts: partPage.items,
            warehouses: warehousePage.items,
            workOrders: workOrderPage.items,
          });
      },
      (cause: unknown) => {
        if (active) setError(message(cause));
      },
    );
    return () => {
      active = false;
    };
  }, [revision, sessionGeneration]);

  useEffect(() => {
    if (
      formMode !== "ADJUST" ||
      form.reasonCode !== "CORRECTION" ||
      !form.warehouseId ||
      !form.partId
    )
      return;
    let active = true;
    const query = new URLSearchParams({
      page: "1",
      pageSize: "100",
      warehouseId: form.warehouseId,
      partId: form.partId,
    });
    api.inventory<Page<LedgerRow>>(`/stock-transactions?${query}`).then(
      (result) => {
        if (active)
          setCorrectionSource({
            key: correctionSourceKey,
            rows: result.items,
            error: "",
          });
      },
      (cause: unknown) => {
        if (active)
          setCorrectionSource({
            key: correctionSourceKey,
            rows: [],
            error: message(cause),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [
    formMode,
    form.reasonCode,
    form.warehouseId,
    form.partId,
    correctionSourceKey,
  ]);

  async function loadUsages() {
    const requestedWorkOrderId = workOrderId;
    const operationGeneration = getSessionGeneration();
    if (!requestedWorkOrderId) return;
    setBusy(true);
    setError("");
    try {
      const rows = await api.inventory<Usage[]>(
        `/work-orders/${encodeURIComponent(requestedWorkOrderId)}/parts`,
      );
      if (operationGeneration === getSessionGeneration())
        setUsageState({
          workOrderId: requestedWorkOrderId,
          generation: operationGeneration,
          items: rows,
          error: "",
        });
    } catch (cause) {
      if (operationGeneration === getSessionGeneration())
        setUsageState({
          workOrderId: requestedWorkOrderId,
          generation: operationGeneration,
          items: [],
          error: message(cause),
        });
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent, returnUsageId?: string) {
    event.preventDefault();
    setError("");
    if (formLocked) return;
    const quantity = quantityInput(
      form.quantity,
      formMode === "RETURN" ||
        parts.find((part) => part.id === form.partId)?.allowFractional !==
          false,
    );
    if (!quantity) {
      setError(
        "Nhập số lượng lớn hơn 0, tối đa 2 số lẻ. Phụ tùng đếm nguyên đơn vị không được nhập số lẻ. Ví dụ: 2 hoặc 2,5.",
      );
      return;
    }
    if (
      formMode === "ADJUST" &&
      form.reasonCode === "CORRECTION" &&
      !form.relatedTransactionId.trim()
    ) {
      setError("Chọn giao dịch gốc để đối chiếu điều chỉnh.");
      return;
    }
    let request: StockRequest;
    if (formMode === "ADJUST") {
      request = {
        mode: formMode,
        path: "/stock-transactions/adjust",
        body: {
          warehouseId: form.warehouseId,
          partId: form.partId,
          quantity,
          direction: form.direction,
          note: form.note.trim(),
          reasonCode: form.reasonCode,
          ...(form.reasonCode === "CORRECTION"
            ? { relatedTransactionId: form.relatedTransactionId }
            : {}),
        },
      };
    } else if (formMode === "ISSUE") {
      request = {
        mode: formMode,
        path: `/work-orders/${encodeURIComponent(workOrderId)}/parts`,
        body: {
          warehouseId: form.warehouseId,
          partId: form.partId,
          quantity,
          ...(form.note ? { note: form.note } : {}),
        },
      };
    } else {
      request = {
        mode: formMode,
        path: `/work-order-parts/${encodeURIComponent(returnUsageId ?? "")}/return`,
        body: {
          quantity,
          note: form.note.trim(),
          condition: form.condition,
        },
      };
    }
    await sendStock(request);
  }

  async function sendStock(request?: StockRequest) {
    const operationGeneration = getSessionGeneration();
    const mode = request?.mode ?? mutation.pending?.mode;
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      await mutation.execute(request);
      if (getSessionGeneration() !== operationGeneration) return;
      setNotice({
        generation: operationGeneration,
        message: "Đã ghi nhận giao dịch kho.",
      });
      setFormExpanded(false);
      setForm((value) => ({
        ...value,
        quantity: "",
        note: "",
        relatedTransactionId: "",
      }));
      setRevision((value) => value + 1);
      if (mode === "RETURN") await loadUsages();
    } catch (cause) {
      if (getSessionGeneration() !== operationGeneration) return;
      setError(message(cause));
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  async function recover(key: string, kind: "retry" | "abort") {
    const operationGeneration = getSessionGeneration();
    const matchesPending = mutation.pending?.key === key;
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      await mutation.recover(key, kind);
      if (getSessionGeneration() !== operationGeneration) return;
      setNotice({
        generation: operationGeneration,
        message:
          kind === "abort"
            ? "Đã hủy giao dịch chưa ghi tồn. Kiểm tra trạng thái đối soát bên dưới."
            : "Đã xử lý giao dịch xuất kho. Kiểm tra lịch sử và trạng thái đối soát bên dưới.",
      });
      if (matchesPending && kind === "retry")
        setForm((value) => ({
          ...value,
          quantity: "",
          note: "",
          relatedTransactionId: "",
        }));
      setRevision((value) => value + 1);
      if (workOrderId) await loadUsages();
    } catch (cause) {
      if (getSessionGeneration() !== operationGeneration) return;
      setError(message(cause));
      setRevision((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="m2-page inventory-page inventory-transactions-page">
      <PageHeading title="Giao dịch kho" description="Theo dõi nhập, xuất, trả và điều chỉnh; đối soát các giao dịch chưa xác định kết quả." actions={canManage && <button type="button" className="ws-button" aria-expanded={showTransactionForm} disabled={formLocked} onClick={() => setFormExpanded(value => !value)}>Thêm giao dịch</button>}/>
      {error && (
        <p role="alert" className="m1-error">
          {error}
        </p>
      )}
      {notice?.generation === sessionGeneration && (
        <p role="status">{notice.message}</p>
      )}
      {mutation.storageError && (
        <p role="alert" className="m1-error">
          {mutation.storageError}
        </p>
      )}
      {canManage && pending && (
        <section
          className="m1-card m1-section-card"
          aria-label="Giao dịch chưa xác nhận"
        >
          <p role="status">
            Giao dịch {pending.mode} chưa xác nhận kết quả. Thử lại giao dịch đã
            lưu trước khi tạo giao dịch khác.
          </p>
          <p>
            Số lượng: {quantityText(pending.body.quantity)} ·{" "}
            {String(pending.body.note || pending.body.documentReference || "")}
          </p>
          <button disabled={busy} onClick={() => void sendStock()}>
            Thử lại giao dịch đã lưu
          </button>
        </section>
      )}
      {showTransactionForm && <fieldset disabled={formLocked} className="inventory-mutation-fields inventory-transaction-form">
        <div className="inventory-transaction-form__toolbar">
          <label className="ws-label">
            Thao tác
            <select
              value={formMode}
              onChange={(event) => {
                setFormMode(event.target.value as typeof formMode);
                setError("");
              }}
            >
              <option value="ADJUST">Điều chỉnh</option>
              {canIssue && (
                <>
                  <option value="ISSUE">Xuất cho Work Order</option>
                  <option value="RETURN">Trả từ Work Order</option>
                </>
              )}
            </select>
          </label>
          <button type="button" className="ws-button ws-button--secondary" disabled={formLocked} onClick={() => setFormExpanded(false)}>Hủy</button>
        </div>
        {canManage &&
          formMode !== "RETURN" &&
          (formMode !== "ISSUE" || canIssue) && (
            <form
              className="m2-editor"
              onSubmit={(event) => void submit(event)}
            >
              {formMode === "ISSUE" && (
                <label>
                  Work Order
                  <select
                    required
                    value={workOrderId}
                    onChange={(event) => setWorkOrderId(event.target.value)}
                  >
                    <option value="">Chọn Work Order</option>
                    {workOrders
                      .filter(
                        (row) =>
                          !["COMPLETED", "CANCELLED"].includes(row.status),
                      )
                      .map((row) => (
                        <option key={row.id} value={row.id}>
                          {row.workOrderNo} · {row.status}
                        </option>
                      ))}
                  </select>
                </label>
              )}
              <label>
                Kho
                <select
                  required
                  value={form.warehouseId}
                  onChange={(event) =>
                    setForm({ ...form, warehouseId: event.target.value })
                  }
                >
                  <option value="">Chọn kho</option>
                  {warehouses.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.code} · {row.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Phụ tùng
                <select
                  required
                  value={form.partId}
                  onChange={(event) =>
                    setForm({ ...form, partId: event.target.value })
                  }
                >
                  <option value="">Chọn phụ tùng</option>
                  {parts.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.sku} · {row.name} ({row.unit})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Số lượng
                <input
                  required
                  inputMode="decimal"
                  pattern="[0-9]+([.,][0-9]{1,2})?"
                  value={form.quantity}
                  onChange={(event) =>
                    setForm({ ...form, quantity: event.target.value })
                  }
                />
              </label>
              {formMode === "ADJUST" && (
                <>
                  <label>
                    Hướng
                    <select
                      value={form.direction}
                      onChange={(event) =>
                        setForm({ ...form, direction: event.target.value })
                      }
                    >
                      <option value="ADJUST_IN">Tăng tồn</option>
                      <option value="ADJUST_OUT">Giảm tồn</option>
                    </select>
                  </label>
                  <label>
                    Lý do
                    <select
                      value={form.reasonCode}
                      onChange={(event) =>
                        setForm({ ...form, reasonCode: event.target.value })
                      }
                    >
                      {[
                        "COUNT_VARIANCE",
                        "DAMAGE",
                        "LOSS",
                        "CORRECTION",
                        "OTHER",
                      ].map((value) => (
                        <option key={value} value={value}>
                          {stockLabels[value] ?? value}
                        </option>
                      ))}
                    </select>
                  </label>
                  {form.reasonCode === "CORRECTION" && (
                    <>
                      {correctionSourceLoading ? (
                        <p role="status">Đang tải giao dịch gốc…</p>
                      ) : correctionSource.error ? (
                        <p role="alert" className="m1-error">
                          {correctionSource.error}
                        </p>
                      ) : (
                        <label>
                          Giao dịch gốc cần đối chiếu
                          <select
                            required
                            value={form.relatedTransactionId}
                            onChange={(event) =>
                              setForm({
                                ...form,
                                relatedTransactionId: event.target.value,
                              })
                            }
                          >
                            <option value="">Chọn giao dịch gốc</option>
                            {correctionSources
                              .filter((row) =>
                                form.direction === "ADJUST_IN"
                                  ? row.type === "ADJUST_OUT" &&
                                    row.reasonCode !== "CORRECTION"
                                  : ["RECEIVE", "ADJUST_IN"].includes(
                                      row.type,
                                    ) && row.reasonCode !== "CORRECTION",
                              )
                              .map((row) => (
                                <option key={row.id} value={row.id}>
                                  {[
                                    date(row.createdAt),
                                    stockLabels[row.type] ?? row.type,
                                    quantityText(row.quantity),
                                    row.balanceAfter != null && `Tồn sau: ${quantityText(row.balanceAfter)}`,
                                    row.note && hideTechnicalIds(row.note),
                                  ].filter(Boolean).join(" · ")}
                                </option>
                              ))}
                          </select>
                        </label>
                      )}
                    </>
                  )}
                </>
              )}
              <label>
                Ghi chú
                <input
                  required={formMode === "ADJUST"}
                  maxLength={2000}
                  value={form.note}
                  onChange={(event) =>
                    setForm({ ...form, note: event.target.value })
                  }
                />
              </label>
              <button
                type="submit"
                className="ws-button"
                disabled={
                  busy ||
                  (formMode === "ISSUE" &&
                    (!workOrderId || unresolvedSelectedWorkOrder))
                }
              >
                {busy ? "Đang ghi nhận…" : "Ghi nhận giao dịch"}
              </button>
              {unresolvedSelectedWorkOrder && (
                <p role="status">
                  Công việc còn giao dịch chờ xác định kết quả hoặc chưa tải
                  được trạng thái. Kiểm tra mục đối soát trước khi xuất thêm.
                </p>
              )}
            </form>
          )}
        {formMode === "RETURN" && canIssue && (
          <section className="m1-card m1-section-card">
            <div className="m1-section-body">
              <form
                className="m2-editor"
                onSubmit={(event) => {
                  event.preventDefault();
                  void loadUsages();
                }}
              >
                <label>
                  Work Order
                  <select
                    required
                    value={workOrderId}
                    onChange={(event) => setWorkOrderId(event.target.value)}
                  >
                    <option value="">Chọn Work Order</option>
                    {workOrders.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.workOrderNo} · {row.status}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="ws-button ws-button--secondary" disabled={busy}>Tải phụ tùng đã xuất</button>
              </form>
              {usageState.error &&
                usageState.workOrderId === workOrderId &&
                usageState.generation === sessionGeneration && (
                  <p role="alert" className="m1-error">
                    {usageState.error}
                  </p>
                )}
              {usages.map((usage) => (
                <div key={usage.id} className="m2-linked-list">
                  <div>
                    <strong>
                      {displayName("part", null, usage.partSnapshot)}
                    </strong>
                    <p>
                      Đã xuất {quantityText(usage.quantityIssued)} · Đã trả{" "}
                      {quantityText(usage.quantityReturned)} · Còn đối soát{" "}
                      {quantityText(usage.quantityOutstanding)} · Đã xác nhận
                      dùng {quantityText(usage.quantityConfirmedUsed)}
                    </p>
                    <form
                      className="m2-editor"
                      onSubmit={(event) => void submit(event, usage.id)}
                    >
                      <label>
                        Số lượng trả
                        <input
                          required
                          inputMode="decimal"
                          pattern="[0-9]+([.,][0-9]{1,2})?"
                          value={form.quantity}
                          onChange={(event) =>
                            setForm({ ...form, quantity: event.target.value })
                          }
                        />
                      </label>
                      <label>
                        Tình trạng
                        <select
                          value={form.condition}
                          onChange={(event) =>
                            setForm({ ...form, condition: event.target.value })
                          }
                        >
                          <option value="GOOD">Tốt</option>
                          <option value="DAMAGED">Hỏng</option>
                          <option value="PENDING_INSPECTION">
                            Chờ kiểm tra
                          </option>
                        </select>
                      </label>
                      <label>
                        Ghi chú
                        <input
                          required
                          maxLength={2000}
                          value={form.note}
                          onChange={(event) =>
                            setForm({ ...form, note: event.target.value })
                          }
                        />
                      </label>
                      <button
                        type="submit"
                        className="ws-button"
                        disabled={busy || isZero(usage.quantityOutstanding)}
                      >
                        Ghi nhận trả
                      </button>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </fieldset>}
      <section className="m1-card inventory-card" aria-label="Lịch sử thẻ kho">
        <header className="inventory-section-heading">
          <h2>Lịch sử thẻ kho</h2>
          {ledger.data && <p>{ledger.data.total.toLocaleString("vi-VN")} giao dịch phù hợp</p>}
        </header>
        <div className="ws-toolbar inventory-toolbar">
          <label className="ws-label">
            Loại giao dịch
            <select
              value={type}
              onChange={(event) => {
                setType(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả</option>
              {[
                "RECEIVE",
                "ISSUE",
                "RETURN",
                "ADJUST_IN",
                "ADJUST_OUT",
                "RELEASE",
                "SCRAP",
              ].map((value) => (
                <option key={value} value={value}>
                  {stockLabels[value] ?? value}
                </option>
              ))}
            </select>
          </label>
        </div>
        <PageStatus loading={ledger.loading} error={ledger.error}>
          {ledger.data && (
            <>
              <div className="inventory-table-scroll" role="region" aria-label="Bảng lịch sử thẻ kho" tabIndex={0}>
                <table className="inventory-list-table inventory-ledger-table">
                  <thead>
                    <tr>
                      <th>Ngày thực nhập</th><th>Ghi hệ thống</th>
                      <th>Loại</th>
                      <th className="inventory-number">Số lượng</th>
                      <th>Kho</th>
                      <th>Phụ tùng</th>
                      <th>Vị trí nhập / lấy hàng</th>
                      <th>Tham chiếu</th>
                      <th>Ghi chú</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.data.items.map((row) => (
                      <tr key={row.id}>
                        <td>{row.receivedOn ? new Date(row.receivedOn).toLocaleDateString("vi-VN",{timeZone:"UTC"}) : "Chưa được ghi nhận"}</td><td>{date(row.createdAt)}</td>
                        <td>{stockLabels[row.type] ?? row.type}</td>
                        <td className="inventory-number">{quantityText(row.quantity)}</td>
                        <td>
                          {displayName(
                            "warehouse",
                            row.warehouse,
                            row.warehouseSnapshot,
                          )}
                        </td>
                        <td>
                          {displayName("part", row.part, row.partSnapshot)}
                        </td>
                        <td>{row.positionChanges?.length ? <ul className="inventory-position-summary">{row.positionChanges.map((p,i) => <li key={`${p.positionId}:${i}`}>{positionLabel(p)}{p.traceCode && ` · ${p.traceCode}`}<small>Hàng tốt: {quantityText(p.quantityDelta)} · Cách ly: {quantityText(p.quarantineDelta)}</small></li>)}</ul> : "Chưa có dữ liệu vị trí"}</td>
                        <td>
                          {!row.referenceId
                            ? "Chưa có tham chiếu"
                            : row.referenceType === "WORK_ORDER"
                              ? recordLabel(
                                  workOrders.find((order) => order.id === row.referenceId)?.workOrderNo,
                                  undefined,
                                  "Lệnh công việc liên quan",
                                )
                              : "Hồ sơ liên quan"}
                        </td>
                        <td>{row.note ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!ledger.data.items.length && <EmptyState title="Chưa có giao dịch phù hợp" description="Chọn loại giao dịch khác để xem kết quả." />}
              <Pagination page={page} total={ledger.data.total} pageSize={pageSize} onChange={setPage} />
            </>
          )}
        </PageStatus>
      </section>
      <section className="m1-card m1-section-card">
        <div className="m1-section-header">
          <h2>Xuất kho chờ đối soát</h2>
        </div>
        <div className="m1-section-body">
          <PageStatus loading={operations.loading} error={operations.error}>
            {operations.data &&
              (operations.data.items as Record<string, unknown>[]).map(
                (operation) => {
                  const recovery =
                    operation.recovery && typeof operation.recovery === "object"
                      ? (operation.recovery as Record<string, unknown>)
                      : null;
                  const nextActions = Array.isArray(recovery?.nextActions)
                    ? recovery.nextActions.filter(
                        (action): action is string =>
                          typeof action === "string",
                      )
                    : [];
                  const key =
                    typeof operation.key === "string" ? operation.key : "";
                  return (
                    <div key={key} className="m2-linked-list">
                      <p>
                        Giao dịch xuất kho ·{" "}
                        {stockLabels[String(operation.state)] ??
                          "Cần kiểm tra kết quả"}{" "}
                        ·{" "}
                        {stockLabels[
                          String(recovery?.synchronization ?? "PENDING")
                        ] ?? "Chờ đối soát"}
                      </p>
                      <details>
                        <summary>Mã tra cứu hỗ trợ</summary>
                        <code>{key}</code>
                      </details>
                      {canIssue &&
                        key &&
                        nextActions.includes("RETRY_SAME_OPERATION") && (
                          <button
                            disabled={busy}
                            onClick={() => void recover(key, "retry")}
                          >
                            Thử lại cùng thao tác
                          </button>
                        )}
                      {canIssue &&
                        key &&
                        nextActions.includes("RETRY_SETTLEMENT") && (
                          <button
                            disabled={busy}
                            onClick={() => void recover(key, "retry")}
                          >
                            Đồng bộ hoàn tất
                          </button>
                        )}
                      {canIssue &&
                        key &&
                        nextActions.includes("ABORT_BEFORE_COMMIT") && (
                          <button
                            disabled={busy}
                            onClick={() => void recover(key, "abort")}
                          >
                            Hủy giao dịch chưa ghi tồn
                          </button>
                        )}
                    </div>
                  );
                },
              )}
          </PageStatus>
        </div>
      </section>
    </div>
  );
}
