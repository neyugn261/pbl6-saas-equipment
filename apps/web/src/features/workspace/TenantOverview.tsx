import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight, Building2, ChevronRight, Mail, History, MapPin,
  Inbox, Layers, Package, RefreshCw, Users,
} from "lucide-react";
import { useDirectory } from "../../routes/registration-data";
import { PageTitle } from "../../components/PageTitle";
import { StaffInvitationDialog } from "../../routes/StaffInvitations";
import { InvitationState, type TenantAdmin } from "../../routes/TenantProvisioning";
import { TenantSubscriptionDesk } from "../platform/SubscriptionUpgrade";
import type { Page } from "../../types/domain";
import { Badge } from "./WorkspaceUI";
import "./customer-dashboard.css";

type Restock = {
  code: string;
  warehouseId: string;
  warehouse: { name: string };
};
const pageSize = 5;
const groups = ["invitations", "restock"];
const invitationFilters = [
  ["", "Tất cả trạng thái"],
  ["VALID", "Còn hiệu lực"],
  ["EXPIRED", "Hết hiệu lực"],
  ["FAILED", "Gửi email lỗi"],
] as const;
const invitationPath = "/users/staff-invitations?status=INVITED&";
const links = [
  [Building2, "Thông tin doanh nghiệp", "/app/organization/company"],
  [MapPin, "Cơ sở", "/app/organization/branches"],
  [Users, "Nhân sự", "/app/organization/users"],
  [History, "Nhật ký hoạt động", "/app/organization/activity"],
  [Layers, "Gói thuê bao", "/app/subscription"],
] as const;

