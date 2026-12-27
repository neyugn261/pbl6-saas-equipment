import { TenantLog } from "./features/workspace/TenantLog";
import "./features/workspace/tenant-governance.css";
import OnsiteSummary from "./features/workspace/service-request/OnsiteSummary";
import {
  TenantSubscriptionPage,
  PlatformUpgradeRequestsPage,
} from "./features/platform/SubscriptionUpgrade";
import { IssueInbox, SiteEquipment } from "./routes/SiteIssues";
import QuickDispatch from "./features/workspace/QuickDispatch";
import { equipmentCatalogueTarget } from "./routes/equipment-catalogue-redirect";
import EquipmentDirectory from "./features/equipment/EquipmentDirectory";
import { BranchAllocationPage } from "./features/workspace/BranchManagement";
import ServiceManagerWorkOrder from "./features/workspace/ServiceManagerWorkOrder";
import { isServiceManager } from "./features/workspace/service-request/workspace-types";
import ServiceManagerShell from "./features/workspace/ServiceManagerShell";
import WorkspaceRouteBoundary from "./features/workspace/WorkspaceRouteBoundary";
import {
  ServiceSections,
  ServiceNotice,
  ServiceCard,
  ServiceFacts,
} from "./features/workspace/ServiceDetailUI";
import { RequestLinkedOrders } from "./features/workspace/CustomerServicePanel";
import {
  serviceLabels,
  requestResponsibility,
} from "./features/workspace/service-detail-data";
import RequestCloseoutSummary from "./features/workspace/RequestCloseoutSummary";
import {
  canCreateInspection,
  requestIntake,
} from "./features/workspace/request-intake";
import { useWorkspaceData } from "./features/workspace/workspace-data";
import { recordLabel } from "./display-names";
import {
  PartRequestDetail,
  PartRequestQueue,
} from "./features/inventory/PartRequests";
import { WarrantyAssessmentPanel } from "./routes/ModelPolicyPanels";
import {
  BulkHandoverPage,
  PublicQrInquiriesPage,
  PublicQrLandingPage,
  PublicQrSettingsPage,
} from "./routes/MinhAssetUx";

import {
  useEffect,
  useRef,
  useState,
  lazy,
  Suspense,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { CustomerRequestProgress } from "./features/workspace/CustomerRequestProgress";
import {
  RequestDescription,
  RequestInformation,
  type InfoAnswer,
} from "./features/workspace/service-request/RequestInformation";
import { RequestCommentList } from "./features/workspace/service-request/RequestCommentList";
import { RelatedName } from "./features/workspace/WorkspaceUI";
import {
  Boxes,
  Building2,
  ChevronRight,
  Ellipsis,
  RefreshCw,
  Search,
} from "lucide-react";
import { api, ApiError } from "./api/client";
import { creators, has, home, menu } from "./auth/access";
import { PriorityBadge, StatusBadge } from "./components/Badges";
import ActivatePage from "./routes/ActivatePage";
import {
  ForgotPasswordPage,
  ReissuedPasswordPage,
} from "./routes/PasswordPages";
import LoginPage from "./features/public/LoginPage";
import { loginPathForArea, sessionAreaForPath } from "./auth/entry";
import DashboardPage from "./features/workspace/RoleDashboard";
import DemoPage from "./routes/DemoPage";

import CustomerRepresentative from "./routes/CustomerRepresentative";
import QrPage from "./routes/QrPage";
import EstimatePanel from "./routes/EstimatePanel";
import ServiceQualityPanel from "./features/workspace/ServiceQualityPanel";
import TenantAttention from "./features/workspace/TenantAttention";
import { NotificationInbox } from "./features/notifications/NotificationInbox";
import { TenantContractDetailPage } from "./routes/TenantContracts";
import { AttachmentsPanel } from "./features/attachments/AttachmentsPanel";
const WorkOrderReportsPage = lazy(() =>
  import("./features/reports/WorkOrderReports").then((module) => ({
    default: module.WorkOrderReportsPage,
  })),
);
const ServiceManagerRequestPage = lazy(
  () =>
    import("./features/workspace/service-request/ServiceManagerRequestPage"),
);

import {
  getSessionArea,
  restoreSession,
  getSessionGeneration,
  SessionProvider,
  useSession,
} from "./auth/session";
import type {
  CustomerRecord,
  EquipmentRecord,
  Page,
  RequestComment,
  RequestDetail,
  RequestStatusChange,
} from "./types/domain";
import "./sample.css";
import "./App.css";
import "./restored.css";
import "./m2.css";
import "./features/workspace/workshop.css";
import "./features/workspace/service-queue.css";
import "./features/workspace/customer-request.css";

const DossierPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.DossierPage,
  })),
);
const EquipmentFeedPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.EquipmentFeedPage,
  })),
);
const HistoryFeedPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.HistoryFeedPage,
  })),
);
const ResourceHistoryPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.ResourceHistoryPage,
  })),
);
const LegacyWorkOrderPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.WorkOrderPage,
  })),
);
const MaintenanceRecordPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.MaintenanceRecordPage,
  })),
);
const RequestDossierExtras = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.RequestDossierExtras,
  })),
);
const TechnicianPage = lazy(() =>
  import("./routes/M2Pages").then((module) => ({
    default: module.TechnicianPage,
  })),
);
const InventoryPartPage = lazy(() =>
  import("./features/inventory/InventoryPages").then((module) => ({
    default: module.InventoryPartPage,
  })),
);
const InventoryTransactionsPage = lazy(() =>
  import("./features/inventory/InventoryPages").then((module) => ({
    default: module.InventoryTransactionsPage,
  })),
);
const InventoryWarehousesPage = lazy(() =>
  import("./features/inventory/InventoryPages").then((module) => ({
    default: module.InventoryWarehousesPage,
  })),
);
const InventoryWarehousePage = lazy(() =>
  import("./features/inventory/InventoryPages").then((module) => ({
    default: module.InventoryWarehousePage,
  })),
);
const TenantListPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.TenantListPage,
  })),
);
const PlatformPlansPage = lazy(() =>
  import("./features/platform/PlatformPages").then((m) => ({
    default: m.PlatformPlansPage,
  })),
);
const PublicHomePage = lazy(() =>
  import("./features/public/PublicWebsite").then((m) => ({
    default: m.HomePage,
  })),
);
const RegistrationRequestsPage = lazy(() =>
  import("./features/platform/PlatformRegistrationRequests").then((m) => ({
    default: m.RegistrationRequestsPage,
  })),
);
const RegistrationRequestDetail = lazy(() =>
  import("./features/platform/PlatformRegistrationRequests").then((m) => ({
    default: m.RegistrationRequestDetail,
  })),
);
const PublicPricingPage = lazy(() =>
  import("./features/public/PublicWebsite").then((m) => ({
    default: m.PricingPage,
  })),
);
const PublicRegistrationPage = lazy(() =>
  import("./features/public/PublicWebsite").then((m) => ({
    default: m.RegistrationPage,
  })),
);
const PublicDataPolicyPage = lazy(() =>
  import("./features/public/PublicWebsite").then((m) => ({
    default: m.DataPolicyPage,
  })),
);
const PlatformContractsPage = lazy(() =>
  import("./features/platform/PlatformPages").then((m) => ({
    default: m.PlatformContractsPage,
  })),
);
const PlatformUsagePage = lazy(() =>
  import("./features/platform/PlatformPages").then((m) => ({
    default: m.PlatformUsagePage,
  })),
);
const PlatformAuditPage = lazy(() =>
  import("./features/platform/PlatformPages").then((m) => ({
    default: m.PlatformAuditPage,
  })),
);
const PlatformAdminsPage = lazy(() =>
  import("./features/platform/PlatformPages").then((m) => ({
    default: m.PlatformAdminsPage,
  })),
);
const TenantCreatePage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.TenantCreatePage,
  })),
);
const TenantDetailPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.TenantDetailPage,
  })),
);
const TenantBranchDetail = lazy(() => import("./features/workspace/TenantBranchDetail"));
const BranchesPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.BranchesPage,
  })),
);
const UsersPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.UsersPage,
  })),
);
const ProfilePage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.ProfilePage,
  })),
);
const PortalCompanyPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.PortalCompanyPage,
  })),
);
const PortalLocationsPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.PortalLocationsPage,
  })),
);
const ManagedSitePage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.ManagedSitePage,
  })),
);
const PortalBranchDetailPage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.PortalBranchDetailPage,
  })),
);
const UnavailablePage = lazy(() =>
  import("./routes/LiveAdministration").then((module) => ({
    default: module.UnavailablePage,
  })),
);
const CustomerDirectoryPage = lazy(() =>
  import("./routes/EquipmentDirectories").then((module) => ({
    default: module.CustomerDirectoryPage,
  })),
);
const CustomerWorkspacePage = lazy(() =>
  import("./routes/EquipmentDirectories").then((module) => ({
    default: module.CustomerWorkspacePage,
  })),
);
const ServiceCataloguePage = lazy(() =>
  import("./routes/ServiceCataloguePage").then((module) => ({
    default: module.ServiceCataloguePage,
  })),
);
const EquipmentRegistrationPage = lazy(() =>
  import("./routes/EquipmentRegistration").then((module) => ({
    default: module.EquipmentRegistrationPage,
  })),
);
const WorkspaceRequestsPage = lazy(() =>
  import("./features/workspace/OperationsPages").then((module) => ({
    default: module.WorkspaceRequestsPage,
  })),
);
function EquipmentListRedirect() {
  const [params] = useSearchParams();
  const next = new URLSearchParams();
  if (params.get("import") === "1") next.set("import", "1");
  return (
    <Navigate
      to={{ pathname: "/app/equipment", search: next.toString() }}
      replace
    />
  );
}
function EquipmentCatalogueRedirect() {
  const { id } = useParams();
  const { search } = useLocation();
  return <Navigate to={equipmentCatalogueTarget(search, id)} replace />;
}

