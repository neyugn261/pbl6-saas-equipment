import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageTitle } from "../../components/PageTitle";
import { StatusBadge } from "../../components/Badges";
import { useSession } from "../../auth/session";
import type { Page } from "../../types/domain";
import { DirectoryPagination } from "../../routes/registration-shared";
import { DemoPackageButton } from "../../routes/DemoPackageButton";
import { ServiceCard } from "./ServiceDetailUI";
import { DeskNavigation, type DeskMetric } from "./DeskNavigation";
import { DeskQueue } from "./DeskQueue";
import TableToolbar from "./TableToolbar";
import { DataState, RelatedName } from "./WorkspaceUI";
import {
  useWorkspaceData,
  value,
  statusNames,
  type Row,
} from "./workspace-data";
import type { PlanningQueueResponse } from "./MaintenancePlanningPanel";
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

function useServiceQueueTotal(queue: ServiceQueueConfig, revision: number, enabled = true) {
  const params = new URLSearchParams({ status: queue.status, page: "1", pageSize: "1" });
  return useWorkspaceData<Page<Row>>(
    queue.area,
    enabled ? `${queue.path}?${params}` : null,
    revision,
  );
}

type ServiceQueueTotals = Record<ServiceQueueKey, ReturnType<typeof useServiceQueueTotal>>;

