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
import TableToolbar from "./TableToolbar";
import { DataState } from "./WorkspaceUI";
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

function ServiceQueue({
  coordination,
  revision,
  refresh,
}: {
  coordination: boolean;
  revision: number;
  refresh: () => void;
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
            {queues.map((item) => (
              <option key={item.key} value={item.key}>
                {item.label}
              </option>
            ))}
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
          <>
            <div
              className="service-desk-table"
              role="region"
              aria-label="Model chưa có gói bảo trì"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    <th scope="col">Model</th>
                    <th scope="col">Hãng / Loại</th>
                    <th scope="col" className="service-desk-number">
                      Số thiết bị
                    </th>
                    <th scope="col">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data.items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        <strong>{row.name}</strong>
                        <small>{row.modelCode}</small>
                      </td>
                      <td>
                        {row.manufacturer}
                        <small>{row.category || "Chưa phân loại"}</small>
                      </td>
                      <td className="service-desk-number">
                        {row.equipmentCount}
                      </td>
                      <td>
                        <Link
                          className="ws-text-link"
                          to={`/app/service-catalogue?view=models&modelId=${encodeURIComponent(row.id)}&from=desk`}
                        >
                          {canCreate ? "Cấu hình gói bảo trì" : "Xem model"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                  {!state.data.items.length && (
                    <tr>
                      <td colSpan={4} className="service-desk-empty">
                        {q
                          ? "Không có model phù hợp với từ khóa."
                          : "Không còn model cần bổ sung gói bảo trì."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <DirectoryPagination
              page={page}
              total={state.data.total}
              label="model"
              onChange={setPage}
            />
          </>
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
  const requests = useWorkspaceData<Page<Row>>(
    "requestsLive",
    "/service-requests?status=NEW,REVIEWING,COST_REJECTED&page=1&pageSize=1",
    revision,
  );
  const orders = useWorkspaceData<Page<Row>>(
    "workorders",
    "/work-orders?status=CREATED&page=1&pageSize=1",
    revision,
  );
  const pausedOrders = useWorkspaceData<Page<Row>>(
    "workorders",
    "/work-orders?status=ON_HOLD&page=1&pageSize=1",
    revision,
  );
  const results = useWorkspaceData<Page<Row>>(
    "requestsLive",
    "/service-requests?status=RESOLVED&page=1&pageSize=1",
    revision,
  );
  const planning = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    "/planning-queue?planningState=WAITING_PLANNING&page=1&pageSize=5",
    revision,
  );
  const accepted = useWorkspaceData<Page<Row>>("requestsLive", "/service-requests?status=ACCEPTED&page=1&pageSize=1", revision);
  const serviceStates = [requests, orders, pausedOrders, results];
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
        <ServiceQueue key={tab} coordination={tab==="coordination"} revision={revision} refresh={refresh} />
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
              <>
                <div
                  className="service-desk-table"
                  role="region"
                  aria-label="Lô chờ lịch bảo trì"
                  tabIndex={0}
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Lô / Model</th>
                        <th scope="col">Khách hàng</th>
                        <th scope="col" className="service-desk-number">
                          Số thiết bị
                        </th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {planning.data.groups?.map((group) => (
                        <tr key={group.key}>
                          <td>
                            <strong>
                              {group.batchCode || "Lô chưa có mã"}
                            </strong>
                            <small>
                              {group.modelName || "Xem model trong lô"}
                            </small>
                          </td>
                          <td>
                            {group.items[0]?.customerName ||
                              "Xem trong hồ sơ lô"}
                          </td>
                          <td className="service-desk-number">{group.count}</td>
                          <td>
                            <Link
                              className="ws-text-link"
                              to={`/app/maintenance?tab=planning&planningState=WAITING_PLANNING${group.batchCode ? `&q=${encodeURIComponent(group.batchCode)}` : ""}`}
                            >
                              Hoàn tất lịch theo lô
                            </Link>
                          </td>
                        </tr>
                      ))}
                      {!planning.data.groups?.length && (
                        <tr>
                          <td colSpan={4} className="service-desk-empty">
                            Không có lô đang chờ hoàn tất lịch bảo trì.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {(planning.data.groupTotal ?? 0) > 5 && (
                  <p className="service-desk-note">
                    Đang hiển thị 5 trong {planning.data.groupTotal} lô. Mở danh
                    sách đầy đủ để tiếp tục.
                  </p>
                )}
              </>
            )}
          </DataState>
        </ServiceCard>
      )}
      </DeskNavigation>
    </div>
  );
}