const ManagerServicesPage = lazy(() => import("./features/workspace/ManagerServicesPage"));
function WorkOrderListPage() {
  const { profile } = useSession();
  const { search } = useLocation();
  if (!isServiceManager(profile)) return <SeparateWorkOrdersPage />;
  const params = new URLSearchParams(search);
  if (params.has("status")) {
    params.set("orderStatus", params.get("status")!);
    params.delete("status");
  }
  if (params.has("type")) {
    params.set("orderType", params.get("type")!);
    params.delete("type");
  }
  if (params.get("view") === "list") {
    params.set("layout", "table");
    params.delete("view");
  }
  return <Navigate replace to={{ pathname: "/app/service-requests", search: params.toString() }} />;
}
const SeparateWorkOrdersPage = lazy(() =>
  import("./features/workspace/OperationsPages").then((module) => ({
    default: module.WorkspaceWorkOrdersPage,
  })),
);
const LiveTechniciansPage = lazy(() =>
  import("./features/workspace/OperationsPages").then((module) => ({
    default: module.WorkspaceTechniciansPage,
  })),
);
const LiveMaintenancePage = lazy(() =>
  import("./features/workspace/OperationsPages").then((module) => ({
    default: module.WorkspaceMaintenancePage,
  })),
);
const MaintenanceHistoryPage = lazy(() =>
  import("./features/workspace/OperationsPages").then((module) => ({
    default: module.WorkspaceMaintenanceHistoryRoute,
  })),
);
const NewRequestPage = lazy(() => import("./routes/NewServiceRequest"));
const WorkshopDesignStudio = import.meta.env.DEV
  ? lazy(() => import("./features/design/WorkshopDesignStudio"))
  : null;
const actionLabels: Record<string, string> = {
  review: "Xem xét và kiểm tra bảo hành",
  "request-info": "Yêu cầu bổ sung",
  "warranty-check": "Kiểm tra bảo hành",
  accept: "Tiếp nhận",
  reject: "Từ chối",
  cancel: "Hủy yêu cầu",
  confirm: "Xác nhận hoàn tất",
  reopen: "Mở lại",
};
const requestTypeLabels: Record<string, string> = {
  WARRANTY: "Bảo hành",
  REPAIR: "Sửa chữa",
  INSPECTION: "Khảo sát",
};
function Problem({ error }: { error: unknown }) {
  const summary = useRef<HTMLParagraphElement>(null);
  useEffect(() => summary.current?.focus(), [error]);
  return (
    <p ref={summary} tabIndex={-1} className="m1-error" role="alert">
      {error instanceof ApiError
        ? `${error.status} · ${error.message}`
        : error instanceof Error
          ? error.message
          : "Không thể tải dữ liệu."}
    </p>
  );
}
function Loading() {
  return <p role="status">Đang tải…</p>;
}
function Gate({ roles, children }: { roles: string[]; children: ReactNode }) {
  const { profile } = useSession();
  return profile && has(profile.roles, roles) ? (
    children
  ) : (
    <Navigate
      to={getSessionArea() === "platform" ? "/admin/403" : "/403"}
      replace
    />
  );
}
function WorkOrderPage() {
  const { profile } = useSession();
  return profile?.roles.some((role) =>
    ["SERVICE_MANAGER", "TENANT_ADMIN", "DISPATCHER"].includes(role),
  ) ? (
    <ServiceManagerWorkOrder />
  ) : (
    <LegacyWorkOrderPage />
  );
}
function InventoryTransactionsRoute() {
  const location = useLocation();
  return (
    <InventoryTransactionsPage
      initialWorkOrderId={
        new URLSearchParams(location.search).get("workOrderId") ?? ""
      }
    />
  );
}

function Layout({ children }: { children: ReactNode }) {
  const { profile } = useSession();
  const location = useLocation();
  const pagePath =
    location.pathname === "/portal/issues"
      ? (location.state?.issueBackground?.pathname ?? location.pathname)
      : location.pathname;
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (profile?.userType === "PLATFORM_STAFF") document.title = "Servio Admin";
  }, [pagePath, profile?.userType]);
  return profile ? (
    <ServiceManagerShell>
      <WorkspaceRouteBoundary>
        <Suspense fallback={<Loading />}>{children}</Suspense>
      </WorkspaceRouteBoundary>
    </ServiceManagerShell>
  ) : null;
}
function useLoad<T>(load: () => Promise<T>, key: string) {
  const sessionGeneration = getSessionGeneration();
  const requestKey = `${key}:session-${sessionGeneration}`;
  const [state, setState] = useState<{
    key: string;
    value: T | null;
    error: unknown;
  }>({ key: "", value: null, error: null });
  useEffect(() => {
    let active = true;
    load()
      .then((value) => {
        if (active) setState({ key: requestKey, value, error: null });
      })
      .catch((error) => {
        if (active) setState({ key: requestKey, value: null, error });
      });
    return () => {
      active = false;
    };
  }, [requestKey]); // eslint-disable-line react-hooks/exhaustive-deps
  return {
    value: state.key === requestKey ? state.value : null,
    error: state.key === requestKey ? state.error : null,
    loading: state.key !== requestKey,
  };
}
function Frame({
  customHeader,
  title,
  action,
  eyebrow,
  description,
  children,
}: {
  title: string;
  customHeader?: ReactNode;
  action?: ReactNode;
  eyebrow?: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <>
      {customHeader ?? (
        <header className="m1-header page-title-header">
          {eyebrow && (
            <span className="m1-eyebrow page-title-eyebrow">{eyebrow}</span>
          )}
          <h1>{title}</h1>
          {action && (
            <div className="ws-actions page-title-actions">{action}</div>
          )}
          {description && (
            <p className="page-title-description">{description}</p>
          )}
        </header>
      )}
      {children}
    </>
  );
}
function formatDate(value: string | null | undefined) {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat("vi-VN", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Ho_Chi_Minh",
      }).format(date)
    : "—";
}
function DateText({ value }: { value: string }) {
  return <>{formatDate(value)}</>;
}

