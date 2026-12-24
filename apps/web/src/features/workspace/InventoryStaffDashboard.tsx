import { useState, type ReactNode } from "react";
import { StatusBadge } from "../../components/Badges";
import { ArrowRight } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { PageTitle } from "../../components/PageTitle";
import type { Page } from "../../types/domain";
import { DirectoryPagination } from "../../routes/registration-shared";
import { DeskNavigation, type DeskMetric } from "./DeskNavigation";
import { ServiceCard } from "./ServiceDetailUI";
import { DataState, EmptyState } from "./WorkspaceUI";
import { quantityText } from "./ui-values";
import { useWorkspaceData } from "./workspace-data";
import "./service-desk.css";

type Warehouse = { id: string; code: string; name: string };
type DeskCounts = {
  openRequests: number;
  openReturns: number;
  supportToFollow: number;
  pendingApprovals: number;
  pendingDispatches: number;
  incomingTransfers: number;
  waitingTransfers: number;
  lowStockParts: number;
  quarantinedParts: number;
};
type Request = {
  id: string;
  requestNo: string;
  reason: string;
  workOrderNo?: string;
};
type SupportDocument = {
  id: string;
  documentNo: string;
  lines: { source?: Warehouse; destination?: Warehouse }[];
};
type Stock = {
  id: string;
  partId: string;
  quantityAvailable: string;
  shortageQuantity:string;
  minQuantity: string;
  quantityQuarantined: string;
  part: { name: string; sku: string; unit: string };
};
type QueueRow = {
  stock?:Stock;
  id: string;
  title: string;
  detail?: string;
  cells: ReactNode[];
  action?: { to: string; label: string; state?: unknown };
};

const restockQueues = [
  { key: "returned", label: "Cần sửa", count: "RETURNED" },
  { key: "received", label: "Đã nhập kho", count: "RECEIVED" },
  { key: "waiting", label: "Chờ phụ tùng", count: "WAITING" },
  { key: "draft", label: "Nháp", count: "DRAFT" },
  { key: "submitted", label: "Chờ duyệt", count: "SUBMITTED" },
] as const;
type OpenRestock = {
  hasReceipt: boolean;
  id: string;
  code: string;
  status: (typeof restockQueues)[number]["count"];
  lines: unknown[];
};

const groups = [
  {
    key: "parts",
    label: "Phiếu phụ tùng",
    unit: "phiếu",
    queues: [
      { key: "issue", label: "Xin cấp phụ tùng", count: "openRequests" },
      { key: "return", label: "Đề nghị trả kho", count: "openReturns" },
    ],
  },
  {
    key: "support",
    label: "Hỗ trợ liên kho",
    unit: "phiếu",
    queues: [
      { key: "approval", label: "Chờ duyệt", count: "pendingApprovals" },
      { key: "dispatch", label: "Chờ xuất kho", count: "pendingDispatches" },
      { key: "incoming", label: "Chờ nhận hàng", count: "incomingTransfers" },
      { key: "waiting", label: "Đang chờ kho khác", count: "waitingTransfers" },
    ],
  },
  {
    key: "stock",
    label: "Cảnh báo tồn kho",
    unit: "cảnh báo",
    queues: [
      { key: "low", label: "Tồn dưới ngưỡng", count: "lowStockParts" },
      { key: "quarantine", label: "Phụ tùng cách ly", count: "quarantinedParts" },
    ],
  },
  { key: "restock", label: "Đề xuất bổ sung phụ tùng", unit: "phiếu", queues: restockQueues },
] as const;

const dashboardPath = "/dashboard";
const requestsPath = "/app/inventory/requests";
const unitQuantity = (quantity: string, unit: string) => [quantityText(quantity), unit].filter(Boolean).join(" ");