function ServiceQueue({
  coordination,
  revision,
  refresh,
  totals,
}: {
  coordination: boolean;
  revision: number;
  refresh: () => void;
  totals: ServiceQueueTotals;
}) {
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
    `${queue.path}?${params}`,
    revision,
  );
  return (
    <ServiceCard
      title={coordination ? "Yêu cầu đã tiếp nhận" : "Dịch vụ cần xử lý"}
      flushBody
      actions={
        <Link
          className="ws-text-link"
          to={`${queue.to}?status=${queue.status}`}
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
            <div
              className="service-desk-table"
              role="region"
              aria-label={queue.label}
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Hồ sơ</th>
                    <th scope="col">Nội dung</th>
                    <th scope="col">Trạng thái</th>
                    <th scope="col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.items.map((row) => (
                    <tr key={String(row.id)}>
                      <td>
                        <Link
                          className="ws-text-link"
                          to={`${queue.to}/${row.id}`}
                          state={{ returnTo: coordination ? "/app/dashboard?tab=coordination" : "/app/dashboard?tab=services" }}
                        >
                          {value(row.requestNo ?? row.workOrderNo, "Mở hồ sơ")}
                        </Link>
                      </td>
                      <td>
                        {value(
                          row.title ?? row.description,
                          "Xem nội dung trong hồ sơ",
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          status={String(row.status)}
                          label={statusNames[String(row.status)]}
                        />
                      </td>
                      <td>
                        <Link
                          className="ws-text-link"
                          to={`${queue.to}/${row.id}`}
                          state={{ returnTo: coordination ? "/app/dashboard?tab=coordination" : "/app/dashboard?tab=services" }}
                        >
                          {queue.area === 'requestsLive' ? 'Xử lý yêu cầu' : 'Xem chi tiết'}
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {!state.data.items.length && (
                    <tr>
                      <td colSpan={4} className="service-desk-empty">
                        Không có hồ sơ trong nhóm này.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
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
            itemKey={(row) => row.id}
            label="Model chưa có gói bảo trì"
            empty={q ? "Không có model phù hợp với từ khóa." : "Không còn model cần bổ sung gói bảo trì."}
            summary={(row) => (
              <>
                <span className="workshop-code">{row.modelCode}</span>
                <strong>{row.name}</strong>
                <small>{row.manufacturer} · {row.equipmentCount} thiết bị</small>
              </>
            )}
            detail={(row) => (
              <>
                <span className="workshop-code">{row.modelCode}</span>
                <h3>{row.name}</h3>
                <dl className="sd-facts">
                  <div><dt>Hãng</dt><dd>{row.manufacturer}</dd></div>
                  <div><dt>Phân loại</dt><dd>{row.category || "Chưa phân loại"}</dd></div>
                  <div><dt>Số thiết bị</dt><dd>{row.equipmentCount}</dd></div>
                </dl>
                <Link className="ws-button"
                  to={`/app/service-catalogue?view=models&modelId=${encodeURIComponent(row.id)}&from=desk`}>
                  {canCreate ? "Cấu hình gói bảo trì" : "Xem model"} <ArrowRight size={15} aria-hidden="true" />
                </Link>
              </>
            )}
            footer={<DirectoryPagination page={page} total={state.data.total} label="model" onChange={setPage} />}
          />
        )}
      </DataState>
    </ServiceCard>
  );
}

export default function ServiceManagerDashboard() {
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
    review: useServiceQueueTotal(reviewQueue, revision),
    accepted: useServiceQueueTotal(acceptedQueue, revision),
    dispatch: useServiceQueueTotal(dispatchQueue, revision),
    hold: useServiceQueueTotal(holdQueue, revision),
    results: useServiceQueueTotal(resultsQueue, revision),
  };
  const planning = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    "/planning-queue?planningState=WAITING_PLANNING&page=1&pageSize=5",
    revision,
  );
  const accepted = totals.accepted;
  // An accepted request may already have an order while the request status is syncing.
  const serviceStates = [totals.review, totals.dispatch, totals.hold, totals.results];
  const metrics: DeskMetric[] = [
    {
      key: "model-setup",
      label: "Model cần gói bảo trì",
      unit: "model",
      state: modelQueue,
      count: modelQueue.data?.total,
      to: "/dashboard?tab=model-setup",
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
      to: "/dashboard?tab=services",
    },
    {
      key: "coordination", label: "Kiểm tra điều phối", hint: "Yêu cầu đã tiếp nhận", unit: "yêu cầu",
      state: accepted, count: accepted.data?.total, to: "/dashboard?tab=coordination",
    },
    {
      key: "planning",
      label: "Lô cần hoàn tất lịch",
      unit: "lô",
      state: planning,
      count: planning.data?.groupTotal,
      to: "/dashboard?tab=planning",
    },
  ];
  return (
    <div className="ws-page service-desk">
      <header className="page-title-header">
        <PageTitle title="Quản lý dịch vụ" />
      </header>
      <DeskNavigation metrics={metrics} active={tab} links={[[ "Yêu cầu dịch vụ", "/app/service-requests" ], ["Lệnh công việc","/app/work-orders?view=list"],["Kế hoạch bảo trì","/app/maintenance"]]} >
      {tab === "model-setup" && (
        <ModelSetupQueue revision={revision} refresh={refresh} />
      )}
      {(tab === "services" || tab === "coordination") && (
        <ServiceQueue key={tab} coordination={tab==="coordination"} revision={revision} refresh={refresh} totals={totals} />
      )}
      {tab === "planning" && (
        <ServiceCard
          title="Lô cần hoàn tất lịch bảo trì"
          flushBody
          actions={
            <Link
              className="ws-text-link"
              to="/app/maintenance?tab=planning&planningState=WAITING_PLANNING"
            >
              Xem tất cả <ArrowRight size={14} />
            </Link>
          }
        >
          <DataState {...planning} retry={refresh}>
            {planning.data && (
              <DeskQueue
                items={planning.data.groups ?? []}
                itemKey={(group) => group.key}
                label="Lô chờ lịch bảo trì"
                empty="Không có lô đang chờ hoàn tất lịch bảo trì."
                summary={(group) => (
                  <>
                    <span className="workshop-code">{group.batchCode || "Lô chưa có mã"}</span>
                    <strong>{group.modelName || "Xem model trong lô"}</strong>
                    <small>{group.count} thiết bị</small>
                  </>
                )}
                detail={(group) => (
                  <>
                    <span className="workshop-code">{group.batchCode || "Lô chưa có mã"}</span>
                    <h3>{group.modelName || "Lô chờ lịch bảo trì"}</h3>
                    <dl className="sd-facts">
                      <div>
                        <dt>Khách hàng</dt>
                        <dd>
                          <RelatedName
                            area="organization"
                            initial={group.items[0]?.customerName}
                            path={group.customerId ? `/customers/${group.customerId}` : null}
                            fallback="Xem trong hồ sơ lô"
                          />
                        </dd>
                      </div>
                      <div><dt>Thiết bị chờ lập lịch</dt><dd>{group.count}</dd></div>
                    </dl>
                    <Link className="ws-button"
                      to={`/app/maintenance?tab=planning&planningState=WAITING_PLANNING${group.batchCode ? `&q=${encodeURIComponent(group.batchCode)}` : ""}`}>
                      Hoàn tất lịch theo lô <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </>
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
