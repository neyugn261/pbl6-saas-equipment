import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, RefreshCw } from "lucide-react";
import { PageTitle } from "../../components/PageTitle";
import { StatusBadge } from "../../components/Badges";
import { useSession } from "../../auth/session";
import type { Page } from "../../types/domain";
import { DirectoryPagination } from "../../routes/registration-shared";
import { DemoPackageButton } from "../../routes/DemoPackageButton";
import { ServiceCard } from "./ServiceDetailUI";
import { DeskNavigation, DeskRow, type DeskMetric } from "./DeskNavigation";
import { DeskQueue } from "./DeskQueue";
import TableToolbar from "./TableToolbar";
import { DataState, RelatedName } from "./WorkspaceUI";
import {
  asRow,
  formatDate,
  useWorkspaceData,
  value,
  statusNames,
  type Row,
} from "./workspace-data";
import type { PlanningQueueResponse } from "./MaintenancePlanningPanel";
import { activeVisits, todayVN } from "./service-request/dispatch-calendar";
import "./service-desk.css";

type SetupModel = {
  id: string;
  name: string;
  modelCode: string;
  manufacturer: string;
  category: string | null;
  equipmentCount: number;
};
const tabs = [
  { key: "model-setup", label: "Model cần gói bảo trì" },
  { key: "services", label: "Dịch vụ cần xử lý" },
  { key: "coordination", label: "Kiểm tra điều phối" },
  { key: "maintenance-due", label: "Đến hạn bảo trì" },
  { key: "planning", label: "Lô cần hoàn tất lịch" },
] as const;
const serviceQueues = [
  {
    key: "review",
    label: "Yêu cầu cần tiếp nhận",
    area: "requestsLive",
    path: "/service-requests",
    status: "NEW,REVIEWING,COST_REJECTED",
    to: "/app/service-requests",
  },
  {
    key: "accepted",
    label: "Đã tiếp nhận — kiểm tra điều phối",
    area: "requestsLive",
    path: "/service-requests",
    status: "ACCEPTED",
    to: "/app/service-requests",
  },
  {
    key: "dispatch",
    label: "Lệnh chờ phân công",
    area: "workorders",
    path: "/work-orders",
    status: "CREATED",
    to: "/app/work-orders",
  },
  {
    key: "hold",
    label: "Công việc tạm dừng",
    area: "workorders",
    path: "/work-orders",
    status: "ON_HOLD",
    to: "/app/work-orders",
  },
  {
    key: "results",
    label: "Kết quả chờ xác nhận",
    area: "requestsLive",
    path: "/service-requests",
    status: "RESOLVED",
    to: "/app/service-requests",
  },
] as const;

type ServiceQueueConfig = (typeof serviceQueues)[number];
type ServiceQueueKey = ServiceQueueConfig["key"];
const [reviewQueue, acceptedQueue, dispatchQueue, holdQueue, resultsQueue] = serviceQueues;

function useServiceQueueTotal(queue: ServiceQueueConfig, revision: number, branchId?: string) {
  const params = new URLSearchParams({ status: queue.status, page: "1", pageSize: "1" });
  return useWorkspaceData<Page<Row>>(
    queue.area,
    `${queue.path}?${params}` + (branchId ? "&branchId=" + encodeURIComponent(branchId) : ""),
    revision,
  );
}

type ServiceQueueTotals = Record<ServiceQueueKey, ReturnType<typeof useServiceQueueTotal>>;