export default function InventoryStaffDashboard({admin=false}: {admin?:boolean} = {}) {
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const warehouses = useWorkspaceData<Page<Warehouse>>(
    "inventory", admin ? "/warehouses?page=1&pageSize=100" : "/warehouses?page=1&pageSize=1", revision,
  );
  const warehouse = (admin && warehouses.data?.items.find(w=>w.id===params.get("warehouseId"))) || warehouses.data?.items[0];
  const warehouseId = warehouse ? encodeURIComponent(warehouse.id) : "";
  const warehousePath = `/app/inventory/warehouses/${warehouseId}`;
  const [selection,setSelection]=useState<Stock[]>([]);
  const activeRestocks = useWorkspaceData<OpenRestock[]>(
    "inventory", warehouse ? `/warehouses/${warehouseId}/restocks/open` : null, revision,
  );
  const desk = useWorkspaceData<DeskCounts>(
    "inventory", warehouse ? `/warehouses/${warehouseId}/desk` : null, revision,
  );
  const restockStatus = (row: OpenRestock) => row.status === "WAITING" && row.hasReceipt ? "RECEIVED" : row.status;
  const counts: Record<string, number> = { ...desk.data };
  for (const { count } of restockQueues) {
    counts[count] = activeRestocks.data?.filter(row => restockStatus(row) === count).length ?? 0;
  }
  const totals = {
    parts: desk.data && counts.openRequests + counts.openReturns,
    support: desk.data?.supportToFollow,
    stock: desk.data && counts.lowStockParts + counts.quarantinedParts,
    restock: activeRestocks.data?.length,
  };
  const metrics: DeskMetric[] = groups.map(({ key, label, unit }) => ({
    key, label, unit, state: key === "restock" ? activeRestocks : desk, count: totals[key], to: dashboardPath+"?tab="+key+(admin ? "&desk=inventory&warehouseId="+warehouseId : ""),
  }));
  const group = groups.find(({ key }) => key === params.get("tab")) ?? groups[0];
  const queue = group.queues.find(({ key }) => key === params.get("queue")) ??
    group.queues.find(({ count }) => counts[count] > 0) ??
    group.queues[0];
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const listParams = new URLSearchParams({ page: String(page), pageSize: "20" });
  const kind = queue.key === "return" ? "return-requests" : "part-requests";
  const requestFilters = `kind=${queue.key === "return" ? "return" : "issue"}&status=OPEN`+(admin ? "&warehouseId="+warehouseId : "");
  const isRestock = group.key === "restock";
  const openQueue = isRestock ? `${warehousePath}?tab=restock` : group.key === "parts"
    ? `${requestsPath}?${requestFilters}`
    : group.key === "support"
      ? `${warehousePath}?tab=support&supportQueue=${queue.key}`
      : `${warehousePath}?${queue.key === "quarantine" ? "tab=quarantine" : "tab=stock&lowStock=true"}`;
  const isQuarantine = queue.key === "quarantine";
  if (group.key === "parts") listParams.set("status", "OPEN");
  else {
    if (warehouse) listParams.set("warehouseId", warehouse.id);
    if (group.key === "support") listParams.set("queue", queue.key);
    else listParams.set(isQuarantine ? "quarantined" : "lowStock", "true");
  }
  if (admin && warehouse) listParams.set("warehouseId", warehouse.id);
  const endpoint = group.key === "parts" ? kind : group.key === "support" ? "warehouse-support-documents" : "stocks";
  const pagedList = useWorkspaceData<Page<Request | SupportDocument | Stock>>(
    "inventory", warehouse && !isRestock ? `/${endpoint}?${listParams}` : null, revision,
  );
  const matching = isRestock ? activeRestocks.data?.filter(row => restockStatus(row) === queue.count) : undefined;
  const list = isRestock ? {
    ...activeRestocks,
    data: matching && { items: matching.slice((page - 1) * 20, page * 20), total: matching.length },
  } : pagedList;
  const columns = isRestock ? ["Mã phiếu", "Số dòng phụ tùng", "Trạng thái", "Thao tác"] : group.key === "parts"
    ? ["Mã phiếu", "Lệnh công việc", "Lý do", "Thao tác"]
    : group.key === "support"
      ? ["Mã phiếu", "Kho hỗ trợ", "Kho nhận", "Số dòng phụ tùng", "Thao tác"]
      : isQuarantine
        ? ["Phụ tùng", "Số lượng cách ly", "Có thể cấp", "Thao tác"]
        : ["Phụ tùng", "Có thể cấp", "Tồn tối thiểu", "Thao tác"];
  const rows = list.data?.items.map((item): QueueRow => {
    if ("code" in item) return {
      id: item.id, title: item.code,
      cells: [String(item.lines.length), <StatusBadge key="status" status={restockStatus(item)} label={queue.label} />],
      action: { to: `${openQueue}&code=${encodeURIComponent(item.code)}`, label: "Mở phiếu" },
    };
    if ("requestNo" in item) return {
      id: item.id, title: item.requestNo, cells: [item.workOrderNo || "—", item.reason],
      action: {
        to: `${requestsPath}/${kind}/${encodeURIComponent(item.id)}?${requestFilters}`,
        label: admin ? "Xem phiếu" : "Xử lý phiếu", state: { inventoryDeskPage: page },
      },
    };
    if ("documentNo" in item) {
      const line = item.lines[0];
      return {
        id: item.id, title: item.documentNo,
        cells: [line?.source?.name || "—", line?.destination?.name || "—", String(item.lines.length)],
        action: { to: `${openQueue}&documentId=${encodeURIComponent(item.id)}`, label: "Mở phiếu" },
      };
    }
    const { part } = item;
    const available = unitQuantity(item.quantityAvailable, part.unit);
    const partId = encodeURIComponent(item.partId);
    return {
      id: item.id, title: part.name, detail: part.sku, stock:item,
      cells: isQuarantine
        ? [unitQuantity(item.quantityQuarantined, part.unit), available]
        : [available, unitQuantity(item.minQuantity, part.unit)],
      action: isQuarantine
        ? { to: `${openQueue}&partId=${partId}`, label: "Kiểm tra hàng cách ly" }
        : { to: `${warehousePath}/parts/${partId}`, label: "Xem tồn kho" },
    };
  }) ?? [];
  function openSelection(nextQueue: string, nextPage: number) {
    setParams({ ...(admin ? {desk:"inventory",warehouseId} : {}), tab: group.key, queue: nextQueue, ...(nextPage > 1 ? { page: String(nextPage) } : {}) });
  }
  return (
    <div className="ws-page service-desk inventory-staff-desk">
      <header className="page-title-header">
        <PageTitle title={warehouse?.name ?? "Kho phụ tùng"} />
        <div className="desk-actions">{admin && warehouse && <select aria-label="Kho" value={warehouse.id} onChange={e=>setParams({desk:"inventory",warehouseId:e.target.value,tab:group.key})}>{warehouses.data?.items.map(w=><option key={w.id} value={w.id}>{w.name} · {w.code}</option>)}</select>}<button className="ws-button ws-button--secondary" onClick={refresh}>Làm mới</button></div>
      </header>
      <DataState {...warehouses} retry={refresh}>
        {warehouses.data && !warehouse && (
          <ServiceCard title="Kho được phân công">
            <EmptyState title="Chưa có kho được phân công" description="Liên hệ quản trị viên doanh nghiệp để được phân công kho." />
          </ServiceCard>
        )}
        {warehouse && (
          <>
            <DeskNavigation metrics={metrics} active={group.key} links={[[ "Kho và tồn kho", warehousePath ], ["Đề xuất bổ sung",warehousePath+"?tab=restock"],["Phiếu phụ tùng",admin ? requestsPath+"?warehouseId="+warehouseId : requestsPath]]}>
            {!isRestock && desk.error && <DataState {...desk} retry={refresh}>{null}</DataState>}
            <ServiceCard title={group.label} flushBody actions={
              <Link className="ws-text-link" to={openQueue}>
                {isRestock || group.key === "parts" ? "Xem tất cả" : group.key === "support" ? "Mở phiếu hỗ trợ" : "Mở chi tiết kho"}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            }>
              <div className="service-desk-filter">
                <label>
                  Nhóm công việc
                  <select value={queue.key} onChange={(event) => openSelection(event.target.value, 1)}>
                    {group.queues.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}{(isRestock ? activeRestocks.data : desk.data) ? ` (${counts[item.count]})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!admin && queue.key==="low"&&selection.length>0&&<div className="service-desk-filter">
                <Link className="ws-button" to={warehousePath+"?tab=restock"} state={{warehouseId:warehouse.id,restockSelection:selection.map(s=>({
                  partId:s.partId,quantity:s.shortageQuantity,part:{sku:s.part.sku,name:s.part.name,unit:s.part.unit}
                }))}}>Đề xuất bổ sung ({selection.length})</Link>
                <button type="button" className="ws-text-link" onClick={()=>setSelection([])}>Bỏ chọn</button>
              </div>}
              <DataState {...list} retry={refresh}>
                {list.data && (
                  <>
                    <div className="service-desk-table" role="region" aria-label={queue.label} tabIndex={0}>
                      <table>
                        <thead><tr>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.id}>
                              <td>{!admin && queue.key==="low"&&row.stock&&<input type="checkbox" aria-label={"Đề xuất "+row.title}
                                checked={selection.some(s=>s.partId===row.stock?.partId)} onChange={e=>{const item=row.stock!;setSelection(e.target.checked?[...selection,item]:selection.filter(s=>s.partId!==item.partId))}}/>}
                                <strong>{row.title}</strong>{row.detail && <small>{row.detail}</small>}</td>
                              {row.cells.map((cell, index) => <td key={columns[index + 1]}>{cell}</td>)}
                              {row.action && <td><Link className="ws-text-link" to={row.action.to} state={row.action.state}
                                aria-label={`${row.action.label} · ${row.title}`}>{row.action.label}</Link></td>}
                            </tr>
                          ))}
                          {!rows.length && <tr><td className="service-desk-empty" colSpan={columns.length}>
                            {page > 1 ? "Trang này không còn mục cần xử lý." : "Nhóm này hiện không có mục cần xử lý."}
                          </td></tr>}
                        </tbody>
                      </table>
                    </div>
                    {(list.data.total > 20 || page > 1) && <DirectoryPagination
                      page={page} total={list.data.total} label={group.key === "stock" ? "mặt hàng" : "phiếu"}
                      onChange={(next) => openSelection(queue.key, next)} />}
                  </>
                )}
              </DataState>
            </ServiceCard>
            </DeskNavigation>
          </>
        )}
      </DataState>
    </div>
  );
}
