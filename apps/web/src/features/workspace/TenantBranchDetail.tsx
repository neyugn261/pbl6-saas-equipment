import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDirectory } from "../../routes/registration-data";
import {
  DirectoryPagination,
  SetupPage,
} from "../../routes/registration-shared";
import { ServiceCard, ServiceFacts, ServiceSections } from "./ServiceDetailUI";
import { RelatedName } from "./WorkspaceUI";
import { StatusBadge } from "../../components/Badges";
import {
  BranchReview,
  WarehouseCells,
  type StaffMember,
} from "./TenantGovernance";
import { api } from "../../api/client";
import { roleNames, type WorkspaceRole } from "./role-workspace";
import { maintenanceLabel } from "../equipment/maintenance-label";
import type { Page } from "../../types/domain";
import "./tenant-branch-detail.css";
type Branch = {
  id: string;
  code: string;
  name: string;
  address: string;
  phone: string | null;
  email: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
};
type Row = {
  id: string;
  name?: string;
  title?: string;
  code?: string;
  assetCode?: string;
  requestNo?: string;
  workOrderNo?: string;
  status: string;
  address?: string;
  serialNumber?: string;
  equipmentId?: string;
  customerId?: string;
  branchId?: string;
  scheduleMode?: string;
  frequencyUnit?: string;
  frequencyValue?: number;
  nextDueDate?: string;
  hasNextOccurrence?: boolean;
  priority?: string;
  createdAt?: string;
  scheduledStart?: string;
  customer?: { id: string; name: string; code: string };
};
function BranchRows({
  area,
  path,
  kind,
}: {
  area:
    | "organization"
    | "assetM2"
    | "workorders"
    | "requestsLive"
    | "inventory"
    | "maintenance";
  path: string;
  kind: "sites" | "equipment" | "requests" | "orders" | "warehouses" | "plans";
}) {
  const [page, setPage] = useState(1),
    [q, setQ] = useState("");
  const data = useDirectory<Page<Row>>(
    area,
    path +
      (path.includes("?") ? "&" : "?") +
      new URLSearchParams({
        page: String(page),
        pageSize: "20",
        ...(q ? { q } : {}),
      }),
  );
  const target = (x: Row) =>
    ({
      sites: "/app/customers/" + x.customer?.id,
      equipment: "/app/equipment/" + x.id,
      requests: "/app/service-requests/" + x.id,
      orders: "/app/work-orders/" + x.id,
      warehouses: "/app/inventory/warehouses/" + x.id,
      plans: "/app/maintenance/" + x.id,
    })[kind];
  return (
    <>
      <div className="branch-detail-toolbar">
        <label>
          Tìm kiếm
          <input
            type="search"
            maxLength={100}
            placeholder="Mã hoặc tên…"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
          />
        </label>
      </div>
      {data.error && <p role="alert">{data.error}</p>}
      <div className="tenant-overview-table">
        <table>
          <thead>
            <tr>
              {{
                sites: ["Địa điểm", "Khách hàng", "Địa chỉ"],
                equipment: ["Thiết bị", "Số sê-ri"],
                requests: [
                  "Yêu cầu",
                  "Thiết bị",
                  "Khách hàng",
                  "Ưu tiên",
                  "Ngày gửi",
                ],
                orders: [
                  "Lệnh công việc",
                  "Thiết bị",
                  "Khách hàng",
                  "Ưu tiên",
                  "Lịch hẹn",
                ],
                plans: [
                  "Kế hoạch",
                  "Thiết bị",
                  "Khách hàng",
                  "Chu kỳ",
                  "Kỳ tiếp theo",
                ],
                warehouses: [
                  "Kho",
                  "Địa chỉ",
                  "Mã phụ tùng",
                  "Dưới định mức",
                  "Chờ duyệt",
                ],
              }[kind].map((label) => (
                <th key={label}>{label}</th>
              ))}
              <th>Trạng thái</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            {data.value?.items.map((x) => (
              <tr key={x.id}>
                <td>
                  <Link to={target(x)}>
                    {kind === "plans" && x.name
                      ? maintenanceLabel(x.name)
                      : x.name || x.title || x.assetCode || x.code}
                  </Link>
                  <small>{x.code || x.requestNo || x.workOrderNo}</small>
                </td>
                {kind === "sites" ? (
                  <>
                    <td>{x.customer?.name || "—"}</td>
                    <td>{x.address || "—"}</td>
                  </>
                ) : kind === "warehouses" ? (
                  <>
                    <td>{x.address || "—"}</td>
                    <WarehouseCells
                      branchId={
                        x.branchId ||
                        new URLSearchParams(path.split("?")[1]).get("branchId")!
                      }
                    />
                  </>
                ) : kind === "equipment" ? (
                  <td>{x.serialNumber}</td>
                ) : (
                  <>
                    <td>
                      {x.equipmentId ? (
                        <RelatedName
                          area="assetM2"
                          path={"/equipment/" + x.equipmentId}
                          to={"/app/equipment/" + x.equipmentId}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {x.customerId ? (
                        <RelatedName
                          area="organization"
                          path={"/customers/" + x.customerId}
                          to={"/app/customers/" + x.customerId}
                        />
                      ) : (
                        "—"
                      )}
                    </td>
                    {kind === "plans" ? (
                      <>
                        <td>
                          {x.scheduleMode === "FIXED_DATES" ? (
                            "Ngày cố định"
                          ) : (
                            <>
                              {x.frequencyValue}{" "}
                              {(
                                {
                                  DAY: "ngày",
                                  WEEK: "tuần",
                                  MONTH: "tháng",
                                  YEAR: "năm",
                                } as Record<string, string>
                              )[x.frequencyUnit || ""] || "Theo lịch"}
                            </>
                          )}
                        </td>
                        <td>
                          {x.hasNextOccurrence && x.nextDueDate
                            ? x.nextDueDate.split("-").reverse().join("/")
                            : "—"}
                        </td>
                      </>
                    ) : (
                      <>
                        <td>
                          {(
                            {
                              NORMAL: "Bình thường",
                              LOW: "Thấp",
                              HIGH: "Cao",
                              URGENT: "Khẩn cấp",
                            } as Record<string, string>
                          )[x.priority || ""] ||
                            x.priority ||
                            "—"}
                        </td>
                        <td>
                          {(kind === "orders" ? x.scheduledStart : x.createdAt)
                            ? new Date(
                                (kind === "orders"
                                  ? x.scheduledStart
                                  : x.createdAt)!,
                              ).toLocaleString("vi-VN")
                            : "—"}
                        </td>
                      </>
                    )}
                  </>
                )}
                <td>
                  <StatusBadge status={x.status} />
                </td>
                <td>
                  <Link to={target(x)}>Mở hồ sơ</Link>
                </td>
              </tr>
            ))}
            {!data.value?.items.length && (
              <tr>
                <td
                  colSpan={kind === "sites" ? 5 : kind === "equipment" ? 4 : 7}
                >
                  {data.loading
                    ? "Đang tải…"
                    : data.error
                      ? "Chưa tải được dữ liệu."
                      : "Không có hồ sơ phù hợp."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <DirectoryPagination
        page={page}
        total={data.value?.total ?? 0}
        label="hồ sơ"
        onChange={setPage}
      />
    </>
  );
}
function Staff({ id }: { id: string }) {
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0),
    [error, report] = useState(""),
    [busy, wait] = useState(false);
  const people = useDirectory<StaffMember[]>(
    "organization",
    "/branches/review/staff",
    revision,
  );
  async function remove(userId: string) {
    if (
      !window.confirm(
        "Gỡ phân công tại chi nhánh này? Tài khoản vẫn được giữ lại.",
      )
    )
      return;
    wait(true);
    try {
      await api.organization("/branches/" + id + "/users/" + userId, {
        method: "DELETE",
      });
      refresh((x) => x + 1);
      report("");
    } catch (e) {
      report(e instanceof Error ? e.message : "Không thể gỡ phân công.");
    } finally {
      wait(false);
    }
  }
  const state = useDirectory<
    { id: string; userId: string; isPrimary: boolean }[]
  >("organization", `/branches/${id}/users`, revision);
  return (
    <>
      {(error || state.error || people.error) && (
        <p role="alert">{error || state.error || people.error}</p>
      )}
      <div className="tenant-overview-table">
        <table>
          <thead>
            <tr>
              <th>Nhân viên</th>
              <th>Vai trò</th>
              <th>Phân công chi nhánh</th>
              <th>Quản lý</th>
            </tr>
          </thead>
          <tbody>
            {state.value?.slice((page - 1) * 20, page * 20).map((x) => (
              <tr key={x.id}>
                <td>
                  <RelatedName
                    area="identity"
                    path={"/users/" + x.userId}
                    fallback="Chưa tải được tên nhân viên"
                  />
                </td>
                <td>
                  {people.value
                    ?.find((m) => m.id === x.userId)
                    ?.roles.map((r) => roleNames[r as WorkspaceRole] || r)
                    .join(", ") || "—"}
                </td>
                <td>{x.isPrimary ? "Chi nhánh chính" : "Chi nhánh bổ sung"}</td>
                <td>
                  <Link to="/app/organization/users">Hồ sơ nhân viên</Link>{" "}
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    disabled={busy}
                    onClick={() => remove(x.userId)}
                  >
                    Gỡ phân công
                  </button>
                </td>
              </tr>
            ))}
            {!state.value?.length && (
              <tr>
                <td colSpan={4}>
                  {state.loading
                    ? "Đang tải…"
                    : state.error
                      ? "Chưa tải được dữ liệu."
                      : "Chưa có nhân viên được gán."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <DirectoryPagination
        page={page}
        total={state.value?.length ?? 0}
        label="nhân viên"
        onChange={setPage}
      />
    </>
  );
}
function BranchServices({ id }: { id: string }) {
  const [kind, setKind] = useState(() =>
    new URLSearchParams(window.location.hash.slice(1)).get("kind") === "orders"
      ? "orders"
      : "requests",
  );
  function choose(value: string) {
    setKind(value);
    window.history.replaceState(
      null,
      "",
      "#section=requests" + (value === "orders" ? "&kind=orders" : ""),
    );
  }
  return (
    <ServiceCard title="Yêu cầu dịch vụ & lệnh xử lý">
      <div
        className="branch-service-tabs"
        role="group"
        aria-label="Loại hồ sơ dịch vụ"
      >
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-pressed={kind === "requests"}
          onClick={() => choose("requests")}
        >
          Yêu cầu dịch vụ
        </button>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-pressed={kind === "orders"}
          onClick={() => choose("orders")}
        >
          Lệnh công việc
        </button>
      </div>
      <BranchRows
        key={id + kind}
        area={kind === "orders" ? "workorders" : "requestsLive"}
        path={
          (kind === "orders" ? "/work-orders" : "/service-requests") +
          "?branchId=" +
          id
        }
        kind={kind === "orders" ? "orders" : "requests"}
      />
    </ServiceCard>
  );
}
export default function TenantBranchDetail() {
  const { id = "" } = useParams();
  const state = useDirectory<Branch>("organization", "/branches/" + id);
  useEffect(() => {
    const redirect = () => {
      const key = new URLSearchParams(window.location.hash.slice(1)).get(
        "section",
      );
      if (key === "orders")
        window.location.replace("#section=requests&kind=orders");
      if (key === "equipment" || key === "responsibility")
        window.location.replace("#section=overview");
    };
    redirect();
    window.addEventListener("hashchange", redirect);
    return () => window.removeEventListener("hashchange", redirect);
  }, [id]);

  return (
    <SetupPage
      title={state.value?.name ?? "Chi tiết chi nhánh"}
      wide
      back={{ to: "/app/organization/branches", label: "Danh sách chi nhánh" }}
    >
      {state.error && <p role="alert">{state.error}</p>}
      {state.loading && <p role="status">Đang tải chi nhánh…</p>}
      {state.value && (
        <div className="tenant-branch-detail">
          <ServiceSections
            key={id}
            items={[
              {
                key: "overview",
                label: "Tổng quan",
                content: (
                  <ServiceCard title={state.value.code}>
                    <BranchReview
                      key={id}
                      id={id}
                      active={state.value.status === "ACTIVE"}
                    />
                    <ServiceFacts
                      items={[
                        { label: "Địa chỉ", value: state.value.address },
                        {
                          label: "Điện thoại",
                          value: state.value.phone ?? "Chưa ghi nhận",
                        },
                        {
                          label: "Email",
                          value: state.value.email ?? "Chưa ghi nhận",
                        },
                        {
                          label: "Trạng thái",
                          value:
                            state.value.status === "ACTIVE"
                              ? "Đang hoạt động"
                              : "Ngừng hoạt động",
                        },
                        {
                          label: "Ngày tạo",
                          value: new Date(
                            state.value.createdAt,
                          ).toLocaleDateString("vi-VN"),
                        },
                      ]}
                    />
                    <div className="branch-detail-links">
                      <Link to={"/app/reports?branchId=" + id}>
                        Báo cáo dịch vụ
                      </Link>
                      <Link to={"/app/work-orders?branchId=" + id}>
                        Lệnh công việc
                      </Link>
                      <Link to={"/app/service-requests?branchId=" + id}>
                        Yêu cầu dịch vụ
                      </Link>
                    </div>
                  </ServiceCard>
                ),
              },
              {
                key: "staff",
                label: "Nhân viên",
                content: (
                  <ServiceCard title="Nhân viên thuộc chi nhánh">
                    <Staff id={id} />
                  </ServiceCard>
                ),
              },
              {
                key: "sites",
                label: "Địa điểm phụ trách",
                content: (
                  <ServiceCard title="Cơ sở khách hàng phụ trách">
                    <BranchRows
                      key={id + "sites"}
                      area="organization"
                      path={`/branches/${id}/sites`}
                      kind="sites"
                    />
                  </ServiceCard>
                ),
              },
              {
                key: "requests",
                label: "Yêu cầu dịch vụ",
                content: <BranchServices id={id} />,
              },
              {
                key: "maintenance",
                label: "Bảo trì",
                content: (
                  <ServiceCard title="Kế hoạch bảo trì theo chi nhánh">
                    <BranchRows
                      area="maintenance"
                      path={"/maintenance-plans?branchId=" + id}
                      kind="plans"
                    />
                  </ServiceCard>
                ),
              },
              {
                key: "warehouses",
                label: "Kho phụ tùng",
                content: (
                  <ServiceCard title="Kho tại chi nhánh">
                    <BranchRows
                      key={id + "warehouses"}
                      area="inventory"
                      path={"/warehouses?branchId=" + id}
                      kind="warehouses"
                    />
                  </ServiceCard>
                ),
              },
            ]}
          />
        </div>
      )}
    </SetupPage>
  );
}
