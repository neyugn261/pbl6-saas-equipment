import { maintenanceLabel } from "../equipment/maintenance-label";
import { useSupportRequest } from "../../routes/use-support-request";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { Link, Navigate, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Eye,
  Info,
  Plus,
  RefreshCw,
  Users,
  Wrench,
} from "lucide-react";
import { useSession, getSessionGeneration } from "../../auth/session";
import { api } from "../../api/client";
import type { Page } from "../../types/domain";
import { PriorityBadge } from "../../components/Badges";
import {
  recordAge,
  requestResponsibility,
  serviceLabels,
  workOrderNextStep,
} from "./service-detail-data";
import { maintenanceDates } from "./calendar-preview";
import HistoryTable from "./HistoryTable";
import TechnicianSkillsButton from "./TechnicianSkillsButton";
import MaintenanceAdjustmentButton from "./MaintenanceAdjustmentButton";
import "./maintenance-and-skills.css";
import { MaintenancePlanningPanel } from "./MaintenancePlanningPanel";
import TableToolbar from "./TableToolbar";
import {
  Badge,
  DataState,
  EmptyState,
  EntityPicker,
  EquipmentIdentity,
  NextStep,
  PageHeading,
  Pagination,
  RelatedName,
} from "./WorkspaceUI";
import {
  asRow,
  formatDate,
  statusNames,
  useWorkspaceData,
  value,
  type Row,
} from "./workspace-data";

const workStatuses = [
  "CREATED",
  "ASSIGNED",
  "ACCEPTED",
  "TRAVELLING",
  "IN_PROGRESS",
  "ON_HOLD",
  "COMPLETED",
  "CANCELLED",
];
function useListQuery() {
  const [params, setParams] = useSearchParams();
  const rawPage = Number(params.get("page") || 1);
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [revision, setRevision] = useState(0);
  function change(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("page");
    next.delete("preview");
    next.delete("focus");
    next.delete("view");
    Object.entries(values).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    setParams(next);
  }
  return {
    params,
    page,
    revision,
    change,
    refresh: () => setRevision((v) => v + 1),
    turnPage: (page: number) =>
      setParams((previous) => {
        const next = new URLSearchParams(previous);
        next.set("page", String(page));
        next.delete("focus");
        next.delete("preview");
        next.delete("view");
        return next;
      }),
  };
}
function StatusSelect({
  options,
  current,
  onChange,
  labels = {},
}: {
  options: string[];
  current: string;
  onChange: (value: string) => void;
  labels?: Record<string, string>;
}) {
  return (
    <select
      aria-label="Trạng thái"
      value={current}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">Tất cả trạng thái</option>
      {options.map((key) => (
        <option key={key} value={key}>
          {labels[key] ??
            (key.includes(",")
              ? "Nhóm trạng thái đã chọn"
              : (statusNames[key] ?? key))}
        </option>
      ))}
    </select>
  );
}
function Refresh({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="ws-button ws-button--secondary"
      onClick={onClick}
    >
      <RefreshCw size={15} />
      Làm mới
    </button>
  );
}
// Same result set, filters and detail routes as the table. Only the selected
// record mounts lookups for its equipment and customer.
function ServiceQueue({
  enabled,
  orders = false,
  rows,
  children,
}: {
  enabled: boolean;
  orders?: boolean;
  rows: Row[];
  children: ReactNode;
}) {
  const [params, setParams] = useSearchParams();
  const selected = useRef<HTMLButtonElement>(null);
  const focus = params.get("focus");
  useEffect(() => {
    const button = selected.current;
    const list = button?.parentElement;
    if (!focus || !list || !button) return;
    const offset = button.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (offset.top < bounds.top || offset.bottom > bounds.bottom)
      list.scrollTop += offset.top - bounds.top;
    if (offset.left < bounds.left || offset.right > bounds.right)
      list.scrollLeft += offset.left - bounds.left;
  }, [focus, rows, enabled, params]);
  if (!enabled || !rows.length) return children;
  const table =
    params.get("layout") === "table" || params.get("view") === "list";
  const base = orders ? "/app/work-orders" : "/app/service-requests";
  function update(key: string, val: string) {
    const next = new URLSearchParams(params);
    if (key === "layout" && next.get("view") === "list") next.delete("view");
    next.set(key, val);
    setParams(next, { replace: true });
  }
  const row = rows.find((item) => item.id === focus) ?? rows[0];
  const code = (item: Row) => value(orders ? item.workOrderNo : item.requestNo);
  const follow = asRow(row.followUp);
  const [role, task] = requestResponsibility(row.status);
  const intakeTask =
    row.type === "MAINTENANCE" && row.status === "NEW"
      ? "Kiểm tra nhu cầu bảo trì và thời gian khách đề nghị."
      : task;
  const [title, description] = orders
    ? workOrderNextStep(row)
    : [
        serviceLabels[String(follow.responsibleRole)] ?? role,
        value(follow.nextAction, intakeTask),
      ];
  const href = base + "/" + row.id;
  const returnTo = base + (params.size ? "?" + params : "");
  const technician = row.currentTechnicianId
    ? value(row.currentTechnicianName, "Đã phân công")
    : "Chưa phân công";
  const label = (item: Row) =>
    !orders && item.status === "ACCEPTED" ? "Đã tiếp nhận" : undefined;
  return (
    <>
      <div className="sq-switch">
        <strong>
          {rows.length} {orders ? "lệnh" : "yêu cầu"} trên trang
        </strong>
        <div role="group" aria-label="Cách hiển thị">
          <button
            type="button"
            aria-pressed={!table}
            onClick={() => update("layout", "queue")}
          >
            Hàng chờ
          </button>
          <button
            type="button"
            aria-pressed={table}
            onClick={() => update("layout", "table")}
          >
            Bảng
          </button>
        </div>
      </div>
      {table ? (
        children
      ) : (
        <div className="sq-split">
          <div
            className="sq-list"
            role="group"
            aria-label={orders ? "Chọn lệnh công việc" : "Chọn yêu cầu"}
          >
            {rows.map((item) => (
              <button
                type="button"
                key={String(item.id)}
                ref={item === row ? selected : undefined}
                aria-pressed={item === row}
                onClick={() => update("focus", String(item.id))}
              >
                <span className="sq-line">
                  <b>{code(item)}</b>
                  <Badge status={item.status} label={label(item)} />
                </span>
                <strong>{value(item.title)}</strong>
                <span className="sq-line">
                  <span>
                    {orders
                      ? workOrderNextStep(item)[0]
                      : formatDate(item.createdAt, true)}
                  </span>
                  {["HIGH", "URGENT"].includes(String(item.priority)) && (
                    <PriorityBadge priority={String(item.priority)} />
                  )}
                </span>
              </button>
            ))}
          </div>
          <article className="sq-focus" aria-live="polite" key={String(row.id)}>
            <div className="sq-line">
              <span>
                {code(row)} ·{" "}
                {serviceLabels[String(row.type)] ?? value(row.type)}
              </span>
              <PriorityBadge priority={String(row.priority ?? "NORMAL")} />
            </div>
            <h2>{value(row.title)}</h2>
            <p className="sq-customer">
              <RelatedName
                area="organization"
                path={row.customerId ? "/customers/" + row.customerId : null}
                initial={row.customerName}
              />
            </p>
            {Boolean(row.description) && (
              <p className="sq-text">{value(row.description)}</p>
            )}
            <div className="sq-next">
              <div>
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
              <Link className="ws-button" state={{ returnTo }} to={href}>
                {orders
                  ? "Mở lệnh"
                  : ["CLOSED", "CANCELLED", "REJECTED"].includes(
                        String(row.status),
                      )
                    ? "Xem hồ sơ"
                    : row.status === "PROCESSING"
                      ? "Theo dõi yêu cầu"
                      : "Xử lý yêu cầu"}{" "}
                <ArrowRight size={16} />
              </Link>
            </div>
            <dl className="sq-facts">
              <div>
                <dt>Thiết bị</dt>
                <dd>
                  <EquipmentIdentity
                    equipmentId={row.equipmentId}
                    showCurrentSite={!orders}
                  />
                </dd>
              </div>
              {orders ? (
                <>
                  <div>
                    <dt>Địa điểm thực hiện</dt>
                    <dd>
                      {[row.siteAddress, row.currentRoom]
                        .filter(Boolean)
                        .join(" · ") || "Chưa có địa chỉ"}
                    </dd>
                  </div>
                  <div>
                    <dt>Kỹ thuật viên</dt>
                    <dd>{technician}</dd>
                  </div>
                  <div>
                    <dt>Lịch dự kiến</dt>
                    <dd>
                      {row.scheduledStart
                        ? formatDate(row.scheduledStart, true)
                        : "Chưa lên lịch"}
                    </dd>
                  </div>
                </>
              ) : (
                <div>
                  <dt>Gửi lúc</dt>
                  <dd>{formatDate(row.createdAt, true)}</dd>
                  {Boolean(row.resolutionResult) && (
                    <dd>{serviceLabels[String(row.resolutionResult)]}</dd>
                  )}
                </div>
              )}
            </dl>
          </article>
        </div>
      )}
    </>
  );
}

