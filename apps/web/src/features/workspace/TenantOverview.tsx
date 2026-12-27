import { maintenanceLabel } from "../equipment/maintenance-label";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { TenantActivity, type ActivityData } from "./TenantActivity";
import { useBranches } from "../reports/useBranches";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Wrench,
  CalendarClock,
  Package,
  RefreshCw,
} from "lucide-react";
import { useDirectory } from "../../routes/registration-data";
import { PageTitle } from "../../components/PageTitle";
import type { Page } from "../../types/domain";
import "./tenant-overview.css";

type Case = {
  id: string;
  title: string;
  requestNo?: string;
  workOrderNo?: string;
  branchId?: string | null;
  createdAt?: string;
  updatedAt?: string;
};
type Task = {
  id: string;
  equipmentId: string | null;
  instructionTitle?: string;
  scheduledDate: string;
  status: string;
  workOrderId?: string | null;
};
type Maintenance = { overdueOpenTaskCount: number; attentionPreview: Task[] };

type Restock = {
  code: string;
  warehouseId: string;
  warehouse: { name: string; branchId: string };
};
const openRequests =
  "NEW,REVIEWING,AWAITING_INFO,AWAITING_CUSTOMER_APPROVAL,ACCEPTED,PROCESSING,COST_REJECTED";
const openOrders = "CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD";
function today() {
  return new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
}
function age(value?: string) {
  if (!value) return "Mở hồ sơ để xem tiến độ";
  const hours = Math.max(
    0,
    Math.floor((Date.now() - Date.parse(value)) / 3600000),
  );
  return hours < 24
    ? `Đã mở ${hours} giờ`
    : `Đã mở ${Math.floor(hours / 24)} ngày`;
}
function count(value?: number) {
  return value == null ? "—" : value.toLocaleString("vi-VN");
}