export default function TenantOverview() {
  const [revision, refresh] = useState(0);
  const [selected, select] = useState<TenantAdmin | null>(null);
  const [message, setMessage] = useState("");
  const reload = () => refresh(v => v + 1);
  const [params, setParams] = useSearchParams();
  const isRestock = params.get("queue") === "restock";
  const index = isRestock ? 1 : 0;
  const requestedPage = Number(params.get("page"));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const filter = isRestock ? "" : invitationFilters.find(([key]) => key === params.get("invitation"))?.[0] ?? "";
  const paging = isRestock ? "pageSize=1" : `pageSize=${pageSize}&page=${page}`;
  function go(i: number, next = 1, status: "" | "VALID" | "EXPIRED" | "FAILED" = filter as "" | "VALID" | "EXPIRED" | "FAILED") {
    setMessage("");
    setParams({
      queue: groups[i],
      ...(i === 0 && status ? { invitation: status } : {}),
      ...(next > 1 ? { page: String(next) } : {}),
    });
  }
  const invitations = useDirectory<Page<TenantAdmin>>(
    "identity", invitationPath + paging + (filter ? "&invitation=" + filter : ""), revision,
  );
  const unfiltered = useDirectory<Page<TenantAdmin>>(
    "identity", filter ? invitationPath + "pageSize=1" : null, revision,
  );
  const allInvitations = filter ? unfiltered : invitations;
  const restocks = useDirectory<Restock[]>("inventory", "/restocks/pending", revision);
  const metrics = [
    {
      label: "Lời mời chưa kích hoạt", icon: Mail,
      hint: "Kiểm tra lời mời hết hạn, gửi lại hoặc thu hồi khi cần.",
      state: allInvitations, value: allInvitations.value?.total,
    },
    {
      label: "Đề xuất kho chờ duyệt", icon: Package,
      hint: "Mở kho để xem và duyệt từng đề xuất bổ sung phụ tùng.",
      state: restocks, value: restocks.value?.length,
    },
  ];
  const active = metrics[index];
  const list = isRestock ? restocks : invitations;
  const stockRows = restocks.value?.slice((page - 1) * pageSize, page * pageSize);
  const rowCount = isRestock ? stockRows?.length : invitations.value?.items.length;
  const total = isRestock ? restocks.value?.length : invitations.value?.total;
  const pages = Math.ceil((total ?? 0) / pageSize);
  return (
    <section className="customer-desk">
      <header>
        <div>
          <PageTitle title="Bàn làm việc" />
          <p>Quản lý doanh nghiệp · Toàn doanh nghiệp</p>
        </div>
        <button className="ws-button ws-button--secondary" onClick={reload}>
          <RefreshCw size={16} /> Làm mới
        </button>
      </header>
      <TenantSubscriptionDesk key={revision} revision={revision} retry={reload} />
      {selected && <StaffInvitationDialog
        account={selected}
        close={() => select(null)}
        done={action => {
          select(null);
          if (page > 1 && rowCount === 1 && (action === "revoked" || filter === "EXPIRED" || filter === "FAILED"))
            go(0, page - 1);
          setMessage(action === "revoked"
            ? "Đã thu hồi lời mời của " + selected.fullName + "."
            : "Đã xếp hàng gửi lời mời mới đến " + selected.email + ".");
          reload();
        }}
      />}
      <div className="cd-queues cd-queues--pair" role="group" aria-label="Chọn nhóm công việc">
        {metrics.map(({ label, value, state, icon: Icon, hint }, i) => (
          <button type="button" key={label} title={hint} aria-pressed={index === i}
            aria-controls="tenant-list" onClick={() => go(i)}>
            <Icon size={19} />
            <span>{label}</span>
            <strong>{state.loading ? "…" : state.error ? "Lỗi tải" : value?.toLocaleString("vi-VN") ?? "…"}</strong>
          </button>
        ))}
      </div>
      <div className="cd-body">
        <section className="cd-panel" id="tenant-list" aria-busy={list.loading}>
          <header className="cd-list-header">
            <div><h2>{active.label}</h2><p>{active.hint}</p></div>
            {isRestock ? (
              <Link to="/app/inventory/warehouses">Danh sách kho <ArrowRight size={15} /></Link>
            ) : (
              <select className="cd-request-status" aria-label="Trạng thái lời mời"
                value={filter} onChange={event => go(0, 1, event.target.value as "" | "VALID" | "EXPIRED" | "FAILED")}>
                {invitationFilters.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            )}
          </header>
          {message && !isRestock && <div className="cd-feedback" role="status">{message}</div>}
          {list.loading && <p role="status">Đang tải danh sách…</p>}
          {list.error && <p role="alert">Không tải được danh sách. <button onClick={reload}>Thử lại</button></p>}
          {rowCount === 0 && <div className="cd-empty">
            <Inbox size={32} />
            <p>{page > 1 ? "Trang này không còn dữ liệu." : filter ? "Không có lời mời ở trạng thái này." : "Chưa có hồ sơ trong nhóm này."}</p>
            {page > 1 && <button onClick={() => go(index)}>Về trang đầu</button>}
          </div>}
          {isRestock ? stockRows?.map(item => (
            <Link className="cd-row" key={item.warehouseId + item.code}
              to={"/app/inventory/warehouses/" + item.warehouseId + "?tab=restock"}>
              <div><small>{item.code}</small><strong>{item.warehouse.name}</strong></div>
              <Badge status="PENDING" label="Chờ duyệt" /><ChevronRight size={17} />
            </Link>
          )) : invitations.value?.items.map(account => (
            <button type="button" className="cd-row" key={account.id}
              aria-haspopup="dialog" onClick={() => select(account)}>
              <span><small>{account.email}</small><strong>{account.fullName}</strong></span>
              <InvitationState account={account} /><ChevronRight size={17} />
            </button>
          ))}
          {pages > 1 && page <= pages && <footer>
            <button disabled={page === 1} onClick={() => go(index, page - 1)}>Trước</button>
            Trang {page} / {pages}
            <button disabled={page === pages} onClick={() => go(index, page + 1)}>Sau</button>
          </footer>}
        </section>
        <aside className="cd-panel">
          <h2>Truy cập nhanh</h2>
          {links.map(([Icon, label, to]) => (
            <Link key={to} to={to}><Icon size={17} />{label}<ArrowRight size={15} /></Link>
          ))}
        </aside>
      </div>
    </section>
  );
}
