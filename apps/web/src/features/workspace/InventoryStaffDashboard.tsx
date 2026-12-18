import { useState } from "react";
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
  cells: string[];
  action?: { to: string; label: string; state?: unknown };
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
] as const;

const dashboardPath = "/dashboard";
const requestsPath = "/app/inventory/requests";
const unitQuantity = (quantity: string, unit: string) => [quantityText(quantity), unit].filter(Boolean).join(" ");

export default function InventoryStaffDashboard() {
  const [params, setParams] = useSearchParams();
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((value) => value + 1);
  const warehouses = useWorkspaceData<Page<Warehouse>>(
    "inventory", "/warehouses?page=1&pageSize=1", revision,
  );
  const warehouse = warehouses.data?.items[0];
  const warehouseId = warehouse ? encodeURIComponent(warehouse.id) : "";
  const warehousePath = `/app/inventory/warehouses/${warehouseId}`;
  const [selection,setSelection]=useState<Stock[]>([]);
  const activeRestocks=useWorkspaceData<{status:string}[]>("inventory",warehouse?`/warehouses/${warehouseId}/restocks/open`:null,revision);
  const desk = useWorkspaceData<DeskCounts>(
    "inventory", warehouse ? `/warehouses/${warehouseId}/desk` : null, revision,
  );
  const counts = desk.data;
  const totals = counts && {
    parts: counts.openRequests + counts.openReturns,
    support: counts.supportToFollow,
    stock: counts.lowStockParts + counts.quarantinedParts,
  };
  const metrics: DeskMetric[] = groups.map(({ key, label, unit }) => ({
    key, label, unit, state: desk, count: totals?.[key], to: `${dashboardPath}?tab=${key}`,
  }));
  const group = groups.find(({ key }) => key === params.get("tab")) ?? groups[0];
  const queue = group.queues.find(({ key }) => key === params.get("queue")) ??
    (counts && group.queues.find(({ count }) => counts[count] > 0)) ??
    group.queues[0];
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const listParams = new URLSearchParams({ page: String(page), pageSize: "20" });
  const kind = queue.key === "return" ? "return-requests" : "part-requests";
  const requestFilters = `kind=${queue.key === "return" ? "return" : "issue"}&status=OPEN`;
  const openQueue = group.key === "parts"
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
  const endpoint = group.key === "parts" ? kind : group.key === "support" ? "warehouse-support-documents" : "stocks";
  const list = useWorkspaceData<Page<Request | SupportDocument | Stock>>(
    "inventory", warehouse ? `/${endpoint}?${listParams}` : null, revision,
  );
  const columns = group.key === "parts"
    ? ["Mã phiếu", "Lệnh công việc", "Lý do", "Thao tác"]
    : group.key === "support"
      ? ["Mã phiếu", "Kho hỗ trợ", "Kho nhận", "Số dòng phụ tùng", "Thao tác"]
      : isQuarantine
        ? ["Phụ tùng", "Số lượng cách ly", "Có thể cấp", "Thao tác"]
        : ["Phụ tùng", "Có thể cấp", "Tồn tối thiểu", "Thao tác"];
  const rows = list.data?.items.map((item): QueueRow => {
    if ("requestNo" in item) return {
      id: item.id, title: item.requestNo, cells: [item.workOrderNo || "—", item.reason],
      action: {
        to: `${requestsPath}/${kind}/${encodeURIComponent(item.id)}?${requestFilters}`,
        label: "Xử lý phiếu", state: { inventoryDeskPage: page },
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
    setParams({ tab: group.key, queue: nextQueue, ...(nextPage > 1 ? { page: String(nextPage) } : {}) });
  }
  return (
    <div className="ws-page service-desk">
      <header className="page-title-header">
        <div>
          <PageTitle title="Bàn làm việc" />
          {warehouse && <p className="service-desk-warehouse">{warehouse.name} · {warehouse.code}</p>}
        </div>
        {warehouse&&<Link className="ws-button ws-button--secondary" to={warehousePath+"?tab=restock"}>
          Đề xuất bổ sung phụ tùng
          {activeRestocks.data?.length ? ` · ${activeRestocks.data.filter(r=>r.status==="RETURNED").length} cần sửa · ${activeRestocks.data.filter(r=>r.status==="WAITING").length} chờ hàng` : ""}
        </Link>}
      </header>
      <DataState {...warehouses} retry={refresh}>
        {warehouses.data && !warehouse && (
          <ServiceCard title="Kho được phân công">
            <EmptyState title="Chưa có kho được phân công" description="Liên hệ quản trị viên doanh nghiệp để được phân công kho." />
          </ServiceCard>
        )}
        {warehouse && (
          <>
            <DeskNavigation metrics={metrics} active={group.key} />
            {desk.error && <DataState {...desk} retry={refresh}>{null}</DataState>}
            <ServiceCard title={group.label} flushBody actions={
              <Link className="ws-text-link" to={openQueue}>
                {group.key === "parts" ? "Xem tất cả" : group.key === "support" ? "Mở phiếu hỗ trợ" : "Mở chi tiết kho"}
                <ArrowRight size={14} aria-hidden="true" />
              </Link>
            }>
              <div className="service-desk-filter">
                <label>
                  Nhóm công việc
                  <select value={queue.key} onChange={(event) => openSelection(event.target.value, 1)}>
                    {group.queues.map((item) => (
                      <option key={item.key} value={item.key}>
                        {item.label}{counts && !desk.error ? ` (${counts[item.count]})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {queue.key==="low"&&selection.length>0&&<div className="service-desk-filter">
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
                              <td>{queue.key==="low"&&row.stock&&<input type="checkbox" aria-label={"Đề xuất "+row.title}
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
          </>
        )}
      </DataState>
    </div>
  );
}