export default function TenantOverview() {
  const [revision, refresh] = useState(0);
  const [params, setParams] = useSearchParams();
  const branch = params.get("branchId") ?? "";
  const months = ["1", "3", "6", "12"].includes(params.get("months") ?? "")
    ? params.get("months")!
    : "1";
  function setFilter(key: string, value: string) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  }
  const branches = useBranches(true, revision);
  const scope = branch ? "&branchId=" + encodeURIComponent(branch) : "";
  const requests = useDirectory<Page<Case>>(
    "requestsLive",
    "/service-requests?pageSize=1&status=" + openRequests + scope,
    revision,
  );
  const orders = useDirectory<Page<Case>>(
    "workorders",
    "/work-orders?pageSize=1&status=" + openOrders + scope,
    revision,
  );
  const maintenance = useDirectory<Maintenance>(
    "maintenance",
    "/maintenance-summary" + (branch ? "?branchId=" + branch : ""),
    revision,
  );
  const stock = useDirectory<Page<unknown>>(
    "inventory",
    "/stocks?lowStock=true&pageSize=1" + scope,
    revision,
  );
  const unresolved = useDirectory<Page<Case>>(
    "requestsLive",
    "/service-requests?pageSize=5&sort=createdAt&followUp=UNRESOLVED" + scope,
    revision,
  );
  const partial = useDirectory<Page<Case>>(
    "requestsLive",
    "/service-requests?pageSize=5&sort=createdAt&followUp=PARTIALLY_RESOLVED" +
      scope,
    revision,
  );
  const held = useDirectory<Page<Case>>(
    "workorders",
    "/work-orders?pageSize=5&sort=createdAt&status=ON_HOLD" + scope,
    revision,
  );
  const unallocated = useDirectory<Page<Case>>(
    "requestsLive",
    "/service-requests?unallocated=true&pageSize=1&status=" + openRequests,
    revision,
  );
  const unallocatedOrders = useDirectory<Page<Case>>(
    "workorders",
    "/work-orders?unallocated=true&pageSize=1&status=" + openOrders,
    revision,
  );
  const restocks = useDirectory<Restock[]>(
    "inventory",
    "/restocks/pending",
    revision,
  );
  const end = today();
  // Date construction uses UTC to avoid dependence on the browser's local timezone.
  const year = Number(end.slice(0, 4)),
    month = Number(end.slice(5, 7));
  const first = new Date(Date.UTC(year, month - Number(months), 1));
  const from = first.toISOString().slice(0, 10);
  const range = new URLSearchParams({
    from: from + "T00:00:00+07:00",
    to: new Date(Date.parse(end + "T00:00:00+07:00") + 86400000).toISOString(),
    ...(branch ? { branchId: branch } : {}),
  });
  const analytics = useDirectory<ActivityData>(
    "workorders",
    "/reports/work-orders/summary?" + range,
    revision,
  );
  const reportLink =
    "/app/reports?" +
    new URLSearchParams({
      from,
      to: end,
      ...(branch ? { branchId: branch } : {}),
    });
  const metrics = [
    {
      label: "Yêu cầu đang mở",
      value: requests.value?.total,
      state: requests,
      icon: ClipboardList,
      to:
        "/app/service-requests?" +
        new URLSearchParams({
          status: openRequests,
          ...(branch ? { branchId: branch } : {}),
        }),
    },
    {
      label: "Công việc chưa hoàn tất",
      value: orders.value?.total,
      state: orders,
      icon: Wrench,
      to:
        "/app/work-orders?" +
        new URLSearchParams({
          status: openOrders,
          ...(branch ? { branchId: branch } : {}),
        }),
    },
    {
      label: "Bảo trì quá hạn",
      value: maintenance.value?.overdueOpenTaskCount,
      state: maintenance,
      icon: CalendarClock,
      to: "/app/organization/attention?kind=maintenance" + scope,
    },
    {
      label: "Dòng tồn dưới định mức",
      value: stock.value?.total,
      state: stock,
      icon: Package,
      to: "/app/organization/attention?kind=stock" + scope,
    },
  ];
  const attention = [
    ...(unresolved.value?.items ?? []).map((x) => ({
      id: "r" + x.id,
      title: x.title,
      code: x.requestNo,
      reason: "Chưa khắc phục được sự cố",
      age: age(x.createdAt),
      to: "/app/service-requests/" + x.id,
      date: x.createdAt ?? "",
    })),
    ...(partial.value?.items ?? []).map((x) => ({
      id: "p" + x.id,
      title: x.title,
      code: x.requestNo,
      reason: "Cần xử lý phần còn lại",
      age: age(x.createdAt),
      to: "/app/service-requests/" + x.id,
      date: x.createdAt ?? "",
    })),
    ...(held.value?.items ?? []).map((x) => ({
      id: "w" + x.id,
      title: x.title,
      code: x.workOrderNo,
      reason: "Công việc đang tạm dừng",
      age: age(x.createdAt),
      to: "/app/work-orders/" + x.id,
      date: x.createdAt ?? "",
    })),
    ...(maintenance.value?.attentionPreview ?? [])
      .filter(
        (x) =>
          x.scheduledDate < end &&
          ["PENDING", "FAILED", "WORK_ORDER_CREATED"].includes(x.status),
      )
      .map((x) => ({
        id: "m" + x.id,
        title: maintenanceLabel(x.instructionTitle || "Bảo trì chưa hoàn thành"),
        code: "",
        reason: "Đã đến hạn " + x.scheduledDate.split("-").reverse().join("/"),
        age: "Cần quản lý dịch vụ kiểm tra",
        to: x.workOrderId
          ? "/app/work-orders/" + x.workOrderId
          : x.equipmentId
            ? "/app/equipment/" + x.equipmentId + "/maintenance-tasks"
            : "/app/maintenance",
        date: x.scheduledDate,
      })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  const attentionStates = [unresolved, partial, held, maintenance];
  const queues = [
    {
      key: "request",
      label: "Yêu cầu chưa có chi nhánh",
      count: unallocated.value?.total,
      state: unallocated,
      to: "/app/organization/service-branches",
    },
    {
      key: "order",
      label: "Lệnh chưa có chi nhánh",
      count: unallocatedOrders.value?.total,
      state: unallocatedOrders,
      to: "/app/organization/service-branches?queue=orders",
    },
    {
      key: "restock",
      label: "Đề xuất kho chờ duyệt",
      count: restocks.value?.length,
      state: restocks,
      to: restocks.value?.length
        ? "/app/inventory/warehouses/" +
          restocks.value[0].warehouseId +
          "?tab=restock"
        : "/app/inventory/warehouses",
    },
  ];
  const activeQueues = queues.filter(
    (q) => q.state.loading || q.state.error || (q.count ?? 0) > 0,
  );
  const loading = metrics.some((m) => m.state.loading) || analytics.loading;
  return (
    <div className="tenant-home">
      <header className="tenant-home-header">
        <div>
          <PageTitle title="Tổng quan doanh nghiệp" />
          <p>Tình hình dịch vụ và những việc cần quan tâm.</p>
        </div>
        <div className="tenant-home-controls">
          <label>
            <span>Phạm vi dịch vụ</span>
            <select
              value={branch}
              disabled={branches.loading || !!branches.error}
              onChange={(e) => setFilter("branchId", e.target.value)}
            >
              <option value="">Toàn doanh nghiệp</option>
              {branches.items.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="ws-button ws-button--secondary"
            disabled={loading}
            onClick={() => refresh((v) => v + 1)}
          >
            <RefreshCw
              size={16}
              className={loading ? "tenant-home-spin" : undefined}
            />
            Làm mới
          </button>
        </div>
      </header>
      {branches.error && (
        <p className="tenant-home-error" role="alert">
          Chưa tải được danh sách chi nhánh. Hãy làm mới để thử lại.
        </p>
      )}
      <section className="tenant-home-metrics" aria-label="Tình hình hiện tại">
        {metrics.map(({ label, value, state, icon: Icon, to }) => (
          <Link className="tenant-home-metric" key={label} to={to}>
            <span>
              <Icon size={18} />
              {label}
            </span>
            <strong>
              {state.loading ? "…" : state.error ? "—" : count(value)}
            </strong>
            <small>
              {state.error ? "Chưa tải được dữ liệu" : "Xem danh sách"}
              <ArrowRight size={14} />
            </small>
          </Link>
        ))}
      </section>
      <div className="tenant-home-work">
        <section className="tenant-home-panel" aria-label="Dịch vụ cần chú ý">
          <header>
            <h2>Dịch vụ cần chú ý</h2>
          </header>
          {attentionStates.some((x) => x.error) && (
            <p className="tenant-home-error" role="alert">
              Một phần dữ liệu chưa tải được. Dùng nút Làm mới để thử lại.
            </p>
          )}
          {attention.length ? (
            <ul className="tenant-home-attention">
              {attention.map((x) => (
                <li key={x.id}>
                  <div>
                    <Link to={x.to}>{x.title}</Link>
                    <p>
                      {x.code && <span>{x.code} · </span>}
                      {x.reason}
                    </p>
                    <small>{x.age}</small>
                  </div>
                  <Link
                    className="tenant-home-open"
                    to={x.to}
                    aria-label={"Xem hồ sơ " + x.title}
                  >
                    <ArrowRight size={18} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="tenant-home-empty">
              <CheckCircle2 size={25} />
              <p>
                {attentionStates.some((x) => x.loading)
                  ? "Đang kiểm tra công việc…"
                  : attentionStates.some((x) => x.error)
                    ? "Chưa đủ dữ liệu để tổng hợp."
                    : "Chưa có dịch vụ cần chú ý."}
              </p>
            </div>
          )}
        </section>
        <section className="tenant-home-panel" aria-label="Cần bạn xử lý">
          <header>
            <h2>Cần bạn xử lý</h2>
            <span className="tenant-home-scope">Toàn doanh nghiệp</span>
          </header>
          {activeQueues.length ? (
            <ul className="tenant-home-decisions">
              {activeQueues.map((q) => (
                <li key={q.key}>
                  <Link to={q.to}>
                    <span>{q.label}</span>
                    <strong>
                      {q.state.loading
                        ? "…"
                        : q.state.error
                          ? "—"
                          : count(q.count)}
                    </strong>
                    <ArrowRight size={16} />
                  </Link>
                  {q.state.error && (
                    <small role="alert">Chưa tải được hàng chờ.</small>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <div className="tenant-home-empty">
              <CheckCircle2 size={25} />
              <p>Không có việc đang chờ bạn xử lý.</p>
            </div>
          )}
          <footer>
            <Link to="/app/organization/users">Quản lý nhân viên</Link>
            <Link to="/app/organization/branches">Quản lý chi nhánh</Link>
          </footer>
        </section>
      </div>
      <TenantActivity
        key={branch}
        branches={branches.items}
        branch={branch}
        data={analytics.value}
        loading={analytics.loading || branches.loading}
        error={analytics.error}
        from={from}
        to={end}
        months={months}
        onPeriod={(v) => setFilter("months", v)}
        reportLink={reportLink}
      />
    </div>
  );
}