export function WorkspaceWorkOrdersPage() {
  const { profile } = useSession(),
    manager =
      profile?.userType === "TENANT_STAFF" &&
      profile.roles.includes("SERVICE_MANAGER"),
    query = useListQuery();
  const technician =
    profile?.roles.includes("TECHNICIAN") &&
    !profile.roles.some((role) =>
      ["TENANT_ADMIN", "SERVICE_MANAGER", "DISPATCHER"].includes(role),
    );
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: "20",
  });
  const filterKeys = [
    "q",
    "status",
    "priority",
    "type",
    "technicianId",
    "customerId",
    "equipmentId",
    "serviceRequestId",
    "branchId",
    "unallocated",
    "scheduledFrom",
    "scheduledTo",
    "sort",
  ];
  for (const key of filterKeys)
    if (query.params.get(key)) params.set(key, query.params.get(key)!);
  if (technician) params.set("mine", "true");
  const state = useWorkspaceData<Page<Row>>(
    "workorders",
    `/work-orders?${params}`,
    query.revision,
  );
  const status = query.params.get("status") || "";
  const contextFilters = [
    { key: "technicianId", label: "Kỹ thuật viên đã chọn" },
    { key: "customerId", label: "Khách hàng đã chọn" },
    { key: "equipmentId", label: "Thiết bị đã chọn" },
    { key: "serviceRequestId", label: "Yêu cầu dịch vụ liên quan" },
    { key: "branchId", label: "Chi nhánh riêng trên trang" },
    {
      key: "unallocated",
      label:
        query.params.get("unallocated") === "true"
          ? "Chưa phân bổ chi nhánh"
          : "Đã phân bổ chi nhánh",
    },
    {
      key: "scheduledFrom",
      label: `Từ lịch: ${formatDate(query.params.get("scheduledFrom"), true)}`,
    },
    {
      key: "scheduledTo",
      label: `Đến lịch: ${formatDate(query.params.get("scheduledTo"), true)}`,
    },
  ].filter((filter) => query.params.get(filter.key));
  const tabs = [
    { name: "Tất cả", status: "" },
    {
      name: technician ? "Chờ nhận việc" : "Chờ phân công",
      status: technician ? "ASSIGNED" : "CREATED",
    },
    { name: "Đang thực hiện", status: "ACCEPTED,TRAVELLING,IN_PROGRESS" },
    { name: "Tạm dừng", status: "ON_HOLD" },
    { name: "Hoàn tất", status: "COMPLETED" },
  ];
  return (
    <div className="ws-page">
      <PageHeading
        title={technician ? "Công việc của tôi" : "Lệnh công việc"}
        description={
          technician
            ? "Nhận việc, theo dõi lịch và cập nhật kết quả cho từng thiết bị."
            : "Theo dõi tiến độ, lịch thực hiện và người phụ trách trong cùng một danh sách."
        }
        actions={<Refresh onClick={query.refresh} />}
      />
      {!manager && (
        <div className="ws-help">
          <Info size={17} />
          <span>
            <strong>
              {technician
                ? "Bắt đầu từ việc chờ nhận."
                : "Mỗi công việc đều cần một bước tiếp theo."}
            </strong>{" "}
            {technician
              ? "Mở công việc để xem địa điểm, checklist và các thao tác được phép."
              : "Lệnh chờ phân công cần được điều phối; lệnh tạm dừng cần kiểm tra nguyên nhân."}
          </span>
        </div>
      )}
      <section className={manager ? "ws-card sq-directory" : "ws-card"}>
        <div className="ws-tabs" role="group" aria-label="Nhóm công việc">
          {tabs.map((tab) => (
            <button
              key={tab.name}
              aria-pressed={status === tab.status}
              onClick={() => query.change({ status: tab.status })}
            >
              {tab.name}
            </button>
          ))}
        </div>
        <TableToolbar
          compact={manager}
          query={query.params.get("q") || ""}
          placeholder="Tìm mã lệnh, tiêu đề công việc…"
          onQuery={(q) => query.change({ q })}
          onReset={
            filterKeys.some((key) => query.params.get(key))
              ? () =>
                  query.change(
                    Object.fromEntries(filterKeys.map((key) => [key, ""])),
                  )
              : undefined
          }
        >
          <label>
            Trạng thái công việc
            <StatusSelect
              current={status}
              labels={{
                "CREATED,ASSIGNED": "Chờ phân công / nhận việc",
                "ACCEPTED,TRAVELLING,IN_PROGRESS": "Đang thực hiện (nhóm)",
              }}
              options={[
                ...workStatuses,
                ...(status.includes(",") ? [status] : []),
              ]}
              onChange={(status) => query.change({ status })}
            />
          </label>
          <label>
            Mức ưu tiên
            <select
              aria-label="Mức ưu tiên"
              value={query.params.get("priority") || ""}
              onChange={(e) => query.change({ priority: e.target.value })}
            >
              <option value="">Tất cả ưu tiên</option>
              <option value="URGENT">Khẩn cấp</option>
              <option value="HIGH">Cao</option>
              <option value="NORMAL">Bình thường</option>
              <option value="LOW">Thấp</option>
            </select>
          </label>
          <label>
            Loại công việc
            <select
              aria-label="Loại công việc"
              value={query.params.get("type") || ""}
              onChange={(event) => query.change({ type: event.target.value })}
            >
              <option value="">Tất cả loại</option>
              {["REPAIR", "WARRANTY", "MAINTENANCE", "INSPECTION"].map(
                (type) => (
                  <option key={type} value={type}>
                    {serviceLabels[type]}
                  </option>
                ),
              )}
            </select>
          </label>
          <label>
            Sắp xếp
            <select
              aria-label="Thứ tự công việc"
              value={query.params.get("sort") || "-createdAt"}
              onChange={(event) => query.change({ sort: event.target.value })}
            >
              <option value="-createdAt">Mới trước</option>
              <option value="createdAt">Cũ trước</option>
              <option value="-priority">Ưu tiên cao trước</option>
              <option value="scheduledStart">Lịch dự kiến gần trước</option>
            </select>
          </label>
        </TableToolbar>
        {contextFilters.length > 0 && (
          <div
            className="management-filter-chips"
            aria-label="Điều kiện lọc bổ sung"
          >
            {contextFilters.map((filter) => (
              <button
                type="button"
                className="ws-button ws-button--secondary"
                key={filter.key}
                aria-label={`Bỏ điều kiện ${filter.label}`}
                onClick={() => query.change({ [filter.key]: "" })}
              >
                {filter.label}
                <span aria-hidden="true">×</span>
              </button>
            ))}
          </div>
        )}
        <DataState {...state} retry={query.refresh}>
          <ServiceQueue
            enabled={Boolean(manager)}
            orders
            rows={state.data?.items ?? []}
          >
            <div className="ws-table-wrap">
              <table className="ws-table ws-workorder-table">
                <colgroup>
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">LỆNH CÔNG VIỆC</th>
                    <th scope="col">KHÁCH HÀNG / THIẾT BỊ</th>
                    <th scope="col">ƯU TIÊN</th>
                    <th scope="col">PHỤ TRÁCH</th>
                    <th scope="col">LỊCH DỰ KIẾN</th>
                    <th scope="col">TRẠNG THÁI / BƯỚC TIẾP</th>
                    <th scope="col">THAO TÁC</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data?.items.map((row) => (
                    <tr key={String(row.id)}>
                      <td data-label="Lệnh công việc">
                        <Link
                          className="ws-text-link ws-order-number"
                          state={
                            manager
                              ? { returnTo: `/app/work-orders?${query.params}` }
                              : undefined
                          }
                          to={`/app/work-orders/${row.id}`}
                        >
                          {value(row.workOrderNo)}
                        </Link>
                        <strong className="ws-order-title">
                          {value(row.title, "Công việc dịch vụ")}
                        </strong>
                        {serviceLabels[String(row.type)] && (
                          <small>{serviceLabels[String(row.type)]}</small>
                        )}
                      </td>
                      <td data-label="Khách hàng / Thiết bị">
                        <div className="ws-order-customer">
                          <RelatedName
                            area="organization"
                            path={
                              row.customerId
                                ? `/customers/${row.customerId}`
                                : null
                            }
                            initial={row.customerName}
                          />
                        </div>
                        <EquipmentIdentity equipmentId={row.equipmentId} />
                        {Boolean(row.siteAddress) && (
                          <small>{value(row.siteAddress)}</small>
                        )}
                        {Boolean(row.currentRoom) && (
                          <small>Hiện tại · {value(row.currentRoom)}</small>
                        )}
                        {Boolean(row.lastMovedAt) && (
                          <small>
                            Đổi vị trí · {formatDate(row.lastMovedAt, true)}
                          </small>
                        )}
                        {Boolean(row.accessInfo) && (
                          <small>{value(row.accessInfo)}</small>
                        )}
                        <small>
                          Địa điểm lệnh:{" "}
                          <RelatedName
                            area="organization"
                            path={
                              row.customerSiteId
                                ? `/sites/${row.customerSiteId}`
                                : null
                            }
                            fallback="Chưa có địa điểm được ghi nhận"
                          />
                        </small>
                      </td>
                      <td data-label="Ưu tiên">
                        <PriorityBadge
                          priority={String(row.priority ?? "NORMAL")}
                        />
                      </td>
                      <td data-label="Phụ trách">
                        {row.currentTechnicianId ? (
                          <RelatedName
                            area="workorders"
                            path={`/technicians/${row.currentTechnicianId}`}
                            initial={
                              row.currentTechnicianName ??
                              asRow(row.currentAssignment).technicianName
                            }
                            fallback="Mở lịch sử phân công để xem"
                          />
                        ) : ["COMPLETED", "CANCELLED"].includes(
                            String(row.status),
                          ) ? (
                          "Xem lịch sử phân công"
                        ) : (
                          "Chưa phân công"
                        )}
                      </td>
                      <td data-label="Lịch dự kiến">
                        <strong className="ws-order-schedule">
                          {row.scheduledStart
                            ? formatDate(row.scheduledStart, true)
                            : "Chưa có lịch dự kiến"}
                        </strong>
                        <small>
                          {row.scheduledEnd
                            ? `Đến ${formatDate(row.scheduledEnd, true)}`
                            : "Chưa có giờ kết thúc"}
                        </small>
                        {Boolean(row.completedAt ?? row.startedAt) && (
                          <small className="ws-order-actual">
                            {row.completedAt ? "Hoàn tất" : "Bắt đầu"}{" "}
                            {formatDate(row.completedAt ?? row.startedAt, true)}
                          </small>
                        )}
                      </td>
                      <td data-label="Trạng thái / Bước tiếp">
                        <Badge status={row.status} />
                        <NextStep>{workOrderNextStep(row)[0]}</NextStep>
                      </td>
                      <td data-label="Thao tác">
                        <Link
                          className="ws-button ws-button--secondary ws-order-detail"
                          state={
                            manager
                              ? { returnTo: `/app/work-orders?${query.params}` }
                              : undefined
                          }
                          to={`/app/work-orders/${row.id}`}
                          aria-label={`Xem chi tiết lệnh ${value(row.workOrderNo)}`}
                        >
                          Xem chi tiết
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ServiceQueue>
          {!state.data?.items.length && (
            <EmptyState
              title="Chưa có công việc phù hợp"
              description={
                technician
                  ? "Công việc được phân công sẽ xuất hiện tại đây. Bạn có thể kiểm tra lại bộ lọc hoặc liên hệ điều phối viên."
                  : "Lệnh công việc được tạo từ yêu cầu dịch vụ hoặc công việc bảo trì. Kiểm tra bộ lọc hoặc tiếp tục từ hồ sơ nguồn."
              }
              action={
                !technician && (
                  <Link className="ws-button" to="/app/service-requests">
                    Xem yêu cầu dịch vụ
                    <ArrowRight size={15} />
                  </Link>
                )
              }
            />
          )}
        </DataState>
        <Pagination
          page={query.page}
          total={state.data?.total}
          onChange={query.turnPage}
        />
      </section>
    </div>
  );
}

export function WorkspaceTechniciansPage() {
  const query = useListQuery();
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: "20",
  });
  for (const key of ["q", "status", "branchId", "skillId"])
    if (query.params.get(key)) params.set(key, query.params.get(key)!);
  const state = useWorkspaceData<Page<Row>>(
    "workorders",
    `/technicians?${params}`,
    query.revision,
  );
  return (
    <div className="ws-page">
      <PageHeading
        title="Đội ngũ kỹ thuật"
        description="Tìm đúng người theo kỹ năng và trạng thái sẵn sàng để chuẩn bị cho công việc tiếp theo."
        actions={<Refresh onClick={query.refresh} />}
      />
      <div className="ws-help">
        <Users size={18} />
        <span>
          <strong>Phân công từ hồ sơ lệnh công việc.</strong> Kiểm tra kỹ năng,
          chi nhánh và lịch thực hiện trước khi giao việc. Trạng thái “Đang bận”
          không đại diện cho toàn bộ tải công việc.
        </span>
      </div>
      <section className="ws-card">
        <div className="ws-card-header">
          <div>
            <h2>Danh sách kỹ thuật viên</h2>
            <p>
              {state.loading
                ? "Đang tải tổng số…"
                : state.error
                  ? "Chưa tải được tổng số"
                  : `${state.data?.total ?? 0} kỹ thuật viên phù hợp · Sắp xếp theo mã nhân viên`}
            </p>
          </div>
        </div>
        <TableToolbar
          query={query.params.get("q") || ""}
          placeholder="Tìm theo mã nhân viên…"
          onQuery={(q) => query.change({ q })}
          onReset={
            ["q", "status", "branchId", "skillId"].some((key) =>
              query.params.get(key),
            )
              ? () =>
                  query.change({ q: "", status: "", branchId: "", skillId: "" })
              : undefined
          }
        >
          <label>
            Trạng thái kỹ thuật viên
            <StatusSelect
              current={query.params.get("status") || ""}
              options={["AVAILABLE", "BUSY", "OFF_DUTY", "INACTIVE"]}
              onChange={(status) => query.change({ status })}
            />
          </label>
        </TableToolbar>
        <div className="management-filter-grid technician-directory-filters">
          <div className="management-filter-picker">
            <EntityPicker
              label="Chi nhánh"
              area="organization"
              path="/branches"
              selected={query.params.get("branchId") || ""}
              onChange={(branchId) => query.change({ branchId })}
            />
          </div>
          <div className="management-filter-picker">
            <EntityPicker
              label="Kỹ năng"
              area="workorders"
              path="/skills"
              selected={query.params.get("skillId") || ""}
              onChange={(skillId) => query.change({ skillId })}
            />
          </div>
        </div>
        <DataState {...state} retry={query.refresh}>
          <div className="ws-table-wrap">
            <table className="ws-table ws-technician-table">
              <colgroup>
                <col />
                <col />
                <col />
                <col />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col">KỸ THUẬT VIÊN</th>
                  <th scope="col">CHI NHÁNH</th>
                  <th scope="col">KỸ NĂNG</th>
                  <th scope="col">TRẠNG THÁI</th>
                  <th scope="col">THAO TÁC</th>
                </tr>
              </thead>
              <tbody>
                {state.data?.items.map((row) => (
                  <tr key={String(row.id)}>
                    <td data-label="Kỹ thuật viên">
                      <Link
                        className="ws-text-link ws-technician-name"
                        to={`/app/technicians/${row.id}`}
                      >
                        {value(
                          row.fullName,
                          value(row.employeeCode, "Hồ sơ kỹ thuật viên"),
                        )}
                      </Link>
                      <small>
                        Mã nhân viên: {value(row.employeeCode, "Chưa ghi nhận")}
                      </small>
                    </td>
                    <td data-label="Chi nhánh">
                      {value(
                        row.branchName,
                        value(row.branchCode, "Tên chi nhánh chưa tải được"),
                      )}
                      {Boolean(
                        row.branchName &&
                        row.branchCode &&
                        row.branchName !== row.branchCode,
                      ) && <small>{value(row.branchCode)}</small>}
                    </td>
                    <td data-label="Kỹ năng">
                      <div className="ws-pills">
                        {Array.isArray(row.skills) && row.skills.length ? (
                          row.skills.map((skill, i) => (
                            <span className="ws-pill" key={i}>
                              {value(
                                asRow(skill).name,
                                value(asRow(skill).code, "Kỹ năng chưa có tên"),
                              )}
                              {typeof asRow(skill).level === "number" && (
                                <> · Mức {String(asRow(skill).level)}/5</>
                              )}
                            </span>
                          ))
                        ) : (
                          <span>Chưa ghi nhận kỹ năng</span>
                        )}
                      </div>
                      <TechnicianSkillsButton
                        technicianId={String(row.id)}
                        name={value(row.fullName, value(row.employeeCode))}
                        onSaved={query.refresh}
                      />
                    </td>
                    <td data-label="Trạng thái">
                      <Badge status={row.status} />
                    </td>
                    <td data-label="Thao tác">
                      <Link
                        className="ws-button ws-button--secondary ws-technician-detail"
                        to={`/app/technicians/${row.id}`}
                        aria-label={`Xem chi tiết kỹ thuật viên ${value(row.fullName, value(row.employeeCode))}`}
                      >
                        Xem chi tiết
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!state.data?.items.length && (
            <EmptyState
              title="Chưa có kỹ thuật viên phù hợp"
              description="Hồ sơ kỹ thuật viên cần được liên kết với tài khoản nhân viên và chi nhánh. Kiểm tra bộ lọc hoặc liên hệ người quản lý đội ngũ."
            />
          )}
        </DataState>
        <Pagination
          page={query.page}
          total={state.data?.total}
          onChange={query.turnPage}
        />
      </section>
    </div>
  );
}

export function PlanCreate({
  onClose,
  onSaved,
  onCheck,
}: {
  onClose: () => void;
  onSaved: () => void;
  onCheck: () => void;
}) {
  const [equipmentId, setEquipment] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [unknown, setUnknown] = useState(false);
  const sending = useRef(false);
  const [calendar, setCalendar] = useState({
    first: "",
    unit: "MONTH",
    interval: 3,
  });
  const preview = maintenanceDates(
    calendar.first,
    calendar.unit,
    calendar.interval,
  );
  const generation = getSessionGeneration();
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current || getSessionGeneration() !== generation) return;
    if (!equipmentId) {
      setError("Vui lòng chọn thiết bị cần bảo trì.");
      return;
    }
    const data = new FormData(e.currentTarget);
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      await api.maintenance("/maintenance-plans", {
        method: "POST",
        body: {
          equipmentId,
          name: String(data.get("name")).trim(),
          description:
            String(data.get("description") || "").trim() || undefined,
          frequencyUnit: String(data.get("frequencyUnit")),
          frequencyValue: Number(data.get("frequencyValue")),
          nextDueDate: String(data.get("nextDueDate")),
        },
      });
      if (getSessionGeneration() === generation) onSaved();
    } catch (cause) {
      if (getSessionGeneration() !== generation) return;
      const rejection =
        cause &&
        typeof cause === "object" &&
        "status" in cause &&
        Number(cause.status) >= 400 &&
        Number(cause.status) < 500 &&
        ![401, 408].includes(Number(cause.status));
      setUnknown(!rejection);
      if (rejection) sending.current = false;
      setError(
        rejection
          ? cause instanceof Error
            ? cause.message
            : "Không thể lưu kế hoạch. Kiểm tra thông tin và thử lại."
          : "Chưa xác định được kết quả lưu. Kiểm tra danh sách kế hoạch trước khi tạo lại để tránh trùng.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="ws-card" aria-label="Tạo kế hoạch bảo trì">
      <div className="ws-card-header">
        <div>
          <h2>Kế hoạch bảo trì mới</h2>
          <p>Chọn thiết bị và xác định chu kỳ chăm sóc định kỳ.</p>
        </div>
        <button
          className="ws-button ws-button--secondary"
          onClick={onClose}
          disabled={busy}
        >
          Đóng
        </button>
      </div>
      <form
        className="ws-card-body"
        onSubmit={save}
        onChange={(event) => {
          const fields = new FormData(event.currentTarget);
          setCalendar({
            first: String(fields.get("nextDueDate") ?? ""),
            unit: String(fields.get("frequencyUnit") ?? "MONTH"),
            interval: Number(fields.get("frequencyValue")),
          });
        }}
      >
        <fieldset
          disabled={busy || unknown}
          style={{ border: 0, padding: 0, margin: 0 }}
        >
          <div className="ws-form-grid">
            <div className="ws-full">
              <EntityPicker
                label="Thiết bị cần bảo trì"
                area="assetM2"
                path="/equipment"
                selected={equipmentId}
                onChange={setEquipment}
              />
            </div>
            <label className="ws-label ws-full">
              Tên kế hoạch
              <input
                name="name"
                required
                maxLength={200}
                placeholder="Ví dụ: Kiểm tra và vệ sinh định kỳ"
              />
            </label>
            <label className="ws-label">
              Lặp lại mỗi
              <input
                name="frequencyValue"
                type="number"
                min={1}
                max={10000}
                required
                defaultValue={3}
              />
            </label>
            <label className="ws-label">
              Đơn vị chu kỳ
              <select name="frequencyUnit" defaultValue="MONTH">
                <option value="DAY">Ngày</option>
                <option value="WEEK">Tuần</option>
                <option value="MONTH">Tháng</option>
                <option value="YEAR">Năm</option>
              </select>
            </label>
            <label className="ws-label">
              Ngày đến hạn đầu tiên
              <input type="date" name="nextDueDate" required />
            </label>
            <label className="ws-label ws-full">
              Nội dung bảo trì
              <textarea
                rows={3}
                name="description"
                maxLength={2000}
                placeholder="Nội dung cần kiểm tra, lưu ý đối với thiết bị…"
              />
            </label>
          </div>
        </fieldset>
        {preview.length > 0 && (
          <div className="workshop-next">
            <h3>Các kỳ đến hạn xem trước</h3>
            <ol>
              {preview.map((date) => (
                <li key={date}>{formatDate(date)}</li>
              ))}
            </ol>
            <p>
              Giữ ngày gốc; tháng ngắn dùng ngày cuối tháng rồi quay về ngày gốc
              khi có thể. Đây là hạn bảo trì, không phải lịch hẹn kỹ thuật.
            </p>
          </div>
        )}
        <div className="ws-help">
          <Info size={16} />
          <span>
            Lịch lặp giữ ngày gốc. Ngày đến hạn giúp theo dõi bảo trì; lịch hẹn
            thực hiện sẽ được xác nhận riêng.
          </span>
        </div>
        {error && (
          <p className="m1-error" role="alert">
            {error}
          </p>
        )}
        <div className="ws-form-actions">
          {unknown ? (
            <button className="ws-button" type="button" onClick={onCheck}>
              Kiểm tra danh sách kế hoạch
            </button>
          ) : (
            <button className="ws-button" disabled={busy || !equipmentId}>
              {busy ? "Đang lưu…" : "Lưu kế hoạch"}
            </button>
          )}
        </div>
      </form>
    </section>
  );
}

