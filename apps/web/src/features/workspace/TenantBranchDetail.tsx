import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDirectory } from "../../routes/registration-data";
import {
  DirectoryPagination,
  SetupPage,
} from "../../routes/registration-shared";
import { ServiceCard, ServiceSections } from "./ServiceDetailUI";
import { RelatedName } from "./WorkspaceUI";
import { StatusBadge } from "../../components/Badges";
import { BranchReview, WarehouseCells } from "./TenantGovernance";
import { maintenanceLabel } from "../equipment/maintenance-label";
import type { Page } from "../../types/domain";
import {
  BranchForm,
  SiteFacts,
  UsersPage,
} from "../../routes/LiveAdministration";
import TableToolbar from "./TableToolbar";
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
  choose,
}: {
  choose?: (value: string) => void;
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
    <section
      className="m1-card registration-directory"
      aria-label={
        {
          sites: "Địa điểm phụ trách",
          equipment: "Thiết bị",
          requests: "Yêu cầu dịch vụ",
          orders: "Lệnh công việc",
          plans: "Kế hoạch bảo trì",
          warehouses: "Kho phụ tùng",
        }[kind]
      }
    >
      <TableToolbar
        query={q}
        onQuery={(value) => {
          setQ(value);
          setPage(1);
        }}
        placeholder="Tìm theo mã hoặc tên…"
        onReset={() => {
          setQ("");
          setPage(1);
        }}
      >
        {choose && (
          <label>
            Loại hồ sơ
            <select
              value={kind}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="requests">Yêu cầu dịch vụ</option>
              <option value="orders">Lệnh công việc</option>
            </select>
          </label>
        )}
      </TableToolbar>
      {data.error && (
        <p className="ws-card-body" role="alert">
          {data.error}
        </p>
      )}
      <div
        className="registration-directory__table admin-directory__table"
        role="region"
        aria-label="Danh sách hồ sơ"
        tabIndex={0}
      >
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
                <th scope="col" key={label}>
                  {label}
                </th>
              ))}
              <th scope="col">Trạng thái</th>
              <th scope="col" className="admin-directory__actions">
                Thao tác
              </th>
            </tr>
          </thead>
          <tbody>
            {data.value?.items.map((x) => (
              <tr key={x.id}>
                <td>
                  <Link className="registration-directory__name" to={target(x)}>
                    {kind === "plans" && x.name
                      ? maintenanceLabel(x.name)
                      : x.name ||
                        x.title ||
                        x.assetCode ||
                        x.code ||
                        x.requestNo ||
                        x.workOrderNo ||
                        "Xem hồ sơ"}
                  </Link>
                  {(x.name || x.title || x.assetCode) && (
                    <small>{x.code || x.requestNo || x.workOrderNo}</small>
                  )}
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
                <td className="admin-directory__actions">
                  <div className="portal-branch-actions">
                    <Link
                      className="row-icon-action"
                      to={target(x)}
                      title="Xem chi tiết"
                      aria-label={`Xem chi tiết ${x.name || x.title || x.code || x.requestNo || x.workOrderNo || "hồ sơ"}`}
                    >
                      <ArrowRight size={16} aria-hidden="true" />
                    </Link>
                  </div>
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
      {((data.value?.total ?? 0) > 0 || page > 1) && (
        <DirectoryPagination
          page={page}
          total={data.value?.total ?? 0}
          label="hồ sơ"
          onChange={setPage}
        />
      )}
    </section>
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
      window.history.state,
      "",
      "#section=requests" + (value === "orders" ? "&kind=orders" : ""),
    );
  }
  return (
    <BranchRows
      choose={choose}
      key={id + kind}
      area={kind === "orders" ? "workorders" : "requestsLive"}
      path={
        (kind === "orders" ? "/work-orders" : "/service-requests") +
        "?branchId=" +
        id
      }
      kind={kind === "orders" ? "orders" : "requests"}
    />
  );
}
export default function TenantBranchDetail() {
  const { id = "" } = useParams();
  const [revision, refresh] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const state = useDirectory<Branch>(
    "organization",
    "/branches/" + id,
    revision,
  );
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
      title={state.value?.name ?? "Chi tiết cơ sở"}
      className="portal-org portal-branch-page portal-branch-page--detail"
      wide
      back={{ to: "/app/organization/branches", label: "Về danh sách cơ sở" }}
    >
      {state.error && <p role="alert">{state.error}</p>}
      {state.loading && <p role="status">Đang tải cơ sở…</p>}
      {editing === id && state.value && (
        <BranchForm
          row={state.value}
          close={() => setEditing(null)}
          saved={() => {
            setEditing(null);
            refresh((n) => n + 1);
          }}
        />
      )}
      {state.value && (
        <div className="admin-stack portal-branch-detail">
          <ServiceSections
            key={id}
            items={[
              {
                key: "overview",
                label: "Thông tin cơ sở",
                content: (
                  <div className="sd-stack">
                    <SiteFacts site={state.value} onEdit={() => setEditing(id)}>
                      <dl className="company-contact">
                        <div>
                          <dt>Điện thoại</dt>
                          <dd>{state.value.phone || "Chưa cập nhật"}</dd>
                        </div>
                        <div>
                          <dt>Email</dt>
                          <dd>{state.value.email || "Chưa cập nhật"}</dd>
                        </div>
                        <div>
                          <dt>Ngày tạo</dt>
                          <dd>
                            {new Date(state.value.createdAt).toLocaleDateString(
                              "vi-VN",
                            )}
                          </dd>
                        </div>
                      </dl>
                    </SiteFacts>
                    <div className="ws-actions">
                      <Link
                        className="ws-button ws-button--secondary"
                        to={"/app/reports?branchId=" + id}
                      >
                        Báo cáo dịch vụ
                      </Link>
                      <Link
                        className="ws-button ws-button--secondary"
                        to={"/app/work-orders?branchId=" + id}
                      >
                        Lệnh công việc
                      </Link>
                      <Link
                        className="ws-button ws-button--secondary"
                        to={"/app/service-requests?branchId=" + id}
                      >
                        Yêu cầu dịch vụ
                      </Link>
                    </div>
                    <ServiceCard title="Đội ngũ tại cơ sở">
                      <BranchReview
                        key={id}
                        id={id}
                        active={state.value.status === "ACTIVE"}
                      />
                    </ServiceCard>
                  </div>
                ),
              },
              {
                key: "staff",
                label: "Nhân sự",
                content: <UsersPage key={id} branch={state.value} />,
              },
              {
                key: "sites",
                label: "Địa điểm phụ trách",
                content: (
                  <BranchRows
                    key={id + "sites"}
                    area="organization"
                    path={`/branches/${id}/sites`}
                    kind="sites"
                  />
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
                  <BranchRows
                    area="maintenance"
                    path={"/maintenance-plans?branchId=" + id}
                    kind="plans"
                  />
                ),
              },
              {
                key: "warehouses",
                label: "Kho phụ tùng",
                content: (
                  <BranchRows
                    key={id + "warehouses"}
                    area="inventory"
                    path={"/warehouses?branchId=" + id}
                    kind="warehouses"
                  />
                ),
              },
            ]}
          />
        </div>
      )}
    </SetupPage>
  );
}