function ServiceQueue({
  branchId,
  coordination,
  revision,
  refresh,
  totals,
}: {
  branchId?: string;
  coordination: boolean;
  revision: number;
  refresh: () => void;
  totals: ServiceQueueTotals;
}) {
  const scope = branchId ? "&branchId=" + encodeURIComponent(branchId) : "";
  const queues = serviceQueues.filter(q => coordination === (q.key === "accepted"));
  const [selected, select] = useState(coordination ? "accepted" : "review"),
    [page, setPage] = useState(1);
  const queue =
    queues.find((item) => item.key === selected) ?? queues[0];
  const params = new URLSearchParams({
    status: queue.status,
    page: String(page),
    pageSize: "20",
    sort: "createdAt",
  });
  const state = useWorkspaceData<Page<Row>>(
    queue.area,
    `${queue.path}?${params}${scope}`,
    revision,
  );
  return (
    <ServiceCard
      title={coordination ? "Yêu cầu đã tiếp nhận" : "Dịch vụ cần xử lý"}
      flushBody
      actions={
        <Link
          className="ws-text-link"
          to={`${queue.to}?status=${queue.status}${scope}`}
        >
          Xem tất cả <ArrowRight size={14} />
        </Link>
      }
    >
      {!coordination && <div className="service-desk-filter">
        <label>
          Nhóm công việc
          <select
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              setPage(1);
            }}
          >
            {queues.map((item) => {
              const total = totals[item.key];
              const currentTotal = item.key === queue.key ? state.data?.total : undefined;
              const count = currentTotal ?? (total.loading ? "…" : total.data?.total ?? "—");
              return (
                <option key={item.key} value={item.key}>
                  {`${item.label} (${count})`}
                </option>
              );
            })}
          </select>
        </label>
      </div>}
      <DataState {...state} retry={refresh}>
        {state.data && (
          <>
            <section aria-label={queue.label}>
              {state.data.items.map(row => (
                <DeskRow key={String(row.id)}
                  action={{to: `${queue.to}/${row.id}`, state: {returnTo: (coordination ? "/app/dashboard?tab=coordination" : "/app/dashboard?tab=services") + scope}}}
                  code={value(row.requestNo ?? row.workOrderNo, "Mở hồ sơ")}
                  title={value(row.title ?? row.description, "Xem nội dung trong hồ sơ")}
                  status={<StatusBadge status={String(row.status)} label={statusNames[String(row.status)]}/>}/>
              ))}
              {!state.data.items.length && <p className="desk-empty">Không có hồ sơ trong nhóm này.</p>}
            </section>
            <DirectoryPagination
              page={page}
              total={state.data.total}
              label="hồ sơ"
              onChange={setPage}
            />
          </>
        )}
      </DataState>
    </ServiceCard>
  );
}

const dueStatuses = [
  ["", "Tất cả lệnh chưa hoàn tất"],
  ["CREATED", "Chờ phân công"],
  ["ASSIGNED", "Chờ nhận việc"],
  ["ACCEPTED", "Đã nhận việc"],
  ["TRAVELLING", "Đang di chuyển"],
  ["IN_PROGRESS", "Đang thực hiện"],
  ["ON_HOLD", "Tạm dừng"],
];

function dueQuery(day: string, branchId?: string, status = "") {
  return new URLSearchParams({
    type: "MAINTENANCE",
    status: status || "CREATED," + activeVisits,
    scheduledTo: day + "T23:59:59.999+07:00",
    sort: "scheduledStart",
    ...(branchId ? { branchId } : {}),
  });
}