function PortalMaintenanceTabs({
  active,
}: {
  active: "plans" | "tasks" | "history";
}) {
  const [params, setParams] = useSearchParams();
  const equipmentId = params.get("equipmentId");
  return (
    <div className="ws-tabs" role="group" aria-label="Loại hồ sơ bảo trì">
      {(
        [
          ["plans", "Kế hoạch bảo trì"],
          ["tasks", "Công việc bảo trì"],
          ["history", "Lịch sử"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={active === key}
          onClick={() => {
            if (key !== active) {
              const siteId = params.get("siteId");
              setParams({
                tab: key,
                ...(equipmentId ? { equipmentId } : {}),
                ...(siteId ? { siteId } : {}),
              });
            }
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function WorkspaceMaintenancePage() {
  const { profile } = useSession(),
    query = useListQuery(),
    [creating, setCreating] = useState(false),
    [saved, setSaved] = useState(false);
  const customer = profile?.userType === "CUSTOMER",
    base = customer ? "/portal" : "/app",
    rawTab = query.params.get("tab"),
    tab =
      !customer && rawTab === "planning"
        ? "planning"
        : rawTab === "history"
          ? "history"
          : rawTab === "tasks"
            ? "tasks"
            : "plans";
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: "20",
  });
  for (const key of [
    "status",
    "equipmentId",
    "siteId",
    tab === "plans" ? "dueDays" : "failedChecks",
  ])
    if (query.params.get(key)) params.set(key, query.params.get(key)!);
  const state = useWorkspaceData<Page<Row>>(
    "maintenance",
    tab === "planning" || tab === "history"
      ? null
      : `/${tab === "plans" ? "maintenance-plans" : "maintenance-tasks"}?${params}`,
    query.revision,
  );
  const summary = useWorkspaceData<Row>(
    "maintenance",
    params.has("siteId")
      ? "/maintenance-summary?siteId=" +
          encodeURIComponent(params.get("siteId")!)
      : "/maintenance-summary",
    query.revision,
  );
  const canCreate = profile?.roles.includes("SERVICE_MANAGER");
  return (
    <div className="ws-page">
      <PageHeading
        title={customer ? "Lịch bảo trì" : "Bảo trì định kỳ"}
        description="Chủ động theo dõi các kỳ bảo trì và công việc cần thực hiện cho thiết bị."
        actions={
          <>
            <Refresh onClick={query.refresh} />
            {canCreate && (
              <button
                className="ws-button"
                onClick={() => {
                  setCreating(!creating);
                  setSaved(false);
                }}
              >
                <Plus size={16} />
                Tạo kế hoạch
              </button>
            )}
          </>
        }
      />
      {customer && (
        <PortalMaintenanceTabs active={tab === "tasks" ? "tasks" : "plans"} />
      )}
      {saved && (
        <p className="ws-help" role="status">
          <CheckCircle2 size={17} />
          Đã lưu kế hoạch bảo trì. Danh sách đang được cập nhật.
        </p>
      )}
      {creating && canCreate && (
        <PlanCreate
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            setSaved(true);
            query.refresh();
          }}
          onCheck={() => {
            setCreating(false);
            setSaved(false);
            query.refresh();
          }}
        />
      )}
      <div className="ws-stats">
        {[
          { label: "Cần chú ý", key: "attentionTotal", icon: Wrench },
          {
            label: "Công việc mở quá hạn",
            key: "overdueOpenTaskCount",
            icon: Clock3,
          },
          {
            label: "Kế hoạch đến hạn chờ sinh việc",
            key: "duePlansAwaitingScheduler",
            icon: CalendarDays,
          },
        ].map(({ label, key, icon: Icon }) => (
          <div className="ws-stat" key={key}>
            <div className="ws-stat-top">
              {label}
              <span className="ws-stat-icon">
                <Icon size={17} />
              </span>
            </div>
            <strong>
              {summary.loading
                ? "…"
                : summary.error
                  ? "—"
                  : value(summary.data?.[key], "—")}
            </strong>
            <small>
              {summary.error
                ? "Tạm thời chưa tải được"
                : "Theo tổng hợp bảo trì hiện tại"}
            </small>
          </div>
        ))}
        <div className="ws-stat ws-stat--green">
          <div className="ws-stat-top">
            Kỳ đến hạn kế tiếp
            <CalendarDays size={17} />
          </div>
          <strong style={{ fontSize: 20 }}>
            {summary.loading
              ? "…"
              : formatDate(asRow(summary.data?.nextDue).date)}
          </strong>
          <small>
            {maintenanceLabel(
              value(
                asRow(summary.data?.nextDue).name,
                "Chưa có lịch đến hạn được ghi nhận",
              ),
            )}
          </small>
        </div>
      </div>
      <div className="ta-line">
        <strong>
          Đúng hạn từ trước đến nay ·{" "}
          {Number(summary.data?.timedVisits)
            ? Math.round(
                (Number(summary.data?.onTimeVisits) * 100) /
                  Number(summary.data?.timedVisits),
              ) +
              "% (" +
              summary.data?.onTimeVisits +
              "/" +
              summary.data?.timedVisits +
              " kỳ)"
            : "Chưa có số liệu"}
        </strong>
        <details>
          <summary>Cách tính</summary>Trong các kỳ đã hoàn tất có thời điểm ghi
          nhận, tính các kỳ kết thúc chậm nhất vào ngày đến hạn theo giờ Việt
          Nam. Ngày đến hạn có thể khác lịch hẹn.
        </details>
      </div>
      <section className="ws-card">
        {!customer && (
          <div className="ws-tabs" role="group" aria-label="Loại hồ sơ bảo trì">
            <button
              aria-pressed={tab === "plans"}
              onClick={() =>
                query.change({ tab: "plans", status: "", failedChecks: "" })
              }
            >
              Kế hoạch bảo trì
            </button>
            <button
              aria-pressed={tab === "tasks"}
              onClick={() =>
                query.change({ tab: "tasks", status: "", dueDays: "" })
              }
            >
              Công việc bảo trì
            </button>

            <button
              aria-pressed={tab === "planning"}
              onClick={() =>
                query.change({
                  tab: "planning",
                  status: "",
                  planningState: "WAITING_PLANNING",
                })
              }
            >
              Thiết bị cần lập lịch
            </button>

            <button
              aria-pressed={tab === "history"}
              onClick={() =>
                query.change({
                  tab: "history",
                  status: "",
                  planningState: "",
                  q: "",
                })
              }
            >
              Lịch sử bảo trì
            </button>
          </div>
        )}
        {tab === "planning" && (
          <p className="maintenance-planning-explanation">
            Các thiết bị đã có cam kết bảo trì nhưng chưa được lập lịch thực
            hiện. Đối chiếu cam kết và chốt lịch cho từng máy hoặc theo lô trước
            khi sinh công việc.
          </p>
        )}
        {tab === "planning" ? (
          <MaintenancePlanningPanel
            key={`${query.params.get("planningState") ?? ""}:${query.params.get("q") ?? ""}`}
            initialSearch={query.params.get("q") ?? ""}
            initialPlanningState={
              query.params.get("planningState") ?? "WAITING_PLANNING"
            }
            onCommitted={query.refresh}
          />
        ) : tab === "history" ? (
          <WorkspaceMaintenanceHistoryPage
            embedded
            externalRevision={query.revision}
          />
        ) : (
          <>
            <div className="ws-toolbar">
              <StatusSelect
                current={query.params.get("status") || ""}
                options={
                  tab === "plans"
                    ? ["AWAITING_HANDOVER", "ACTIVE", "PAUSED", "INACTIVE"]
                    : [
                        "PENDING",
                        "WORK_ORDER_CREATED",
                        "COMPLETED",
                        "FAILED",
                        "CANCELLED",
                      ]
                }
                onChange={(status) =>
                  query.change({ status, dueDays: "", failedChecks: "" })
                }
              />
              {tab === "plans" ? (
                <label>
                  Đến hạn từ hôm nay
                  <select
                    value={query.params.get("dueDays") || ""}
                    onChange={(e) =>
                      query.change({
                        dueDays: e.target.value,
                        status: e.target.value ? "ACTIVE" : "",
                      })
                    }
                  >
                    <option value="">Mọi thời điểm</option>
                    {[7, 15, 30].map((d) => (
                      <option key={d} value={d}>
                        {d} ngày
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="live-check">
                  <input
                    type="checkbox"
                    checked={query.params.get("failedChecks") === "true"}
                    onChange={(e) =>
                      query.change({
                        failedChecks: e.target.checked ? "true" : "",
                        status: e.target.checked ? "COMPLETED" : "",
                      })
                    }
                  />
                  Hoàn tất có mục không đạt
                </label>
              )}
            </div>
            <DataState {...state} retry={query.refresh}>
              <div className="ws-table-wrap">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>{tab === "plans" ? "KẾ HOẠCH" : "CÔNG VIỆC"}</th>
                      <th>THIẾT BỊ</th>
                      <th>{tab === "plans" ? "CHU KỲ" : "NGUỒN"}</th>
                      <th>NGÀY ĐẾN HẠN</th>
                      <th>TRẠNG THÁI</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {state.data?.items.map((row) => (
                      <tr key={String(row.id)}>
                        <td data-label="Hồ sơ bảo trì">
                          <Link
                            className="ws-text-link"
                            to={`${base}/maintenance/${row.id}?kind=${tab === "plans" ? "plan" : "task"}`}
                          >
                            {maintenanceLabel(
                              value(
                                row.name ?? row.title ?? row.taskNo,
                                tab === "plans"
                                  ? "Kế hoạch bảo trì"
                                  : `Kỳ bảo trì ${formatDate(row.scheduledDate)}`,
                              ),
                            )}
                          </Link>
                          {Array.isArray(row.checklist) &&
                            row.checklist.length > 0 && (
                              <div className="ws-order-detail">
                                {row.checklist.length} hạng mục bảo trì
                              </div>
                            )}
                        </td>
                        <td data-label="Thiết bị">
                          <RelatedName
                            area="assetM2"
                            path={
                              row.equipmentId
                                ? `/equipment/${row.equipmentId}`
                                : null
                            }
                            initial={row.equipmentName}
                          />
                        </td>
                        <td data-label="Chu kỳ / Nguồn">
                          {tab === "plans"
                            ? row.scheduleMode === "FIXED_DATES"
                              ? `Ngày cố định (${Array.isArray(row.fixedDates) ? row.fixedDates.length : 0} kỳ)`
                              : `Mỗi ${value(row.frequencyValue, "—")} ${{ DAY: "ngày", WEEK: "tuần", MONTH: "tháng", YEAR: "năm" }[String(row.frequencyUnit)] ?? ""}${row.maxOccurrences ? ` · Tối đa ${row.maxOccurrences} lần` : ""}`
                            : "Theo kế hoạch định kỳ"}
                          {tab === "plans" && row.completedVisits != null && (
                            <div className="ta-progress">
                              <small>
                                {Number(row.completedVisits)}
                                {Number(row.visitLimit) > 0
                                  ? "/" + row.visitLimit
                                  : ""}{" "}
                                kỳ đã thực hiện
                              </small>
                              {Number(row.visitLimit) > 0 && (
                                <>
                                  <progress
                                    aria-label="Tiến độ bảo trì"
                                    value={Number(row.completedVisits)}
                                    max={Number(row.visitLimit)}
                                  />
                                  <small>
                                    Còn{" "}
                                    {Math.max(
                                      0,
                                      Number(row.visitLimit) -
                                        Number(row.completedVisits),
                                    )}{" "}
                                    kỳ
                                  </small>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td data-label="Ngày đến hạn">
                          {tab === "plans" && row.hasNextOccurrence === false
                            ? "Không còn kỳ mới trong thời hạn"
                            : formatDate(row.nextDueDate ?? row.scheduledDate)}
                          {tab === "plans" && (
                            <small>
                              {row.endDate
                                ? `Bảo trì đến ${formatDate(row.endDate)}`
                                : "Bảo trì vĩnh viễn"}
                            </small>
                          )}
                        </td>
                        <td data-label="Trạng thái">
                          <Badge status={row.status} />
                        </td>
                        <td
                          data-label="Thao tác"
                          className="maintenance-row-actions"
                        >
                          {tab === "plans" && row.status !== "INACTIVE" && (
                            <MaintenanceAdjustmentButton
                              planId={String(row.id)}
                              onSaved={query.refresh}
                            />
                          )}
                          <Link
                            className="ws-text-link"
                            to={`${base}/maintenance/${row.id}?kind=${tab === "plans" ? "plan" : "task"}`}
                          >
                            Xem chi tiết
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!state.data?.items.length && (
                <EmptyState
                  title={
                    tab === "plans"
                      ? "Chưa có kế hoạch phù hợp"
                      : "Chưa có công việc bảo trì phù hợp"
                  }
                  description={
                    tab === "plans"
                      ? "Kế hoạch giúp theo dõi chu kỳ chăm sóc của từng thiết bị. Khi có kế hoạch được áp dụng, bạn sẽ thấy thông tin tại đây."
                      : "Công việc bảo trì được sinh theo kỳ của kế hoạch. Đây là các lần thực hiện cụ thể, tách biệt với kế hoạch gốc."
                  }
                  action={
                    canCreate &&
                    tab === "plans" && (
                      <button
                        className="ws-button"
                        onClick={() => setCreating(true)}
                      >
                        <Plus size={15} />
                        Tạo kế hoạch đầu tiên
                      </button>
                    )
                  }
                />
              )}
            </DataState>
            <Pagination
              page={query.page}
              total={state.data?.total}
              onChange={query.turnPage}
            />
          </>
        )}
      </section>
    </div>
  );
}

const historyNames: Record<string, string> = {
  PLAN_CREATED: "Tạo kế hoạch bảo trì",
  PLAN_CREATED_AND_ACTIVATED: "Tạo và kích hoạt kế hoạch bảo trì",
  SCHEDULE_PREPARED: "Chuẩn bị lịch bảo trì (chờ bàn giao)",
  PLAN_ACTIVATED_ON_HANDOVER: "Kích hoạt kế hoạch sau khi bàn giao hoàn tất",
  PLAN_UPDATED: "Cập nhật kế hoạch",
  PLAN_STATUS_CHANGED: "Thay đổi trạng thái kế hoạch",
  PLAN_TERM_ENDED: "Hết thời hạn bảo trì",
  TASK_GENERATED: "Tạo công việc bảo trì",
  SCHEDULE_ADVANCED: "Chuyển kỳ bảo trì tiếp theo",
  WORK_ORDER_CREATED: "Tạo lệnh công việc",
  WORK_ORDER_COMPLETED: "Hoàn tất lệnh công việc",
  WORK_ORDER_CANCELLED: "Hủy lệnh công việc",
  REPLACEMENT_REQUESTED: "Yêu cầu lệnh thay thế",
  EQUIPMENT_SNAPSHOT_REFRESHED: "Cập nhật liên kết thiết bị",
  EQUIPMENT_SNAPSHOT_UPDATED: "Cập nhật thông tin thiết bị liên quan",
  INITIAL_SETUP_LINKED: "Liên kết kế hoạch khi thiết lập dịch vụ",
};
const historyChangeFields = new Set([
  "name",
  "description",
  "status",
  "frequencyValue",
  "frequencyUnit",
  "nextDueDate",
  "endDate",
  "termMode",
  "termYears",
  "anchorDate",
  "scheduledDate",
  "lastCompletedAt",
  "checklist",
  "fixedDates",
]);
export function WorkspaceMaintenanceHistoryPage({
  equipmentId,
  embedded = false,
  externalRevision = 0,
}: {
  equipmentId?: string;
  embedded?: boolean;
  externalRevision?: number;
}) {
  const { profile } = useSession(),
    query = useListQuery(),
    [advanced, setAdvanced] = useState(false);
  const base = profile?.userType === "CUSTOMER" ? "/portal" : "/app",
    selectedEquipment = equipmentId || query.params.get("equipmentId") || "";
  const portalHistory = base === "/portal" && !equipmentId;
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: "20",
  });
  if (selectedEquipment) params.set("equipmentId", selectedEquipment);
  for (const key of ["planId", "taskId", "eventType", "siteId"])
    if (query.params.get(key)) params.set(key, query.params.get(key)!);
  const from = query.params.get("from") || "",
    to = query.params.get("to") || "";
  // Interpret calendar dates in the product timezone, with an inclusive end date.
  if (from) params.set("from", `${from}T00:00:00+07:00`);
  if (to) params.set("to", `${to}T23:59:59.999+07:00`);
  const invalidRange = Boolean(from && to && from > to);
  const state = useWorkspaceData<Page<Row>>(
    "maintenance",
    invalidRange ? null : `/maintenance-history?${params}`,
    query.revision + externalRevision,
  );
  return (
    <div
      className={
        "ws-page maintenance-history-page" +
        (embedded ? " maintenance-history-page--embedded" : "")
      }
    >
      {!embedded && (
        <PageHeading
          title={portalHistory ? "Lịch bảo trì" : "Lịch sử bảo trì"}
          description="Theo dõi từng thay đổi, lần thực hiện và hồ sơ liên quan theo thời gian."
          actions={
            <>
              <Refresh onClick={query.refresh} />
              {!portalHistory && (
                <Link
                  className="ws-button ws-button--secondary"
                  to={`${base}/maintenance`}
                >
                  Xem kế hoạch
                </Link>
              )}
            </>
          }
        />
      )}
      {portalHistory && <PortalMaintenanceTabs active="history" />}
      <section className="ws-card maintenance-history-filters">
        <div className="ws-card-header">
          <div>
            <h2>Tra cứu lịch sử</h2>
            <p>Chọn thiết bị, loại hoạt động hoặc khoảng thời gian cần xem.</p>
          </div>
        </div>
        <div className="ws-card-body">
          <div
            className={`maintenance-history-filter-grid${equipmentId ? " maintenance-history-filter-grid--scoped" : ""}`}
          >
            {!equipmentId && (
              <div className="maintenance-history-equipment">
                <EntityPicker
                  label="Thiết bị"
                  area="assetM2"
                  path="/equipment"
                  selected={selectedEquipment}
                  onChange={(equipmentId) =>
                    query.change({ equipmentId, planId: "", taskId: "" })
                  }
                />
              </div>
            )}
            <label className="ws-label">
              Loại hoạt động
              <select
                value={query.params.get("eventType") || ""}
                onChange={(e) => query.change({ eventType: e.target.value })}
              >
                <option value="">Tất cả hoạt động</option>
                {Object.entries(historyNames).map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="ws-label">
              Từ ngày
              <input
                aria-label="Từ ngày"
                type="date"
                value={from}
                onChange={(e) => query.change({ from: e.target.value })}
              />
            </label>
            <label className="ws-label">
              Đến hết ngày
              <input
                aria-label="Đến hết ngày"
                type="date"
                value={to}
                onChange={(e) => query.change({ to: e.target.value })}
              />
            </label>
          </div>
          <div className="maintenance-history-filter-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary maintenance-history-advanced-toggle"
              aria-expanded={advanced}
              aria-controls="maintenance-history-advanced"
              onClick={() => setAdvanced(!advanced)}
            >
              Lọc theo kế hoạch / công việc
              <ArrowRight size={14} aria-hidden="true" />
            </button>
            {[
              ...(!equipmentId ? ["equipmentId"] : []),
              "planId",
              "taskId",
              "eventType",
              "from",
              "to",
            ].some((key) => query.params.get(key)) && (
              <button
                className="ws-button ws-button--secondary"
                onClick={() =>
                  query.change({
                    equipmentId: "",
                    planId: "",
                    taskId: "",
                    eventType: "",
                    from: "",
                    to: "",
                  })
                }
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
          {advanced && (
            <div
              className="ws-form-grid maintenance-history-advanced"
              id="maintenance-history-advanced"
            >
              <EntityPicker
                key={`plan:${selectedEquipment}`}
                label="Kế hoạch"
                area="maintenance"
                path={
                  selectedEquipment
                    ? `/maintenance-plans?equipmentId=${selectedEquipment}`
                    : "/maintenance-plans"
                }
                selected={query.params.get("planId") || ""}
                onChange={(planId) => query.change({ planId, taskId: "" })}
              />
              <EntityPicker
                key={`task:${selectedEquipment}:${query.params.get("planId")}`}
                label="Công việc bảo trì"
                area="maintenance"
                path={`/maintenance-tasks?${new URLSearchParams({ ...(selectedEquipment ? { equipmentId: selectedEquipment } : {}), ...(query.params.get("planId") ? { planId: query.params.get("planId")! } : {}) })}`}
                selected={query.params.get("taskId") || ""}
                onChange={(taskId) => query.change({ taskId })}
              />
            </div>
          )}
          {invalidRange && (
            <p className="m1-error" role="alert">
              Ngày bắt đầu phải trước hoặc bằng ngày kết thúc.
            </p>
          )}
        </div>
      </section>
      <section className="ws-card maintenance-history-results">
        <div className="ws-card-header">
          <div>
            <h2>Lịch sử bảo trì thiết bị</h2>
            <p>Mới nhất trước · Thời gian hiển thị theo Việt Nam</p>
          </div>
          <span className="ws-pill">{state.data?.total ?? "—"} hoạt động</span>
        </div>
        {!invalidRange && (
          <DataState {...state} retry={query.refresh}>
            {state.data?.items.length ? (
              <HistoryTable
                items={state.data.items}
                label="Bảng lịch sử bảo trì thiết bị"
                eventLabel={(event) =>
                  historyNames[String(event)] ?? "Cập nhật hồ sơ bảo trì"
                }
                showCustomer={
                  !equipmentId && profile?.userType === "TENANT_STAFF"
                }
                visibleChangeFields={historyChangeFields}
              />
            ) : (
              <EmptyState
                title="Chưa có hoạt động phù hợp"
                description="Các lần tạo kế hoạch, thay đổi và thực hiện bảo trì sẽ được ghi nhận tại đây. Bạn có thể đổi thiết bị hoặc mở rộng khoảng thời gian."
              />
            )}
          </DataState>
        )}
        <Pagination
          page={query.page}
          total={state.data?.total}
          onChange={query.turnPage}
        />
      </section>
      <div className="ws-help">
        <Info size={17} />
        <span>
          Lịch sử cũ có thể chưa đầy đủ. Thời điểm ghi nhận hệ thống và thời
          điểm hoạt động thực tế có thể khác nhau; thông tin chi tiết được giữ
          tại hồ sơ nguồn.
        </span>
      </div>
    </div>
  );
}

export function WorkspaceRequestsPage() {
  const { profile } = useSession(),
    query = useListQuery(),
    customer = profile?.userType === "CUSTOMER";
  const base = customer ? "/portal/requests" : "/app/service-requests";
  const manager =
    profile?.userType === "TENANT_STAFF" &&
    profile.roles.includes("SERVICE_MANAGER");
  const returnState = manager
    ? { returnTo: `${base}?${query.params}` }
    : undefined;
  const params = new URLSearchParams({
    page: String(query.page),
    pageSize: "20",
  });
  for (const key of [
    "q",
    "status",
    "priority",
    "customerId",
    "equipmentId",
    "siteId",
    "sort",
  ])
    if (query.params.get(key)) params.set(key, query.params.get(key)!);
  const state = useWorkspaceData<Page<Row>>(
    "requestsLive",
    `/service-requests?${params}`,
    query.revision,
  );
  const canCreate =
    customer &&
    (profile.roles.includes("CUSTOMER_ADMIN") ||
      profile.roles.includes("CUSTOMER_SITE_MANAGER"));
  const request = useSupportRequest(query.refresh);
  const createAction = canCreate && (
    <button
      type="button"
      className="ws-button"
      aria-haspopup="dialog"
      onClick={() => request.open()}
    >
      <Plus size={16} /> Tạo yêu cầu
    </button>
  );
  const options = [
    "NEW",
    "REVIEWING",
    "AWAITING_INFO",
    "AWAITING_CUSTOMER_APPROVAL",
    "ACCEPTED",
    "PROCESSING",
    "RESOLVED",
    "CLOSED",
    "REJECTED",
    "COST_REJECTED",
    "CANCELLED",
  ];
  return (
    <div className="ws-page">
      <PageHeading
        title={
          customer
            ? "Yêu cầu hỗ trợ"
            : manager
              ? "Tiếp nhận yêu cầu"
              : "Yêu cầu dịch vụ"
        }
        description={
          customer
            ? "Gửi vấn đề của thiết bị và theo dõi phản hồi từ nhà cung cấp tại một nơi."
            : "Tiếp nhận, đánh giá và theo dõi từng yêu cầu trong phạm vi tài khoản."
        }
        actions={
          <>
            <Refresh onClick={query.refresh} />
            {createAction}
          </>
        }
      />
      {canCreate && request.content}
      {customer && (
        <div className="ws-help">
          <Info size={17} />
          <span>
            <strong>Đang chờ ai? Hãy xem bước tiếp theo.</strong> Chờ bổ sung
            nghĩa là cần thêm thông tin từ khách hàng; chờ duyệt chi phí cần
            quản trị viên khách hàng kiểm tra và xác nhận.
          </span>
        </div>
      )}
      <section className={manager ? "ws-card sq-directory" : "ws-card"}>
        <div className="ws-tabs" role="group" aria-label="Nhóm yêu cầu">
          {(manager
            ? [
                { name: "Tất cả", status: "" },
                { name: "Cần xử lý", status: "NEW,REVIEWING,COST_REJECTED" },
                { name: "Đã tiếp nhận", status: "ACCEPTED" },
                {
                  name: "Chờ khách hàng",
                  status: "AWAITING_INFO,AWAITING_CUSTOMER_APPROVAL",
                },
                { name: "Đang thực hiện", status: "PROCESSING" },
                { name: "Chờ xác nhận", status: "RESOLVED" },
              ]
            : [
                { name: "Tất cả", status: "" },
                {
                  name: customer ? "Cần bổ sung" : "Mới tiếp nhận",
                  status: customer ? "AWAITING_INFO" : "NEW",
                },
                {
                  name: "Chờ duyệt chi phí",
                  status: "AWAITING_CUSTOMER_APPROVAL",
                },
                { name: "Đang xử lý", status: "PROCESSING" },
                { name: "Đã xử lý", status: "RESOLVED" },
              ]
          ).map((tab) => (
            <button
              key={tab.name}

              aria-pressed={(query.params.get("status") || "") === tab.status}
              onClick={() => query.change({ status: tab.status })}
            >
              {tab.name}
            </button>
          ))}
        </div>
        <TableToolbar
          compact={manager}
          query={query.params.get("q") || ""}
          placeholder="Tìm mã hoặc nội dung yêu cầu…"
          onQuery={(q) => query.change({ q })}
          onReset={
            ["q", "status", "priority", "sort"].some((key) =>
              query.params.get(key),
            )
              ? () =>
                  query.change({ q: "", status: "", priority: "", sort: "" })
              : undefined
          }
        >
          <label>
            Sắp xếp
            <select
              aria-label="Thứ tự yêu cầu"
              value={query.params.get("sort") || "-createdAt"}
              onChange={(event) => query.change({ sort: event.target.value })}
            >
              <option value="-createdAt">Mới trước</option>
              <option value="createdAt">Cũ trước</option>
              <option value="-priority">Ưu tiên cao trước</option>
            </select>
          </label>
          <label>
            Trạng thái yêu cầu
            <StatusSelect
              labels={{ ACCEPTED: "Đã tiếp nhận" }}
              current={query.params.get("status") || ""}
              options={options}
              onChange={(status) => query.change({ status })}
            />
          </label>
          <label>
            Mức ưu tiên
            <select
              aria-label="Ưu tiên yêu cầu"
              value={query.params.get("priority") || ""}
              onChange={(e) => query.change({ priority: e.target.value })}
            >
              <option value="">Tất cả ưu tiên</option>
              <option value="URGENT">Khẩn cấp</option>
              <option value="HIGH">Cao</option>
              <option value="NORMAL">Bình thường</option>
              <option value="LOW">Thấp</option>
            </select>
          </label>
        </TableToolbar>
        <DataState {...state} retry={query.refresh}>
          <ServiceQueue
            enabled={Boolean(manager)}
            rows={state.data?.items ?? []}
          >
            <div className="ws-table-wrap">
              <table className="ws-table ws-request-table">
                <colgroup>
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">YÊU CẦU</th>
                    <th scope="col">
                      {customer
                        ? "THIẾT BỊ / ĐỊA ĐIỂM"
                        : "KHÁCH HÀNG / THIẾT BỊ"}
                    </th>
                    <th scope="col">ƯU TIÊN</th>
                    <th scope="col">TRẠNG THÁI</th>
                    <th scope="col">BÊN XỬ LÝ / BƯỚC TIẾP THEO</th>
                    <th scope="col">THỜI ĐIỂM GỬI</th>
                    <th scope="col">THAO TÁC</th>
                  </tr>
                </thead>
                <tbody>
                  {state.data?.items.map((row) => {
                    const description = value(row.description, "")
                      .replace(/\s+/g, " ")
                      .trim();
                    const title = value(row.title, "Yêu cầu chưa có tiêu đề");
                    const excerpt =
                      description.length > 140
                        ? `${description.slice(0, 140).trimEnd()}…`
                        : description;
                    const [defaultOwner, defaultAction] = requestResponsibility(
                      row.status,
                    );
                    const followUp = asRow(!customer ? row.followUp : null);
                    const owner =
                      serviceLabels[String(followUp.responsibleRole)] ??
                      defaultOwner;
                    const nextAction = value(
                      followUp.nextAction,
                      defaultAction,
                    );
                    const terminal = [
                      "CLOSED",
                      "CANCELLED",
                      "REJECTED",
                    ].includes(String(row.status));
                    return (
                      <tr key={String(row.id)}>
                        <td data-label="Yêu cầu">
                          <Link
                            className="ws-text-link ws-request-number"
                            to={`${base}/${row.id}`}
                            state={returnState}
                          >
                            {value(row.requestNo)}
                          </Link>
                          <strong className="ws-request-title">{title}</strong>
                          {excerpt &&
                            description.toLocaleLowerCase("vi") !==
                              title.trim().toLocaleLowerCase("vi") && (
                              <p className="ws-request-description">
                                {excerpt}
                              </p>
                            )}
                          {serviceLabels[String(row.type)] && (
                            <small className="ws-request-type">
                              {serviceLabels[String(row.type)]}
                            </small>
                          )}
                        </td>
                        <td
                          data-label={
                            customer
                              ? "Thiết bị / Địa điểm"
                              : "Khách hàng / Thiết bị"
                          }
                        >
                          {!customer && (
                            <div className="ws-request-customer">
                              <RelatedName
                                area="organization"
                                path={
                                  row.customerId
                                    ? `/customers/${row.customerId}`
                                    : null
                                }
                                initial={row.customerName}
                                fallback="Chưa tải được tên khách hàng"
                              />
                            </div>
                          )}
                          <EquipmentIdentity
                            equipmentId={row.equipmentId}
                            showCurrentSite
                          />
                        </td>
                        <td data-label="Ưu tiên">
                          <PriorityBadge
                            priority={String(row.priority ?? "NORMAL")}
                          />
                        </td>
                        <td data-label="Trạng thái">
                          <Badge
                            status={row.status}
                            label={
                              row.status === "ACCEPTED"
                                ? "Đã tiếp nhận"
                                : undefined
                            }
                          />
                          {["PARTIALLY_RESOLVED", "UNRESOLVED"].includes(
                            String(row.resolutionResult),
                          ) && (
                            <small className="ws-request-result">
                              {serviceLabels[String(row.resolutionResult)]}
                            </small>
                          )}
                        </td>
                        <td data-label="Bên xử lý / Bước tiếp theo">
                          <strong className="ws-request-owner">{owner}</strong>
                          <p className="ws-request-next-action">{nextAction}</p>
                        </td>
                        <td data-label="Thời điểm gửi">
                          <time
                            dateTime={
                              typeof row.createdAt === "string"
                                ? row.createdAt
                                : undefined
                            }
                          >
                            {formatDate(row.createdAt, true)}
                          </time>
                          {!terminal && (
                            <small>{recordAge(row.createdAt)}</small>
                          )}
                        </td>
                        <td data-label="Thao tác">
                          <Link
                            className={
                              manager ? "ws-text-link" : "row-icon-action"
                            }
                            to={`${base}/${row.id}`}
                            state={returnState}
                            title={manager ? "Xử lý yêu cầu" : "Xem chi tiết"}
                            aria-label={`${manager ? "Xử lý" : "Xem chi tiết"} yêu cầu ${value(row.requestNo)}`}
                          >
                            {manager ? (
                              "Xử lý yêu cầu"
                            ) : (
                              <Eye size={17} aria-hidden="true" />
                            )}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </ServiceQueue>
          {!state.data?.items.length && (
            <EmptyState
              title="Chưa có yêu cầu phù hợp"
              description={
                customer
                  ? "Chọn thiết bị và mô tả vấn đề để gửi yêu cầu hỗ trợ. Các phản hồi và tiến độ sẽ được cập nhật trong hồ sơ của yêu cầu."
                  : "Kiểm tra bộ lọc để tìm yêu cầu khách hàng đã gửi và tiếp tục tiếp nhận, thẩm định hoặc điều phối."
              }
              action={createAction}
            />
          )}
        </DataState>
        <Pagination
          page={query.page}
          total={state.data?.total}
          onChange={query.turnPage}
        />
      </section>
    </div>
  );
}

export function WorkspaceMaintenanceHistoryRoute({
  equipmentId,
}: {
  equipmentId?: string;
}) {
  const [params] = useSearchParams();
  const { profile } = useSession();
  if (equipmentId)
    return <WorkspaceMaintenanceHistoryPage equipmentId={equipmentId} />;
  const next = new URLSearchParams(params);
  next.set("tab", "history");
  return (
    <Navigate
      replace
      to={
        (profile?.userType === "CUSTOMER" ? "/portal" : "/app") +
        "/maintenance?" +
        next
      }
    />
  );
}
