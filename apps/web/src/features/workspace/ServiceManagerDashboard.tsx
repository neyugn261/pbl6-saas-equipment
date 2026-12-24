import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageTitle } from "../../components/PageTitle";
import { PriorityBadge, StatusBadge } from "../../components/Badges";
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
  asRow,
  formatDate,
  useWorkspaceData,
  value,
  statusNames,
  type Row,
} from "./workspace-data";
import { serviceLabels } from "./service-detail-data";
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

function serviceTitle(row: Row) {
  return value(row.title ?? row.description, "Xem nội dung trong hồ sơ");
}

function serviceCode(row: Row) {
  return value(row.requestNo ?? row.workOrderNo, "Hồ sơ dịch vụ");
}

function QueueStatus({ row, queue }: { row: Row; queue: ServiceQueueConfig }) {
  const status = String(row.status);
  return (
    <StatusBadge
      status={status}
      label={
        queue.area === "requestsLive" && status === "ACCEPTED"
          ? "Đã tiếp nhận"
          : statusNames[status]
      }
    />
  );
}

function ServicePreview({ row, queue }: { row: Row; queue: ServiceQueueConfig }) {
  const request = queue.area === "requestsLive";
  const snapshot = asRow(row.snapshot);
  return (
    <>
      <div className="service-desk-detail-meta">
        <span className="workshop-code">{serviceCode(row)}</span>
        <QueueStatus row={row} queue={queue} />
        {typeof row.priority === "string" && <PriorityBadge priority={row.priority} />}
      </div>
      <h3>{serviceTitle(row)}</h3>
      <dl className="sd-facts">
        <div>
          <dt>Khách hàng</dt>
          <dd>
            <RelatedName
              area="organization"
              initial={row.customerName ?? snapshot.customerName}
              path={row.customerId ? `/customers/${row.customerId}` : null}
              fallback="Xem trong hồ sơ"
            />
          </dd>
        </div>
        <div>
          <dt>Thiết bị</dt>
          <dd>
            <RelatedName
              area="assetM2"
              initial={row.equipmentName ?? snapshot.assetCode}
              path={row.equipmentId ? `/equipment/${row.equipmentId}` : null}
              fallback="Xem trong hồ sơ"
            />
          </dd>
        </div>
        {typeof row.type === "string" && serviceLabels[row.type] && (
          <div><dt>Loại công việc</dt><dd>{serviceLabels[row.type]}</dd></div>
        )}
        <div><dt>Cập nhật</dt><dd>{formatDate(row.updatedAt ?? row.createdAt, true)}</dd></div>
      </dl>
      {typeof row.description === "string" && row.description !== serviceTitle(row) && (
        <p className="sd-prose">{row.description}</p>
      )}
      {typeof row.resolutionSummary === "string" && row.resolutionSummary && (
        <p className="sd-prose"><strong>Kết quả xử lý</strong><br />{row.resolutionSummary}</p>
      )}
      <Link
        className="ws-button"
        to={`${queue.to}/${row.id}`}
        state={{ returnTo: "/app/dashboard?tab=services" }}
      >
        {request ? "Xử lý yêu cầu" : "Xem chi tiết"} <ArrowRight size={15} aria-hidden="true" />
      </Link>
    </>
  );
}

function ServiceQueue({
  revision,
  refresh,
  totals,
}: {
  revision: number;
  refresh: () => void;
  totals: ServiceQueueTotals;
}) {
  const [selected, select] = useState("review"),
    [page, setPage] = useState(1);
  const queue =
    serviceQueues.find((item) => item.key === selected) ?? serviceQueues[0];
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
      title="Dịch vụ cần xử lý"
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
      <div className="service-desk-filter">
        <label>
          Nhóm công việc
          <select
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              setPage(1);
            }}
          >
            {serviceQueues.map((item) => {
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
      </div>
      <DataState {...state} retry={refresh}>
        {state.data && (
          <DeskQueue
            key={`${queue.key}:${page}`}
            items={state.data.items}
            itemKey={(row) => String(row.id)}
            label={queue.label}
            empty="Không có hồ sơ trong nhóm này."
            summary={(row) => (
              <>
                <span className="workshop-code">{serviceCode(row)}</span>
                <strong>{serviceTitle(row)}</strong>
                <span><QueueStatus row={row} queue={queue} /></span>
              </>
            )}
            detail={(row) => <ServicePreview row={row} queue={queue} />}
            footer={<DirectoryPagination page={page} total={state.data.total} label="hồ sơ" onChange={setPage} />}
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
      description="Model đã có bảo hành nhưng chưa có gói bảo trì hoạt động. Model có 0 thiết bị vẫn có thể cấu hình gói."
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
    accepted: useServiceQueueTotal(acceptedQueue, revision, tab === "services"),
    dispatch: useServiceQueueTotal(dispatchQueue, revision),
    hold: useServiceQueueTotal(holdQueue, revision),
    results: useServiceQueueTotal(resultsQueue, revision),
  };
  const planning = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    "/planning-queue?planningState=WAITING_PLANNING&page=1&pageSize=5",
    revision,
  );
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
        <PageTitle title="Bàn làm việc" />
      </header>
      <DeskNavigation metrics={metrics} active={tab} showTabs={false} />
      {tab === "model-setup" && (
        <ModelSetupQueue revision={revision} refresh={refresh} />
      )}
      {tab === "services" && (
        <ServiceQueue revision={revision} refresh={refresh} totals={totals} />
      )}
      {tab === "planning" && (
        <ServiceCard
          title="Lô cần hoàn tất lịch bảo trì"
          description="Các lô đã chọn gói nhưng chưa lập đủ lịch. Hoàn tất theo lô và model bằng gói đã chọn khi tiếp nhận."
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
    </div>
  );
}