function MaintenanceDueQueue({ day, branchId, revision, refresh }: {
  day: string;
  branchId?: string;
  revision: number;
  refresh: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const status = dueStatuses.find(([key]) => key === params.get("dueStatus"))?.[0] ?? "";
  const page = Math.max(1, Number.parseInt(params.get("page") ?? "", 10) || 1);
  const query = dueQuery(day, branchId, status);
  const state = useWorkspaceData<Page<Row>>(
    "workorders", "/work-orders?" + query + "&page=" + page + "&pageSize=20", revision,
  );
  const deskParams = (filter: string, nextPage: number) => new URLSearchParams({
    tab: "maintenance-due",
    ...(branchId ? { branchId } : {}),
    ...(filter ? { dueStatus: filter } : {}),
    ...(nextPage > 1 ? { page: String(nextPage) } : {}),
  });
  const returnTo = "/app/dashboard?" + deskParams(status, page);
  return (
    <ServiceCard title="Đến hạn bảo trì" flushBody actions={
      <Link className="ws-text-link" to={"/app/work-orders?view=list&" + query}>
        Xem tất cả <ArrowRight size={14} />
      </Link>
    }>
      <div className="service-desk-filter">
        <label>Trạng thái
          <select value={status} onChange={e => setParams(deskParams(e.target.value, 1))}>
            {dueStatuses.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
      </div>
      <DataState {...state} retry={refresh}>
        {state.data && (
          <DeskQueue
            label="Lệnh bảo trì đến hạn và quá hạn"
            items={state.data.items}
            empty={status ? "Không có lệnh bảo trì ở trạng thái này." : "Không có lệnh bảo trì đến hạn hoặc quá hạn."}
            renderRow={row => {
              const waiting = row.status === "CREATED";
              const technician = asRow(row.currentAssignment).technicianEmployeeCode;
              return (
                <DeskRow key={String(row.id)}
                  code={value(row.workOrderNo)}
                  title={value(row.title, "Bảo trì định kỳ")}
                  detail={["Lịch " + formatDate(row.scheduledStart, !!row.scheduledEnd),
                    technician ? "KTV " + value(technician) : null,
                    waiting && !branchId ? "Phân công kỹ thuật viên" : null,
                  ].filter(Boolean).join(" · ")}
                  status={<StatusBadge status={String(row.status)} label={statusNames[String(row.status)]}/>}
                  action={{ to: "/app/work-orders/" + row.id, state: { returnTo } }}
                />
              );
            }}
            footer={<DirectoryPagination page={page} total={state.data.total} label="lệnh" onChange={p => setParams(deskParams(status, p))} />}
          />
        )}
      </DataState>
    </ServiceCard>
  );
}

export function ModelSetupQueue({
  revision,
  refresh,
}: {
  revision: number;
  refresh: () => void;
}) {
  const { profile } = useSession();
  const canCreate = !!profile?.roles.includes("SERVICE_MANAGER");
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1);
  const query = new URLSearchParams({ q, page: String(page), pageSize: "20" });
  const state = useWorkspaceData<Page<SetupModel>>(
    "assetM2",
    `/service-catalogue/setup-queue?${query}`,
    revision,
  );
  return (
    <ServiceCard
      title="Model cần gói bảo trì"
      flushBody
      actions={
        <div className="sd-header-actions">
          {import.meta.env.DEV && canCreate && (
            <DemoPackageButton onCreated={() => {
              setPage(1);
              refresh();
            }} />
          )}
          <Link className="ws-text-link" to="/app/service-catalogue?view=models">
            Tất cả model <ArrowRight size={14} />
          </Link>
        </div>
      }
    >
      <TableToolbar
        query={q}
        onQuery={(text) => {
          setQ(text);
          setPage(1);
        }}
        onReset={() => {
          setQ("");
          setPage(1);
        }}
        placeholder="Tìm tên model, mã model hoặc hãng…"
      />
      <DataState {...state} retry={refresh}>
        {state.data && (
          <DeskQueue
            key={`${q}:${page}`}
            items={state.data.items}
            label="Model chưa có gói bảo trì"
            empty={q ? "Không có model phù hợp với từ khóa." : "Không còn model cần bổ sung gói bảo trì."}
            renderRow={row => (
              <DeskRow key={row.id} code={row.modelCode} title={row.name}
                detail={`${row.manufacturer} · ${row.category || "Chưa phân loại"} · ${row.equipmentCount} thiết bị`}
                actionLabel={canCreate ? "Cấu hình gói bảo trì" : "Xem model"}
                action={{to: `/app/service-catalogue?view=models&modelId=${encodeURIComponent(row.id)}&from=desk`}}/>
            )}
            footer={<DirectoryPagination page={page} total={state.data.total} label="model" onChange={setPage} />}
          />
        )}
      </DataState>
    </ServiceCard>
  );
}

export default function ServiceManagerDashboard({branchId}: {branchId?: string} = {}) {
  const scope = branchId ? "&branchId=" + encodeURIComponent(branchId) : "";
  const filter = scope.replace("&", "?");
  const [params] = useSearchParams();
  const tab =
    tabs.find((item) => item.key === params.get("tab"))?.key ?? "services";
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision((v) => v + 1);
  const modelQueue = useWorkspaceData<Page<SetupModel>>(
    "assetM2",
    "/service-catalogue/setup-queue?page=1&pageSize=1",
    revision,
  );
  const totals: ServiceQueueTotals = {
    review: useServiceQueueTotal(reviewQueue, revision, branchId),
    accepted: useServiceQueueTotal(acceptedQueue, revision, branchId),
    dispatch: useServiceQueueTotal(dispatchQueue, revision, branchId),
    hold: useServiceQueueTotal(holdQueue, revision, branchId),
    results: useServiceQueueTotal(resultsQueue, revision, branchId),
  };
  const planning = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    "/planning-queue?planningState=WAITING_PLANNING&page=1&pageSize=5" + scope,
    revision,
  );
  const day = todayVN();
  const due = useWorkspaceData<Page<Row>>(
    "workorders", "/work-orders?" + dueQuery(day, branchId) + "&page=1&pageSize=1", revision,
  );
  const accepted = totals.accepted;
  // An accepted request may already have an order while the request status is syncing.
  const serviceStates = [totals.review, totals.dispatch, totals.hold, totals.results];
  const metrics: DeskMetric[] = [
    {
      key: "model-setup",
      label: branchId ? "Model cần gói bảo trì · Toàn doanh nghiệp" : "Model cần gói bảo trì",
      unit: "model",
      state: modelQueue,
      count: modelQueue.data?.total,
      to: "/dashboard?tab=model-setup" + scope,
    },
    {
      key: "services",
      label: "Dịch vụ cần xử lý",
      unit: "hồ sơ",
      state: {
        loading: serviceStates.some((state) => state.loading),
        error: serviceStates.find((state) => state.error)?.error,
      },
      count: serviceStates.every((state) => state.data)
        ? serviceStates.reduce((total, state) => total + state.data!.total, 0)
        : undefined,
      to: "/dashboard?tab=services" + scope,
    },
    {
      key: "coordination", label: "Kiểm tra điều phối", hint: "Yêu cầu đã tiếp nhận", unit: "yêu cầu",
      state: accepted, count: accepted.data?.total, to: "/dashboard?tab=coordination" + scope,
    },
    {
      key: "maintenance-due",
      label: "Đến hạn bảo trì",
      unit: "lệnh",
      hint: branchId ? "Xem tiến độ" : "Phân công và theo dõi",
      state: due,
      count: due.data?.total,
      to: "/dashboard?tab=maintenance-due" + scope,
    },
    {
      key: "planning",
      label: "Lô cần hoàn tất lịch",
      unit: "lô",
      state: planning,
      count: planning.data?.groupTotal,
      to: "/dashboard?tab=planning" + scope,
    },
  ];
  return (
    <div className="ws-page service-desk">
      <header className="page-title-header">
        <div><PageTitle title="Bàn làm việc" /><p>Quản lý dịch vụ · Tiếp nhận yêu cầu và lập lịch bảo trì</p></div>
        <div className="desk-actions">
          <button type="button" className="ws-button ws-button--secondary" onClick={refresh}><RefreshCw size={16}/>Làm mới</button>
        </div>
      </header>
      {/* The maintenance view also includes orders in the general dispatch and hold queues. */}
      <DeskNavigation showDistribution={false} metrics={metrics} active={tab} links={[[ "Quản lý dịch vụ", "/app/service-requests" + filter ],["Kế hoạch bảo trì","/app/maintenance" + filter]]} >
      {tab === "model-setup" && (
        <ModelSetupQueue revision={revision} refresh={refresh} />
      )}
      {(tab === "services" || tab === "coordination") && (
        <ServiceQueue branchId={branchId} key={tab} coordination={tab==="coordination"} revision={revision} refresh={refresh} totals={totals} />
      )}
      {tab === "maintenance-due" && (
        <MaintenanceDueQueue day={day} branchId={branchId} revision={revision} refresh={refresh} />
      )}
      {tab === "planning" && (
        <ServiceCard
          title="Lô cần hoàn tất lịch bảo trì"
          flushBody
          actions={
            <Link
              className="ws-text-link"
              to={"/app/maintenance?tab=planning&planningState=WAITING_PLANNING" + scope}
            >
              Xem tất cả <ArrowRight size={14} />
            </Link>
          }
        >
          <DataState {...planning} retry={refresh}>
            {planning.data && (
              <DeskQueue
                items={planning.data.groups ?? []}
                label="Lô chờ lịch bảo trì"
                empty="Không có lô đang chờ hoàn tất lịch bảo trì."
                renderRow={group => (
                  <DeskRow key={group.key} code={group.batchCode || "Lô chưa có mã"}
                    title={group.modelName || "Lô chờ lịch bảo trì"}
                    detail={<><RelatedName area="organization" initial={group.items[0]?.customerName}
                      path={group.customerId ? `/customers/${group.customerId}` : null}
                      fallback="Xem trong hồ sơ lô"/> · {group.count} thiết bị chờ lập lịch</>}
                    actionLabel="Hoàn tất lịch theo lô"
                    action={{to: `/app/maintenance?tab=planning&planningState=WAITING_PLANNING${scope}${group.batchCode ? `&q=${encodeURIComponent(group.batchCode)}` : ""}`}}/>
                )}
                footer={(planning.data.groupTotal ?? 0) > 5 && (
                  <p className="service-desk-note">
                    Đang hiển thị 5 trong {planning.data.groupTotal} lô. Mở danh sách đầy đủ để tiếp tục.
                  </p>
                )}
              />
            )}
          </DataState>
        </ServiceCard>
      )}
      </DeskNavigation>
    </div>
  );
}