function CustomersPage() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const data = useLoad<Page<CustomerRecord>>(
    () => api.organization("/customers?page=1&pageSize=100"),
    "customers",
  );
  return (
    <Frame
      title="Khách hàng"
      description="Quản lý doanh nghiệp sử dụng thiết bị và các địa điểm vận hành."
    >
      {data.loading ? (
        <Loading />
      ) : data.error ? (
        <Problem error={data.error} />
      ) : (
        <div className="m1-card m1-table-card">
          <div className="m1-table-toolbar">
            <label className="m1-table-search">
              <Search size={17} />
              <input
                aria-label="Tìm khách hàng"
                placeholder="Tìm theo tên hoặc mã..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <select
              aria-label="Lọc trạng thái"
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </select>
          </div>
          {!data.value?.items.filter(
            (item) =>
              `${item.name} ${item.code}`
                .toLowerCase()
                .includes(query.toLowerCase()) &&
              (!status || item.status === status),
          ).length ? (
            <div className="m1-list-empty">
              Không tìm thấy khách hàng phù hợp.
            </div>
          ) : (
            <>
              <table>
                <thead>
                  <tr>
                    <th>Khách hàng</th>
                    <th>Liên hệ</th>
                    <th>Trạng thái</th>
                  </tr>
                </thead>
                <tbody>
                  {data.value?.items
                    .filter(
                      (item) =>
                        `${item.name} ${item.code}`
                          .toLowerCase()
                          .includes(query.toLowerCase()) &&
                        (!status || item.status === status),
                    )
                    .map((item) => (
                      <tr key={item.id}>
                        <td>
                          <Link
                            className="m1-entity-cell"
                            to={`/customers/${item.id}`}
                          >
                            <span className="m1-entity-avatar">
                              <Building2 size={18} />
                            </span>
                            <span>
                              <strong>{item.name}</strong>
                              <small>{item.code}</small>
                            </span>
                          </Link>
                        </td>
                        <td>{item.email ?? item.phone ?? "—"}</td>
                        <td>
                          <StatusBadge status={item.status} />
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
              <div className="m1-table-pagination">
                Hiển thị {data.value?.items.length ?? 0} trong{" "}
                {data.value?.total ?? 0} khách hàng
              </div>
            </>
          )}
        </div>
      )}
    </Frame>
  );
}

function EquipmentPage() {
  const { profile } = useSession();
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const canManage = profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const setImport = (open: boolean) => {
    const next = new URLSearchParams(params);
    if (open) next.set("import", "1");
    else next.delete("import");
    setParams(next, { replace: true });
  };
  return (
    <Frame
      title="Thiết bị"
      description={
        profile?.roles.includes("CUSTOMER_ADMIN")
          ? "Tra cứu thiết bị tại tất cả cơ sở của doanh nghiệp, theo dõi bảo hành và gói bảo trì."
          : "Tra cứu thiết bị đã tiếp nhận theo lô, hãng, loại, model và khách hàng; theo dõi bảo hành và gói bảo trì đã chọn."
      }
      action={
        canManage && (
          <button
            type="button"
            className="ws-button"
            onClick={() => setImport(true)}
          >
            Nhập lô Excel
          </button>
        )
      }
    >
      <EquipmentDirectory revision={revision} />
      {canManage && params.get("import") === "1" && (
        <BulkHandoverPage
          close={() => setImport(false)}
          onImported={() => refresh((value) => value + 1)}
        />
      )}
    </Frame>
  );
}
function RequestsPage() {
  const { profile } = useSession();
  return isServiceManager(profile) ? <ManagerServicesPage /> : <WorkspaceRequestsPage />;
}
function RequestActivity({
  viewerId,
  id,
  version,
  mode = "all",
}: {
  id: string;
  version: number;
  viewerId?: string;
  mode?: "comments" | "history" | "all";
}) {
  const history = useLoad<RequestStatusChange[]>(
    () =>
      mode === "comments"
        ? Promise.resolve([])
        : api.requestsLive(`/service-requests/${id}/history`),
    `history-${id}-${version}`,
  );
  const comments = useLoad<RequestComment[]>(
    () =>
      mode === "history"
        ? Promise.resolve([])
        : api.requestsLive(`/service-requests/${id}/comments`),
    `comments-${id}-${version}`,
  );
  return (
    <div
      className={`m1-activity${mode !== "all" ? ` m1-activity--${mode}` : ""}`}
    >
      {mode !== "comments" && (
        <section
          className="request-status-history"
          aria-label="Lịch sử trạng thái"
        >
          {mode !== "history" && <h3>Lịch sử trạng thái</h3>}
          {history.loading ? (
            <Loading />
          ) : history.error ? (
            <Problem error={history.error} />
          ) : !history.value?.length ? (
            <p className="request-history-empty">
              Chưa có thay đổi trạng thái được ghi nhận.
            </p>
          ) : (
            <ol className="request-status-list">
              {history.value
                .filter((item) => item.newStatus)
                .map((item) => (
                  <li className="request-status-event" key={item.id}>
                    <div className="request-status-meta">
                      <div className="request-status-transition">
                        {item.oldStatus ? (
                          <>
                            <StatusBadge status={item.oldStatus} />
                            <span
                              className="request-status-arrow"
                              role="img"
                              aria-label="chuyển sang"
                            >
                              →
                            </span>
                          </>
                        ) : (
                          <span className="request-status-created">
                            Tạo yêu cầu
                          </span>
                        )}
                        <StatusBadge status={item.newStatus} />
                      </div>
                      <time dateTime={item.changedAt}>
                        <DateText value={item.changedAt} />
                      </time>
                    </div>
                    {item.reason && (
                      <p className="request-status-reason">{item.reason}</p>
                    )}
                  </li>
                ))}
            </ol>
          )}
        </section>
      )}
      {mode !== "history" && (
        <section
          className="request-conversation"
          aria-label="Danh sách bình luận"
        >
          {mode !== "comments" && <h3>Bình luận</h3>}
          {comments.loading ? (
            <Loading />
          ) : comments.error ? (
            <Problem error={comments.error} />
          ) : (
            <RequestCommentList
              comments={comments.value ?? []}
              viewerId={viewerId}
              emptyLabel="Chưa có bình luận. Trao đổi về yêu cầu tại đây."
            />
          )}
        </section>
      )}
    </div>
  );
}
function RequestDetailRoute() {
  const { profile } = useSession();
  return isServiceManager(profile) ? (
    <ServiceManagerRequestPage />
  ) : (
    <RequestDetailPage />
  );
}

function RequestDetailPage() {
  const entry = useLocation();
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useSession();
  const isManager = profile?.roles.includes("SERVICE_MANAGER") === true;
  const sessionGeneration = getSessionGeneration();
  const data = useLoad<RequestDetail>(
    () => api.requestsLive(`/service-requests/${id}`),
    id ?? "",
  );
  const [override, setOverride] = useState<{
    generation: number;
    value: RequestDetail;
  } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState("");
  const [actionReason, setActionReason] = useState("");
  const actionDialog = useRef<HTMLDialogElement>(null);
  const actionLock = useRef(false);
  const [version, setVersion] = useState(0);
  const [nextFocus, setNextFocus] = useState<{
    id: string;
    generation: number;
    target: string;
  }>();
  const appliedFocus = useRef<typeof nextFocus>(undefined);
  const [draftStart, setDraftStart] = useState<{
    id: string;
    generation: number;
    sequence: number;
  }>();
  const [comment, setComment] = useState("");
  const [visibility, setVisibility] = useState<"CUSTOMER" | "INTERNAL">(
    "CUSTOMER",
  );
  const [infoSubmitting, setInfoSubmitting] = useState(false);
  const currentOverride =
    override?.generation === sessionGeneration ? override.value : null;
  const current =
    currentOverride?.id === data.value?.id ? currentOverride : data.value;
  const intake = current && isManager ? requestIntake(current) : null;
  const inspectionEligible = isManager && canCreateInspection(current, 0);
  const activeOrders = useWorkspaceData<
    Page<{ id: string; workOrderNo: string }>
  >(
    "workorders",
    inspectionEligible
      ? `/work-orders?serviceRequestId=${current?.id}&status=CREATED,ASSIGNED,ACCEPTED,TRAVELLING,IN_PROGRESS,ON_HOLD&pageSize=1`
      : null,
    version,
  );
  const inspectionAllowed =
    isManager && canCreateInspection(current, activeOrders.data?.total);
  const activeOrder = activeOrders.data?.items[0];
  const completedOrderNo =
    isManager && current?.status === "REVIEWING"
      ? current.resolvedWorkOrderNo
      : null;
  const completedOrderState = useWorkspaceData<
    Page<{ id: string; workOrderNo: string; type: string }>
  >(
    "workorders",
    completedOrderNo
      ? `/work-orders?serviceRequestId=${current?.id}&q=${encodeURIComponent(completedOrderNo)}&pageSize=10`
      : null,
    version,
  );
  const completedOrder = completedOrderState.data?.items.find(
    (item) => item.workOrderNo === completedOrderNo,
  );
  const completedInspection =
    completedOrder?.type === "INSPECTION" ? completedOrder : null;
  const showRepairResult = !completedInspection && !completedOrderState.loading;
  useEffect(() => {
    if (
      busy ||
      !nextFocus ||
      nextFocus.id !== current?.id ||
      nextFocus.generation !== sessionGeneration ||
      nextFocus === appliedFocus.current
    )
      return;
    const target = document.getElementById(nextFocus.target);
    if (!target) return;
    appliedFocus.current = nextFocus;
    target.focus();
  }, [busy, current?.id, nextFocus, sessionGeneration]);

  function advanceRequest(refreshed: RequestDetail, afterAssessment = false) {
    if (!isManager) return;
    const step = requestIntake(refreshed);
    setNextFocus({
      id: refreshed.id,
      generation: sessionGeneration,
      target: step.target ?? "request-intake",
    });
    if (
      afterAssessment &&
      refreshed.coverageAssessment?.decision === "NOT_COVERED" &&
      refreshed.allowedActions.includes("create-estimate")
    ) {
      setDraftStart((previous) => ({
        id: refreshed.id,
        generation: sessionGeneration,
        sequence: (previous?.sequence ?? 0) + 1,
      }));
    }
  }
  const equipmentLabel = useLoad<EquipmentRecord | null>(
    () =>
      current?.equipmentId
        ? api.assetM2(`/equipment/${current.equipmentId}`)
        : Promise.resolve(null),
    `request-equipment:${current?.equipmentId ?? ""}:${version}`,
  );
  async function refreshRequest(conflict?: unknown) {
    if (!current || getSessionGeneration() !== sessionGeneration) return;
    setBusy(true);
    setError(conflict ?? null);
    try {
      const refreshed = await api.requestsLive<RequestDetail>(
        `/service-requests/${current.id}`,
      );
      if (getSessionGeneration() !== sessionGeneration) return;
      setOverride({ generation: sessionGeneration, value: refreshed });
      setVersion((value) => value + 1);
      return refreshed;
    } catch (cause) {
      setError(
        conflict
          ? new Error(
              `${conflict instanceof Error ? conflict.message : String(conflict)} · Không thể làm mới yêu cầu: ${cause instanceof Error ? cause.message : String(cause)}`,
            )
          : cause,
      );
    } finally {
      setBusy(false);
    }
  }
  const inspectionDialog = useRef<HTMLDialogElement>(null);
  async function createWorkOrder(type?: "INSPECTION") {
    if (
      !current ||
      actionLock.current ||
      !isManager ||
      (type ? !inspectionAllowed : current.status !== "ACCEPTED") ||
      getSessionGeneration() !== sessionGeneration
    )
      return;
    actionLock.current = true;
    setBusy(true);
    setError(null);
    try {
      const order = await api.workorders<{ id: string }>("/work-orders", {
        method: "POST",
        body: { serviceRequestId: current.id, ...(type && { type }) },
      });
      if (getSessionGeneration() !== sessionGeneration) return;
      navigate(`/app/work-orders/${order.id}`);
    } catch (cause) {
      if (
        getSessionGeneration() === sessionGeneration &&
        cause instanceof ApiError &&
        cause.status === 409
      )
        await refreshRequest(cause);
      else if (getSessionGeneration() === sessionGeneration) setError(cause);
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }
  async function run(action: string) {
    if (!current || getSessionGeneration() !== sessionGeneration) return;
    if (actionLock.current || !current.allowedActions?.includes(action)) return;
    const reason = actionReason.trim();
    if (["reject", "request-info", "reopen"].includes(action) && !reason)
      return;
    actionLock.current = true;
    setBusy(true);
    setError(null);
    try {
      await api.requestsLive(`/service-requests/${current.id}/${action}`, {
        method: "POST",
        ...(reason ? { body: { reason } } : {}),
      });
      if (getSessionGeneration() !== sessionGeneration) return;
      const refreshed = await api.requestsLive<RequestDetail>(
        `/service-requests/${current.id}`,
      );
      if (getSessionGeneration() !== sessionGeneration) return;
      setOverride({ generation: sessionGeneration, value: refreshed });
      setVersion((value) => value + 1);
      actionDialog.current?.close();
      setPendingAction("");
      setActionReason("");
      if (["review", "warranty-check", "accept"].includes(action))
        advanceRequest(refreshed);
    } catch (cause) {
      if (getSessionGeneration() !== sessionGeneration) return;
      if (cause instanceof ApiError && cause.status === 409) {
        await refreshRequest(cause);
        return;
      }
      setError(cause);
    } finally {
      actionLock.current = false;
      setBusy(false);
    }
  }
  async function addComment(event: FormEvent) {
    event.preventDefault();
    if (
      !current ||
      !comment.trim() ||
      getSessionGeneration() !== sessionGeneration
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await api.requestsLive(`/service-requests/${current.id}/comments`, {
        method: "POST",
        body: {
          content: comment.trim(),
          visibility:
            profile?.userType === "CUSTOMER" ? "CUSTOMER" : visibility,
        },
      });
      if (getSessionGeneration() !== sessionGeneration) return;
      setComment("");
      const refreshed = await api.requestsLive<RequestDetail>(
        `/service-requests/${current.id}`,
      );
      if (getSessionGeneration() !== sessionGeneration) return;
      setOverride({ generation: sessionGeneration, value: refreshed });
      setVersion((value) => value + 1);
    } catch (cause) {
      if (getSessionGeneration() !== sessionGeneration) return;
      if (cause instanceof ApiError && cause.status === 409) {
        await refreshRequest(cause);
        return;
      }
      setError(cause);
    } finally {
      setBusy(false);
    }
  }
  async function submitInfoResponse(replies: InfoAnswer[]) {
    if (
      !current?.infoRequest ||
      infoSubmitting ||
      getSessionGeneration() !== sessionGeneration
    )
      return;
    setInfoSubmitting(true);
    setError(null);
    try {
      const answers = [];
      for (const { files, ...reply } of replies) {
        const photoIds = [];
        for (const file of files ?? []) {
          if (getSessionGeneration() !== sessionGeneration) return;
          const form = new FormData();
          form.set("file", file);
          form.set("equipmentId", current.equipmentId);
          const staged = await api.requestsLive<{ id: string }>(
            "/service-requests/issue-reports/attachments",
            {
              method: "POST",
              body: form,
            },
          );
          photoIds.push(staged.id);
        }
        answers.push(photoIds.length ? { ...reply, photoIds } : reply);
      }
      if (getSessionGeneration() !== sessionGeneration) return;
      await api.requestsLive(`/service-requests/${current.id}/info-response`, {
        method: "POST",
        body: { answers, revision: current.infoRequest.revision },
      });
      if (getSessionGeneration() === sessionGeneration) await refreshRequest();
    } catch (cause) {
      if (getSessionGeneration() === sessionGeneration) throw cause;
    } finally {
      if (getSessionGeneration() === sessionGeneration)
        setInfoSubmitting(false);
    }
  }
  const actions = [
    "review",
    "request-info",
    "warranty-check",
    "accept",
    "reject",
    "cancel",
    "confirm",
    "reopen",
  ];
  const assessmentPanel = current && (
    <WarrantyAssessmentPanel
      key={`${sessionGeneration}:${current.id}`}
      request={current}
      changed={async () => {
        const refreshed = await refreshRequest();
        if (refreshed) advanceRequest(refreshed, true);
      }}
    />
  );
  const estimatePanel = current && (
    <EstimatePanel
      key={`${sessionGeneration}:${current.id}`}
      requestNo={current.requestNo}
      equipmentSummary={
        equipmentLabel.value
          ? recordLabel(
              equipmentLabel.value.assetCode,
              equipmentLabel.value.displayName,
              "Thiết bị chưa xác định",
            )
          : undefined
      }
      requestId={current.id}
      equipmentModelId={
        equipmentLabel.value?.modelId || equipmentLabel.value?.model?.id
      }
      allowedActions={current.allowedActions ?? []}
      openDraft={
        draftStart?.id === current.id &&
        draftStart.generation === sessionGeneration
          ? draftStart.sequence
          : 0
      }
      onChange={() => void refreshRequest()}
    />
  );
  const customerView = profile?.userType === "CUSTOMER";
  const overviewTab = useRef<HTMLButtonElement>(null);
  const decisionTab = useRef<HTMLButtonElement>(null);
  const moreActions = useRef<HTMLDetailsElement>(null);
  function openAction(action: string) {
    if (moreActions.current) moreActions.current.open = false;
    setPendingAction(action);
    setActionReason("");
    actionDialog.current?.showModal();
  }
  const requestActions = current && (
    <div className="m1-actions">
      {isManager && current.status === "ACCEPTED" && current.branchId && (
        <QuickDispatch
          key={`${sessionGeneration}:${current.id}`}
          requestId={current.id}
          branchId={current.branchId}
          onChanged={() => void refreshRequest()}
        />
      )}
      <button
        className="request-refresh-action"
        disabled={busy}
        onClick={() => void refreshRequest()}
      >
        {customerView ? (
          <>
            <RefreshCw size={15} aria-hidden="true" /> Làm mới
          </>
        ) : (
          "Làm mới trạng thái"
        )}
      </button>
      {inspectionAllowed && (
        <button
          type="button"
          disabled={busy}
          onClick={() => inspectionDialog.current?.showModal()}
        >
          Tạo lệnh khảo sát
        </button>
      )}
      {current.status === "ACCEPTED" && isManager && (
        <button
          id="request-create-order"
          disabled={busy}
          onClick={() => void createWorkOrder()}
        >
          Tạo lệnh công việc
        </button>
      )}
      {current.allowedActions
        ?.filter((action) => actions.includes(action) && action !== "cancel")
        .map((action) => (
          <button
            id={`request-${action}`}
            disabled={busy}
            key={action}
            onClick={() => openAction(action)}
          >
            {action === "confirm" && profile?.userType !== "CUSTOMER"
              ? "Xác nhận thay khách hàng"
              : (actionLabels[action] ?? action)}
          </button>
        ))}
      {customerView && current.allowedActions?.includes("cancel") && (
        <details
          ref={moreActions}
          className="cr-more"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget))
              e.currentTarget.open = false;
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.currentTarget.open = false;
              e.currentTarget.querySelector("summary")?.focus();
            }
          }}
        >
          <summary aria-label="Thao tác khác">
            <Ellipsis size={19} />
          </summary>
          <button
            id="request-cancel"
            type="button"
            disabled={busy}
            onClick={() => openAction("cancel")}
          >
            Hủy yêu cầu
          </button>
        </details>
      )}
    </div>
  );
  const customerHeader =
    customerView && current ? (
      <header className="customer-request">
        <div className="customer-request-top">
          <div>
            <div className="cr-title">
              <h1>{current.title}</h1>
              <StatusBadge status={current.status} />
            </div>
            <div className="customer-request-meta">
              <strong>{current.requestNo}</strong>
              <span>
                {requestTypeLabels[current.type] ?? current.type}
              </span>
              <time dateTime={current.createdAt}>
                Gửi lúc {formatDate(current.createdAt)}
              </time>
            </div>
          </div>
          {requestActions}
        </div>
        <CustomerRequestProgress
          request={current}
          onReply={() => {
            overviewTab.current?.click();
            requestAnimationFrame(() => {
              const panel = document.querySelector(".customer-info-request");
              (
                panel?.querySelector<HTMLTextAreaElement>(
                  "textarea:placeholder-shown",
                ) ?? panel?.querySelector("textarea")
              )?.focus();
            });
          }}
          onEstimate={() => {
            decisionTab.current?.click();
            decisionTab.current?.focus();
            decisionTab.current?.scrollIntoView({ block: "center" });
          }}
        />
      </header>
    ) : undefined;
  return (
    <Frame
      customHeader={customerHeader}
      title={current?.title ?? "Yêu cầu dịch vụ"}
      eyebrow={current?.requestNo}
      description={
        current ? `Tạo lúc ${formatDate(current.createdAt)}` : undefined
      }
    >
      {data.loading ? (
        <Loading />
      ) : data.error ? (
        <Problem error={data.error} />
      ) : (
        current && (
          <>
            {!customerView && (
              <div className="m1-entity-status">
                <StatusBadge status={current.status} />
                <PriorityBadge priority={current.priority} />
                <span>{requestTypeLabels[current.type] ?? current.type}</span>
              </div>
            )}
            {entry.state?.created && (
              <ServiceNotice title="Biên nhận yêu cầu dịch vụ">
                <p>
                  {current.requestNo} · Đã ghi nhận lúc{" "}
                  {formatDate(current.createdAt)}. Bạn có thể theo dõi phản hồi
                  và bổ sung thông tin ngay trong hồ sơ này.
                </p>
              </ServiceNotice>
            )}
            {!customerView && (
              <ServiceNotice
                title={`Bên cần hành động: ${requestResponsibility(current.status)[0]}`}
              >
                <p>
                  {requestResponsibility(current.status)[1]}. Người kiểm tra bảo
                  hành và người thực hiện công việc được ghi riêng trong lịch
                  sử.
                </p>
              </ServiceNotice>
            )}
            {(current.status === "RESOLVED" ||
              current.status === "CLOSED" ||
              (Boolean(current.resolutionResult) && showRepairResult)) && (
              <RequestCloseoutSummary request={current} />
            )}
            {completedInspection && (
              <ServiceNotice title="Đã hoàn tất khảo sát">
                <p>
                  {current.resolutionSummary ||
                    "Xem báo cáo khảo sát để xác định phạm vi sửa chữa."}
                </p>
                <p>Lập dự toán khi đã xác định được công việc và chi phí.</p>
                <Link to={`/app/work-orders/${completedInspection.id}`}>
                  Mở lệnh {completedInspection.workOrderNo}
                </Link>
              </ServiceNotice>
            )}
            {isManager &&
              showRepairResult &&
              current.resolutionResult === "UNRESOLVED" && (
                <section
                  className="m1-card workshop-outcome-warning"
                  aria-label="Kết quả xử lý trước"
                >
                  <strong>Lần xử lý trước chưa giải quyết được sự cố</strong>
                  <p>
                    {current.resolutionSummary ||
                      "Chưa có tóm tắt kết quả kỹ thuật."}
                  </p>
                  <p>Đọc lệnh liên quan và xác định phương án xử lý tiếp.</p>
                </section>
              )}
            {error ? <Problem error={error} /> : null}
            {intake && (
              <section
                id="request-intake"
                tabIndex={-1}
                aria-label="Tiến trình tiếp nhận"
              >
                <ol className="sd-progress request-intake-progress">
                  {[
                    "Tiếp nhận & thẩm định",
                    "Thống nhất phương án",
                    "Điều phối & theo dõi",
                  ].map((label, index) => (
                    <li
                      key={label}
                      data-state={
                        index < Math.max(0, intake.stage - 1)
                          ? "done"
                          : index === Math.max(0, intake.stage - 1)
                            ? "current"
                            : "pending"
                      }
                      aria-current={
                        index === Math.max(0, intake.stage - 1)
                          ? "step"
                          : undefined
                      }
                    >
                      <span aria-hidden="true">
                        {index < Math.max(0, intake.stage - 1)
                          ? "✓"
                          : index + 1}
                      </span>
                      {label}
                    </li>
                  ))}
                </ol>
                <ServiceNotice title={intake.title}>
                  <p>{intake.detail}</p>
                </ServiceNotice>
              </section>
            )}
            {!customerView && requestActions}
            {inspectionEligible && activeOrders.error && (
              <p role="alert">
                Chưa kiểm tra được lệnh đang mở. Dùng Làm mới trạng thái để thử
                lại.
              </p>
            )}
            {activeOrder && (
              <p>
                <Link to={`/app/work-orders/${activeOrder.id}`}>
                  Mở lệnh đang xử lý {activeOrder.workOrderNo}
                </Link>
              </p>
            )}
            <dialog
              ref={inspectionDialog}
              aria-label="Xác nhận tạo lệnh khảo sát"
            >
              <form method="dialog" className="m1-form">
                <h2>Tạo lệnh khảo sát</h2>
                <p>
                  Xác nhận đã thống nhất phạm vi khảo sát với khách. Sau khảo
                  sát, xem lại yêu cầu để thẩm định và lập dự toán nếu đủ điều
                  kiện.
                </p>
                <div className="m1-actions">
                  <button type="submit">Quay lại</button>
                  <button
                    type="button"
                    disabled={busy || !inspectionAllowed}
                    onClick={() => {
                      inspectionDialog.current?.close();
                      void createWorkOrder("INSPECTION");
                    }}
                  >
                    Xác nhận tạo lệnh
                  </button>
                </div>
              </form>
            </dialog>
            {!customerView && current.status === "PROCESSING" && (
              <p role="status">
                Đang chờ kết quả từ Work Order. Kết quả có thể xuất hiện sau ít
                phút; dùng “Làm mới trạng thái” để kiểm tra.
              </p>
            )}
            {intake && (
              <div className="sd-stack request-intake-panels">
                <div id="request-assessment" tabIndex={-1}>
                  {assessmentPanel}
                </div>
                <div id="request-estimate" tabIndex={-1}>
                  {estimatePanel}
                </div>
              </div>
            )}
            <ServiceSections
              items={[
                {
                  key: "overview",
                  buttonRef: overviewTab,
                  label: customerView ? "Tổng quan" : "Thông tin & trao đổi",
                  content: (
                    <div
                      className={
                        customerView
                          ? "sd-columns request-overview customer-overview"
                          : "sd-columns request-overview"
                      }
                    >
                      <div className="sd-stack request-overview-main">
                        <RequestDescription
                          description={current.description}
                        />
                        {current.infoRequest && (
                          <RequestInformation
                            key={current.id + current.infoRequest.revision}
                            requestId={current.id}
                            info={current.infoRequest}
                            busy={infoSubmitting || busy}
                            onSubmit={
                              customerView &&
                              current.allowedActions.includes("submit-info")
                                ? submitInfoResponse
                                : undefined
                            }
                          />
                        )}
                        {current.resolutionSummary ||
                        current.resolutionResult ? (
                          <ServiceCard title="Kết quả dịch vụ">
                            <p className="request-overview-description">
                              {current.resolutionSummary ||
                                "Chưa có tóm tắt kết quả."}
                            </p>
                            <ServiceFacts
                              items={[
                                {
                                  label: "Kết quả",
                                  value:
                                    serviceLabels[
                                      current.resolutionResult ?? ""
                                    ] ?? "Chưa ghi nhận",
                                },
                                {
                                  label: customerView
                                    ? "Mã phiếu dịch vụ"
                                    : "Lệnh công việc",
                                  value:
                                    current.resolvedWorkOrderNo ||
                                    "Chưa ghi nhận",
                                },
                                {
                                  label: "Hoàn thành lúc",
                                  value: formatDate(
                                    current.resolutionCompletedAt,
                                  ),
                                },
                              ]}
                            />
                            <AttachmentsPanel
                              kind="SERVICE_REQUEST_RESULT"
                              requestId={current.id}
                            />
                          </ServiceCard>
                        ) : (
                          <AttachmentsPanel
                            kind="SERVICE_REQUEST_RESULT"
                            requestId={current.id}
                            standalone
                          />
                        )}
                        <ServiceCard
                          title="Trao đổi"
                          description={
                            customerView
                              ? undefined
                              : "Theo dõi phản hồi và bổ sung thông tin cho yêu cầu này."
                          }
                        >
                          <RequestActivity
                            key={entry.key}
                            id={current.id}
                            version={version}
                            viewerId={customerView ? profile.id : undefined}
                            mode="comments"
                          />
                          {current.allowedActions?.includes("add-comment") ? (
                            <form
                              id="request-comments"
                              className="m1-comment request-comment-composer"
                              onSubmit={addComment}
                            >
                              <label htmlFor="request-comment-content">
                                {customerView
                                  ? "Phản hồi của bạn"
                                  : "Viết bình luận"}
                              </label>
                              <textarea
                                id="request-comment-content"
                                aria-label="Nội dung trao đổi"
                                aria-describedby="request-comment-visibility-help"
                                disabled={busy}
                                required
                                maxLength={5000}
                                rows={customerView ? 2 : 3}
                                value={comment}
                                onChange={(event) =>
                                  setComment(event.target.value)
                                }
                                placeholder={
                                  customerView
                                    ? "Nhập phản hồi gửi nhà cung cấp…"
                                    : "Nhập nội dung trao đổi về yêu cầu…"
                                }
                              />
                              <div className="request-comment-toolbar">
                                {profile?.userType !== "CUSTOMER" &&
                                  profile &&
                                  has(profile.roles, [
                                    "SERVICE_MANAGER",
                                    "DISPATCHER",
                                    "TECHNICIAN",
                                  ]) && (
                                    <label className="request-comment-visibility">
                                      <span>Hiển thị với</span>
                                      <select
                                        aria-label="Phạm vi hiển thị trao đổi"
                                        disabled={busy}
                                        value={visibility}
                                        onChange={(event) =>
                                          setVisibility(
                                            event.target.value as
                                              "CUSTOMER" | "INTERNAL",
                                          )
                                        }
                                      >
                                        <option value="CUSTOMER">
                                          Khách hàng và nhân viên
                                        </option>
                                        <option value="INTERNAL">
                                          Chỉ nội bộ
                                        </option>
                                      </select>
                                    </label>
                                  )}
                                <button
                                  className={
                                    customerView
                                      ? "ws-button ws-button--primary"
                                      : undefined
                                  }
                                  type="submit"
                                  disabled={busy || !comment.trim()}
                                >
                                  {busy
                                    ? "Đang gửi…"
                                    : customerView
                                      ? "Gửi phản hồi"
                                      : "Gửi bình luận"}
                                </button>
                              </div>
                              <p
                                id="request-comment-visibility-help"
                                className="request-comment-help"
                              >
                                {customerView
                                  ? "Người có quyền xem yêu cầu sẽ thấy phản hồi này."
                                  : visibility === "INTERNAL"
                                    ? "Chỉ nhân viên có quyền truy cập yêu cầu thấy bình luận này."
                                    : "Khách hàng và nhân viên có quyền truy cập yêu cầu thấy bình luận này."}
                              </p>
                            </form>
                          ) : (
                            <p>Chỉ xem trao đổi theo quyền hiện tại.</p>
                          )}
                        </ServiceCard>
                      </div>
                      <aside
                        className="sd-stack request-overview-aside"
                        aria-label="Thông tin liên quan đến yêu cầu"
                      >
                        {!customerView && (
                          <ServiceCard title="Thông tin yêu cầu">
                            <ServiceFacts
                              items={[
                                {
                                  label: "Trạng thái",
                                  value: (
                                    <StatusBadge status={current.status} />
                                  ),
                                },
                                {
                                  label: "Ưu tiên",
                                  value: (
                                    <PriorityBadge
                                      priority={current.priority}
                                    />
                                  ),
                                },
                                {
                                  label: "Loại yêu cầu",
                                  value:
                                    requestTypeLabels[current.type] ??
                                    current.type,
                                },
                                {
                                  label: "Bảo hành khi xét duyệt",
                                  value: current.warrantyCheck?.result ? (
                                    <StatusBadge
                                      status={current.warrantyCheck.result}
                                    />
                                  ) : (
                                    "Chưa kiểm tra"
                                  ),
                                },
                                {
                                  label: "Thời điểm gửi",
                                  value: formatDate(current.createdAt),
                                },
                              ]}
                            />
                          </ServiceCard>
                        )}
                        <ServiceCard title="Thiết bị liên quan">
                          <Link
                            className="m1-equipment-link"
                            to={`${profile?.userType === "CUSTOMER" ? "/portal" : "/app"}/equipment/${current.equipmentId}`}
                          >
                            <span
                              className="m1-entity-avatar"
                              aria-hidden="true"
                            >
                              <Boxes size={19} />
                            </span>
                            <span>
                              <strong>
                                {equipmentLabel.value?.displayName ||
                                  equipmentLabel.value?.model?.name ||
                                  equipmentLabel.value?.assetCode ||
                                  "Mở hồ sơ thiết bị"}
                              </strong>
                              <small>
                                Xem hồ sơ thiết bị{" "}
                                <ChevronRight size={14} aria-hidden="true" />
                              </small>
                            </span>
                          </Link>
                          {equipmentLabel.loading ? (
                            <Loading />
                          ) : equipmentLabel.error ? (
                            <Problem error={equipmentLabel.error} />
                          ) : (
                            <ServiceFacts
                              items={[
                                {
                                  label: "Mã thiết bị",
                                  value:
                                    equipmentLabel.value?.assetCode ||
                                    "Chưa ghi nhận",
                                },
                                {
                                  label: "Số sê-ri",
                                  value:
                                    equipmentLabel.value?.serialNumber ||
                                    "Chưa ghi nhận",
                                },
                                ...(customerView
                                  ? [
                                      {
                                        label: "Cơ sở",
                                        value: (
                                          <RelatedName
                                            area="organization"
                                            initial={
                                              equipmentLabel.value?.siteDisplay
                                                ?.name
                                            }
                                            path={
                                              equipmentLabel.value
                                                ?.customerSiteId
                                                ? `/sites/${equipmentLabel.value.customerSiteId}`
                                                : null
                                            }
                                            fallback="Chưa có tên cơ sở"
                                          />
                                        ),
                                      },
                                      {
                                        label: "Vị trí lắp đặt",
                                        value:
                                          equipmentLabel.value?.locationDisplay
                                            ?.name || "Chưa có thông tin",
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          )}
                        </ServiceCard>
                        {customerView && (
                          <ServiceCard title="Thông tin dịch vụ">
                            <ServiceFacts
                              items={[
                                {
                                  label: "Mức ưu tiên",
                                  value: (
                                    <PriorityBadge
                                      priority={current.priority}
                                    />
                                  ),
                                },
                                {
                                  label: "Chi nhánh phụ trách",
                                  value: current.branchId
                                    ? "Đã phân bổ"
                                    : "Chờ phân bổ",
                                },
                                ...(current.warrantyCheck?.result
                                  ? [
                                      {
                                        label: "Bảo hành khi xét duyệt",
                                        value: (
                                          <StatusBadge
                                            status={
                                              current.warrantyCheck.result
                                            }
                                          />
                                        ),
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </ServiceCard>
                        )}
                        {current.onsite && customerView && (
                          <OnsiteSummary
                            key={version}
                            requestId={current.id}
                            embedded
                          />
                        )}
                        {profile?.roles.includes("SERVICE_MANAGER") && (
                          <RequestLinkedOrders
                            key={current.id}
                            requestId={current.id}
                          />
                        )}
                      </aside>
                    </div>
                  ),
                },
                {
                  key: "decision",
                  buttonRef: decisionTab,
                  label: customerView
                    ? "Chi phí & bảo hành"
                    : intake
                      ? "Hồ sơ & chính sách"
                      : "Bảo hành & dự toán",
                  content: (
                    <div className="sd-stack request-policy-section">
                      <RequestDossierExtras
                        equipmentId={current.equipmentId}
                        requestId={current.id}
                        revision={version}
                      />
                      {current.resolutionChecklist && (
                        <ServiceCard title="Kết quả công việc đã công bố">
                          <ul className="request-resolution-checklist">
                            {current.resolutionChecklist.map((item) => (
                              <li key={item.itemId}>
                                <span>{item.title}</span>
                                <span className="ws-pill">
                                  {serviceLabels[item.status] ?? item.status}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </ServiceCard>
                      )}
                      {!intake && (
                        <>
                          {assessmentPanel}
                          {estimatePanel}
                        </>
                      )}
                    </div>
                  ),
                },
                {
                  key: "history",
                  label: customerView ? "Lịch sử" : "Lịch sử xử lý",
                  content: (
                    <ServiceCard
                      title="Lịch sử xử lý"
                      description="Các lần chuyển trạng thái và lý do được ghi nhận cho yêu cầu."
                    >
                      <RequestActivity
                        id={current.id}
                        version={version}
                        mode="history"
                      />
                    </ServiceCard>
                  ),
                },
              ]}
            />
            <ServiceQualityPanel key={current.status} requestId={current.id} />
            <dialog
              ref={actionDialog}
              aria-labelledby="request-action-title"
              onCancel={(event) => {
                if (busy) event.preventDefault();
                else setPendingAction("");
              }}
            >
              <form
                className="m1-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(pendingAction);
                }}
              >
                <h2 id="request-action-title">
                  {pendingAction === "confirm" &&
                  profile?.userType !== "CUSTOMER"
                    ? "Xác nhận thay khách hàng"
                    : (actionLabels[pendingAction] ?? "Xác nhận thao tác")}
                </h2>
                {pendingAction === "confirm" && (
                  <div className="workshop-next">
                    <strong>
                      {profile?.userType === "CUSTOMER"
                        ? "Bạn đang xác nhận kết quả được công bố"
                        : "Thao tác được ghi dưới tài khoản nhân viên của bạn"}
                    </strong>
                    <p>
                      {current.resolutionResult === "PARTIALLY_RESOLVED"
                        ? "Kết quả hiện chỉ xử lý một phần. Làm rõ phần chưa giải quyết trước khi xác nhận."
                        : "Đối chiếu kết quả và phạm vi đã đồng ý trước khi khép yêu cầu."}
                    </p>
                    {profile?.userType !== "CUSTOMER" && (
                      <p>
                        Ghi người đồng ý, kênh phản hồi và căn cứ xác nhận trong
                        mục trao đổi của hồ sơ trước khi xác nhận thay khách.
                        Việc bạn bấm nút không phải bằng chứng khách tự xác
                        nhận.
                      </p>
                    )}
                  </div>
                )}
                <p>
                  {pendingAction === "reject" || pendingAction === "cancel"
                    ? "Thao tác sẽ dừng xử lý yêu cầu theo quy tắc hiện tại và được ghi vào lịch sử. Kiểm tra thông tin trước khi xác nhận."
                    : "Thay đổi này được ghi vào lịch sử yêu cầu. Các bước tiếp theo phụ thuộc vào trạng thái mới nhất."}
                </p>
                {["reject", "request-info", "reopen", "cancel"].includes(
                  pendingAction,
                ) && (
                  <label>
                    Lý do{" "}
                    {pendingAction !== "cancel"
                      ? "(bắt buộc)"
                      : "(khuyến nghị)"}
                    <textarea
                      required={pendingAction !== "cancel"}
                      rows={4}
                      maxLength={2000}
                      value={actionReason}
                      onChange={(event) => setActionReason(event.target.value)}
                    />
                  </label>
                )}
                {error ? <Problem error={error} /> : null}
                <div className="m1-actions">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      actionDialog.current?.close();
                      setPendingAction("");
                    }}
                  >
                    Quay lại
                  </button>
                  <button
                    disabled={
                      busy ||
                      (["reject", "request-info", "reopen"].includes(
                        pendingAction,
                      ) &&
                        !actionReason.trim())
                    }
                  >
                    {busy ? "Đang xử lý…" : "Xác nhận"}
                  </button>
                </div>
              </form>
            </dialog>
          </>
        )
      )}
    </Frame>
  );
}

function Message({ code, title }: { code: string; title: string }) {
  return (
    <div className="m1-card">
      <h1>
        {code} · {title}
      </h1>
      <Link to="/">Về trang chính</Link>
    </div>
  );
}
const tenantRoles = [
  "TENANT_ADMIN",
  "SERVICE_MANAGER",
  "DISPATCHER",
  "TECHNICIAN",
  "INVENTORY_STAFF",
];
import { MemberEquipment } from "./routes/SiteMembers";
function SiteHome() {
  const { search } = useLocation();
  return new URLSearchParams(search).has("equipment") ? (
    <Navigate replace to={"/portal/site-info" + search} />
  ) : (
    <DashboardPage />
  );
}
function LegacySitePage() {
  const { profile } = useSession();
  const { pathname, search } = useLocation();
  if (
    pathname === "/portal/site-equipment" &&
    profile?.roles.includes("CUSTOMER_ADMIN")
  ) {
    const id = new URLSearchParams(search).get("equipment");
    return id ? (
      <SiteEquipment key={id} id={id} />
    ) : (
      <Navigate replace to="/portal/equipment" />
    );
  }
  if (
    pathname === "/portal/members" &&
    profile?.roles.includes("CUSTOMER_ADMIN")
  )
    return <UsersPage />;
  return (
    <Navigate
      replace
      to={
        "/portal/site-info" +
        search +
        (pathname === "/portal/members"
          ? "#section=users"
          : "#section=equipment")
      }
    />
  );
}
const customerRoles = ["CUSTOMER_ADMIN", "CUSTOMER_USER"];
function HistoryFeedPageRoute() {
  const { id } = useParams();
  return <HistoryFeedPage equipmentId={id} />;
}
function PortalMaintenanceRoute({ legacy = false }: { legacy?: boolean }) {
  const [params] = useSearchParams();
  if (legacy) {
    const next = new URLSearchParams(params);
    next.set("tab", "history");
    return <Navigate replace to={`/portal/maintenance?${next}`} />;
  }
  return params.get("tab") === "history" ? (
    <MaintenanceHistoryPage />
  ) : (
    <LiveMaintenancePage />
  );
}
function EquipmentMaintenanceHistoryRoute() {
  const { id } = useParams();
  return <MaintenanceHistoryPage equipmentId={id} />;
}
const workspaceRoutes: { path: string; element: ReactNode; roles: string[] }[] =
  [
    { path: "/app/dashboard", element: <DashboardPage />, roles: tenantRoles },
    {
      path: "/app/customers",
      element: <CustomerDirectoryPage />,
      roles: menu[0].roles,
    },
    {
      path: "/app/customers/new",
      element: <Navigate to="/app/customers" replace />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/customers/:id",
      element: <CustomerWorkspacePage />,
      roles: menu[0].roles,
    },
    {
      path: "/app/equipment-models/:id",
      element: <EquipmentCatalogueRedirect />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/service-catalogue",
      element: <ServiceCataloguePage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-models",
      element: <EquipmentCatalogueRedirect />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-registrations",
      element: <EquipmentListRedirect />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/bulk-handovers",
      element: <Navigate to="/app/equipment?import=1" replace />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/public-qr-inquiries",
      element: <PublicQrInquiriesPage />,
      roles: ["SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment/:id/public-qr",
      element: <PublicQrSettingsPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-handovers/*",
      element: <Navigate to="/app/equipment" replace />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-registrations/new",
      element: <Navigate to="/app/equipment?import=1" replace />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-registrations/:id",
      element: <EquipmentRegistrationPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    { path: "/app/equipment", element: <EquipmentPage />, roles: tenantRoles },
    {
      path: "/app/equipment/:id",
      element: <DossierPage />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/timeline",
      element: <HistoryFeedPageRoute />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/service-requests",
      element: <EquipmentFeedPage kind="service-requests" />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/work-orders",
      element: <EquipmentFeedPage kind="work-orders" />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/maintenance-plans",
      element: <EquipmentFeedPage kind="maintenance-plans" />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/maintenance-tasks",
      element: <EquipmentFeedPage kind="maintenance-tasks" />,
      roles: tenantRoles,
    },
    {
      path: "/app/equipment/:id/maintenance-history",
      element: <EquipmentMaintenanceHistoryRoute />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/equipment-history",
      element: <HistoryFeedPage />,
      roles: tenantRoles,
    },
    {
      path: "/app/models/:id/history",
      element: <ResourceHistoryPage kind="model" />,
      roles: tenantRoles,
    },
    {
      path: "/app/warranties/:id/history",
      element: <ResourceHistoryPage kind="warranty" />,
      roles: tenantRoles,
    },
    {
      path: "/app/service-requests",
      element: <RequestsPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER", "TECHNICIAN"],
    },
    {
      path: "/app/service-requests/new",
      element: <NewRequestPage />,
      roles: [],
    },
    {
      path: "/app/service-requests/:id",
      element: <RequestDetailRoute />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER", "TECHNICIAN"],
    },
    {
      path: "/app/work-orders",
      element: <WorkOrderListPage />,
      roles: tenantRoles,
    },
    {
      path: "/app/work-orders/:id",
      element: <WorkOrderPage />,
      roles: tenantRoles,
    },
    {
      path: "/app/technicians",
      element: <LiveTechniciansPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
    },
    {
      path: "/app/technicians/:id",
      element: <TechnicianPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
    },
    {
      path: "/app/maintenance",
      element: <LiveMaintenancePage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
    },
    {
      path: "/app/maintenance-history",
      element: <MaintenanceHistoryPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/maintenance/:id",
      element: <MaintenanceRecordPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"],
    },
    {
      path: "/app/inventory/parts",
      element: <Navigate to="/app/inventory/warehouses" replace />,
      roles: [
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "TECHNICIAN",
        "INVENTORY_STAFF",
      ],
    },
    {
      path: "/app/inventory/parts/:id",
      element: <Navigate to="/app/inventory/warehouses" replace />,
      roles: [
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "TECHNICIAN",
        "INVENTORY_STAFF",
      ],
    },
    {
      path: "/app/inventory/warehouses",
      element: <InventoryWarehousesPage />,
      roles: [
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "TECHNICIAN",
        "INVENTORY_STAFF",
      ],
    },
    {
      path: "/app/organization/attention",
      element: <TenantAttention />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/inventory/warehouses/:warehouseId",
      element: <InventoryWarehousePage />,
      roles: [
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "TECHNICIAN",
        "INVENTORY_STAFF",
      ],
    },
    {
      path: "/app/inventory/warehouses/:warehouseId/parts/:id",
      element: <InventoryPartPage />,
      roles: [
        "TENANT_ADMIN",
        "SERVICE_MANAGER",
        "TECHNICIAN",
        "INVENTORY_STAFF",
      ],
    },
    {
      path: "/app/inventory/requests",
      element: <PartRequestQueue />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "INVENTORY_STAFF"],
    },
    {
      path: "/app/inventory/requests/:kind/:id",
      element: <PartRequestDetail />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER", "INVENTORY_STAFF"],
    },
    {
      path: "/app/inventory/transactions",
      element: <InventoryTransactionsRoute />,
      roles: ["TENANT_ADMIN", "INVENTORY_STAFF"],
    },
    {
      path: "/app/organization/company",
      element: <PortalCompanyPage />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/service-branches",
      element: <BranchAllocationPage />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/branches/:id",
      element: <TenantBranchDetail />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/branches",
      element: <BranchesPage />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/customers/:id/representative",
      element: <CustomerRepresentative />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/activity",
      element: <TenantLog />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/users",
      element: <UsersPage />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/organization/users/new",
      element: <Navigate to="/app/organization/users?add=staff" replace />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/app/reports",
      element: <WorkOrderReportsPage />,
      roles: ["TENANT_ADMIN", "SERVICE_MANAGER"],
    },
    {
      path: "/app/notifications",
      element: <NotificationInbox />,
      roles: tenantRoles,
    },
    {
      path: "/app/settings",
      element: <UnavailablePage type="settings" />,
      roles: tenantRoles,
    },
    { path: "/admin", element: <DashboardPage />, roles: ["PLATFORM_ADMIN"] },
    {
      path: "/admin/dashboard",
      element: <DashboardPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenants",
      element: <TenantListPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenants/new",
      element: <TenantCreatePage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenants/:id",
      element: <TenantDetailPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenants/:tenantId/customers/:customerId",
      element: <Navigate to="/admin/tenants" replace />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenants/:tenantId/contracts/:contractId",
      element: <TenantContractDetailPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/notifications",
      element: <NotificationInbox />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/audit-logs",
      element: <PlatformAuditPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/plans",
      element: <PlatformPlansPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/contracts",
      element: <PlatformContractsPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/registration-requests",
      element: <RegistrationRequestsPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/registration-requests/:id",
      element: <RegistrationRequestDetail />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/app/subscription",
      element: <TenantSubscriptionPage />,
      roles: ["TENANT_ADMIN"],
    },
    {
      path: "/admin/upgrade-requests",
      element: <PlatformUpgradeRequestsPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/usage",
      element: <PlatformUsagePage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/admin/tenant-admins",
      element: <PlatformAdminsPage />,
      roles: ["PLATFORM_ADMIN"],
    },
    {
      path: "/portal/member",
      element: <DashboardPage />,
      roles: ["CUSTOMER_USER"],
    },
    {
      path: "/portal/member/equipment",
      element: <MemberEquipment />,
      roles: ["CUSTOMER_USER"],
    },
    {
      path: "/portal/members",
      element: <LegacySitePage />,
      roles: ["CUSTOMER_SITE_MANAGER", "CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/site-info",
      element: <ManagedSitePage />,
      roles: ["CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/site",
      element: <SiteHome />,
      roles: ["CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/site-equipment",
      element: <LegacySitePage />,
      roles: ["CUSTOMER_SITE_MANAGER", "CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/issues",
      element: <IssueInbox />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER", "CUSTOMER_USER"],
    },
    { path: "/portal", element: <DashboardPage />, roles: customerRoles },
    {
      path: "/portal/equipment",
      element: <EquipmentPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/equipment/:id",
      element: <DossierPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/equipment/:id/timeline",
      element: <HistoryFeedPageRoute />,
      roles: customerRoles,
    },
    {
      path: "/portal/equipment/:id/service-requests",
      element: <EquipmentFeedPage kind="service-requests" />,
      roles: customerRoles,
    },
    {
      path: "/portal/equipment/:id/work-orders",
      element: <EquipmentFeedPage kind="work-orders" />,
      roles: customerRoles,
    },
    {
      path: "/portal/equipment/:id/maintenance-plans",
      element: <EquipmentFeedPage kind="maintenance-plans" />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/equipment/:id/maintenance-tasks",
      element: <EquipmentFeedPage kind="maintenance-tasks" />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/equipment/:id/maintenance-history",
      element: <EquipmentMaintenanceHistoryRoute />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/equipment-history",
      element: <HistoryFeedPage />,
      roles: customerRoles,
    },
    {
      path: "/portal/warranties/:id/history",
      element: <ResourceHistoryPage kind="warranty" />,
      roles: customerRoles,
    },
    {
      path: "/portal/requests",
      element: <RequestsPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/requests/new",
      element: <NewRequestPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/requests/:id",
      element: <RequestDetailPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/maintenance",
      element: <PortalMaintenanceRoute />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/maintenance-history",
      element: <PortalMaintenanceRoute legacy />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/maintenance/:id",
      element: <MaintenanceRecordPage />,
      roles: ["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/company",
      element: <PortalCompanyPage />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/locations",
      element: <PortalLocationsPage />,
      roles: customerRoles,
    },
    {
      path: "/portal/locations/:siteId",
      element: <PortalBranchDetailPage />,
      roles: customerRoles,
    },
    {
      path: "/portal/notifications",
      element: <NotificationInbox />,
      roles: [...customerRoles, "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/equipment-handovers/*",
      element: <Navigate to="/portal/equipment" replace />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/profile",
      element: <ProfilePage />,
      roles: [...customerRoles, "CUSTOMER_SITE_MANAGER"],
    },
    {
      path: "/portal/users",
      element: <UsersPage />,
      roles: ["CUSTOMER_ADMIN"],
    },
    {
      path: "/portal/users/invite",
      element: <UsersPage inviting />,
      roles: ["CUSTOMER_ADMIN"],
    },
    { path: "/app/profile", element: <ProfilePage />, roles: tenantRoles },
    {
      path: "/admin/profile",
      element: <ProfilePage />,
      roles: ["PLATFORM_ADMIN"],
    },
  ];
function Authenticated() {
  const navigate = useNavigate();
  const { profile } = useSession();
  const location = useLocation();
  if (!profile) {
    const target =
      loginPathForArea(getSessionArea()) +
      "?next=" +
      encodeURIComponent(location.pathname + location.search + location.hash);
    return <Navigate to={target} replace />;
  }
  const showIssues =
    profile.userType === "CUSTOMER" &&
    location.pathname === "/portal/issues" &&
    (location.state?.issueBackground ||
      new URLSearchParams(location.search).get("id"));
  const background = showIssues ? location.state?.issueBackground : undefined;
  return profile.roles.includes("CUSTOMER_USER") &&
    ![
      "/portal/member",
      "/portal/member/equipment",
      "/portal/issues",
      "/portal/profile",
      "/portal/notifications",
    ].includes(location.pathname) &&
    !/^\/portal\/qr\/[^/]+\/secure$/.test(location.pathname) ? (
    <Navigate replace to="/portal/member" />
  ) : profile.roles.includes("CUSTOMER_SITE_MANAGER") &&
    !/^\/portal\/(requests|maintenance|maintenance-history|equipment)(\/|$)/.test(
      location.pathname,
    ) &&
    !/^\/portal\/qr\/[^/]+\/secure$/.test(location.pathname) &&
    ![
      "/portal/members",
      "/portal/site-info",
      "/portal/site",
      "/portal/site-equipment",
      "/portal/issues",
      "/portal/profile",
      "/portal/notifications",
    ].includes(location.pathname) ? (
    <Navigate replace to="/portal/site" />
  ) : (
    <Layout key={getSessionGeneration()}>
      <Routes
        location={showIssues ? (background ?? home(profile.roles)) : location}
      >
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route
          path="/admin/403"
          element={<Message code="403" title="Không có quyền truy cập" />}
        />
        <Route path="/demo" element={<DemoPage />} />
        {workspaceRoutes.map((item) => (
          <Route
            key={item.path}
            path={item.path}
            element={<Gate roles={item.roles}>{item.element}</Gate>}
          />
        ))}
        <Route
          path="/"
          element={<Navigate to={home(profile.roles)} replace />}
        />
        <Route
          path="/tenants"
          element={
            <Gate roles={menu[3].roles}>
              <TenantListPage />
            </Gate>
          }
        />
        <Route
          path="/customers"
          element={
            <Gate roles={menu[0].roles}>
              <CustomersPage />
            </Gate>
          }
        />
        <Route
          path="/customers/:id"
          element={
            <Gate roles={menu[0].roles}>
              <CustomerWorkspacePage />
            </Gate>
          }
        />
        <Route
          path="/equipment"
          element={
            <Gate roles={menu[1].roles}>
              <EquipmentPage />
            </Gate>
          }
        />
        <Route
          path="/equipment/:id"
          element={
            <Gate roles={menu[1].roles}>
              <DossierPage />
            </Gate>
          }
        />
        <Route
          path="/requests"
          element={
            <Gate roles={menu[2].roles}>
              <RequestsPage />
            </Gate>
          }
        />
        <Route
          path="/requests/new"
          element={
            <Gate roles={creators}>
              <NewRequestPage />
            </Gate>
          }
        />
        <Route
          path="/requests/:id"
          element={
            <Gate roles={menu[2].roles}>
              <RequestDetailRoute />
            </Gate>
          }
        />
        <Route
          path="/users/invite"
          element={
            <Gate roles={["TENANT_ADMIN"]}>
              <Navigate to="/app/organization/users?add=staff" replace />
            </Gate>
          }
        />
        <Route
          path="/portal/qr/:token/secure"
          element={
            <Gate roles={[...menu[1].roles, "CUSTOMER_SITE_MANAGER"]}>
              <QrPage />
            </Gate>
          }
        />
        <Route
          path="/403"
          element={<Message code="403" title="Không có quyền truy cập" />}
        />
        <Route
          path="*"
          element={<Message code="404" title="Không tìm thấy trang" />}
        />
      </Routes>
      {showIssues && (
        <Gate
          roles={["CUSTOMER_ADMIN", "CUSTOMER_SITE_MANAGER", "CUSTOMER_USER"]}
        >
          <IssueInbox
            key={location.key}
            closeDialog={() => {
              if (background) navigate(-1);
              else navigate(home(profile.roles), { replace: true });
            }}
          />
        </Gate>
      )}
    </Layout>
  );
}
function Content() {
  const { setProfile } = useSession();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    restoreSession()
      .then((profile) => {
        if (active) setProfile(profile);
      })
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [setProfile]);
  return !ready ? (
    <div className="m1-login">
      <Loading />
    </div>
  ) : (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/platform/login" element={<LoginPage area="platform" />} />
      <Route
        path="/platform/forgot-password"
        element={<ForgotPasswordPage />}
      />
      <Route path="/platform/activate" element={<ActivatePage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route
        path="/reset-reissued-password"
        element={<ReissuedPasswordPage />}
      />
      {WorkshopDesignStudio && (
        <Route
          path="/design/workshop"
          element={
            <Suspense fallback={<Loading />}>
              <WorkshopDesignStudio />
            </Suspense>
          }
        />
      )}
      <Route path="/activate" element={<ActivatePage />} />
      <Route path="/portal/qr/:token" element={<PublicQrLandingPage />} />
      <Route path="/*" element={<Authenticated />} />
    </Routes>
  );
}
export default function App() {
  const location = useLocation();
  const crossing = sessionAreaForPath(location.pathname) !== getSessionArea();
  useEffect(() => {
    // A fresh document selects the matching token store before any private route mounts.
    if (crossing)
      window.location.replace(
        location.pathname + location.search + location.hash,
      );
  }, [crossing, location.pathname, location.search, location.hash]);
  if (crossing) return <Loading />;
  return (
    <SessionProvider>
      <Suspense fallback={<Loading />}>
        <Routes>
          <Route path="/" element={<PublicHomePage />} />
          <Route path="/pricing" element={<PublicPricingPage />} />
          <Route path="/register" element={<PublicRegistrationPage />} />
          <Route path="/data-policy" element={<PublicDataPolicyPage />} />
          <Route path="/*" element={<Content />} />
        </Routes>
      </Suspense>
    </SessionProvider>
  );
}
