import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ChevronRight,
  Download,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { AdminDialog } from "../../routes/administration-ui";
import {
  SetupPage,
  DirectoryPagination,
} from "../../routes/registration-shared";
import { useDirectory, errorText } from "../../routes/registration-data";
import { useBranches } from "../reports/useBranches";
import { downloadBlob, makeXlsx } from "../equipment/spreadsheet";
import { roleNames, type WorkspaceRole } from "./role-workspace";
import type { StaffMember } from "./TenantGovernance";
import "./tenant-log.css";

const groups: Record<string, string> = {
  staff: "Nhân sự",
  branch: "Cơ sở",
  equipment: "Thiết bị",
  policy: "Chính sách",
  stock: "Kho phụ tùng",
  subscription: "Thuê bao",
};
const titles: Record<string, string> = {
  STAFF_INVITATION_CANCELLED: "Thu hồi lời mời nhân viên",
  STAFF_CREATED:"Tạo hồ sơ nhân viên", STAFF_INVITED: "Mời nhân viên",
  STAFF_BRANCH: "Gán cơ sở chính",
  STAFF_REMOVE: "Gỡ phân công",
  STAFF_ROLES: "Thay đổi vai trò",
  STAFF_STATUS: "Đổi trạng thái tài khoản",
  STAFF_RESEND: "Gửi lại lời mời",
  BRANCH_CREATED: "Tạo cơ sở",
  BRANCH_UPDATED: "Chỉnh sửa cơ sở",
  BRANCH_REMOVED: "Xóa cơ sở",
  BRANCH_STATUS: "Đổi trạng thái cơ sở",
  SITE_TRANSFER: "Chuyển địa điểm phục vụ",
  EQUIPMENT_REGISTERED: "Đăng ký thiết bị",
  EQUIPMENT_MOVED: "Di chuyển thiết bị",
  EQUIPMENT_STATUS_CHANGED: "Đổi trạng thái máy",
  EQUIPMENT_DETAILS_UPDATED: "Sửa thông tin thiết bị",
  EQUIPMENT_RESPONSIBILITY_CHANGED: "Đổi cơ sở phụ trách",
  EQUIPMENT_WARRANTY_ADDED: "Bổ sung bảo hành",
  EQUIPMENT_WARRANTY_VOIDED: "Hủy bảo hành",
  MODEL_CREATED: "Tạo model",
  MODEL_UPDATED: "Cập nhật model",
  POLICY_CREATE: "Tạo chính sách",
  POLICY_UPDATE: "Sửa chính sách",
  POLICY_REVISE: "Tạo phiên bản mới",
  POLICY_PUBLISH: "Phát hành chính sách",
  POLICY_RETIRE: "Ngừng chính sách",
  POLICY_REACTIVATE: "Kích hoạt lại chính sách",
  POLICY_PACKAGE_CREATED: "Tạo gói bảo trì",
  POLICY_PACKAGE_RETIRED: "Ngừng gói bảo trì",
  PART_CREATE: "Tạo phụ tùng",
  PART_UPDATE: "Cập nhật phụ tùng",
  PART_PRICING_UPDATED: "Điều chỉnh giá phụ tùng",
  WAREHOUSE_CREATE: "Tạo kho",
  WAREHOUSE_UPDATE: "Cập nhật kho",
  STOCK_THRESHOLD: "Thay đổi định mức",
  ADJUST_IN: "Điều chỉnh tăng tồn",
  ADJUST_OUT: "Điều chỉnh giảm tồn",
  RESTOCK_SUBMITTED: "Gửi đề xuất kho",
  RESTOCK_DRAFT: "Rút đề xuất kho",
  RESTOCK_CANCELLED: "Hủy đề xuất kho",
  RESTOCK_WAITING: "Duyệt đề xuất kho",
  RESTOCK_REJECTED: "Từ chối đề xuất kho",
  RESTOCK_RETURNED: "Yêu cầu sửa đề xuất",
  RESTOCK_COMPLETED: "Hoàn tất đề xuất kho",
  WARRANTY_CREATE: "Tạo chính sách bảo hành",
  WARRANTY_UPDATE: "Sửa chính sách bảo hành",
  WARRANTY_REVISE: "Tạo phiên bản bảo hành",
  WARRANTY_PUBLISH: "Phát hành bảo hành",
  WARRANTY_RETIRE: "Ngừng chính sách bảo hành",
  WARRANTY_REACTIVATE: "Kích hoạt lại bảo hành",
  RESTOCK_DISCREPANCY: "Ghi nhận chênh lệch kho",
  CONTRACT_AMENDED: "Ghi nhận phụ lục",
  PRIMARY_PERIOD_CONFIRMED: "Xác nhận kỳ thuê bao",
  LEGACY_TERMS_CONFIRMED: "Xác nhận điều khoản",
  UPGRADE_REQUEST_CREATED: "Đề xuất nâng cấp",
  UPGRADE_REQUEST_PROCESSING: "Tiếp nhận nâng cấp",
  UPGRADE_REQUEST_CANCELLED: "Hủy đề xuất nâng cấp",
  UPGRADE_REQUEST_APPROVED: "Duyệt nâng cấp",
  UPGRADE_REQUEST_REJECTED: "Từ chối nâng cấp",
  UPGRADE_REQUEST_COMPLETED: "Hoàn tất nâng cấp",
  UPGRADE_REQUEST_APPLIED: "Áp dụng gói mới",
};
const fields: Record<string, string> = {
  name: "Tên",
  address: "Địa chỉ",
  email: "Email",
  phone: "Điện thoại",
  code: "Mã",
  sku: "Mã phụ tùng",
  branchId: "Cơ sở",
  roles: "Vai trò",
  status: "Trạng thái",
  count: "Số địa điểm",
  revision: "Phiên bản",
  expiresAt: "Hết hạn",
  quantity: "Số lượng",
  minQuantity: "Định mức",
  standardPrice: "Giá niêm yết",
  unit: "Đơn vị",
  isDefault: "Mặc định",
  soldBranchId: "Cơ sở bán",
  serviceBranchId: "Cơ sở phục vụ",
  customerSiteId: "Cơ sở",
  locationId: "Vị trí",
  displayName: "Tên máy",
  assetCode: "Mã máy",
  serialNumber: "Số sê-ri",
  purchaseDate: "Ngày mua",
  installationDate: "Ngày lắp",
  startDate: "Bắt đầu",
  endDate: "Kết thúc",
  handoverDate: "Bàn giao",
  manufacturer: "Hãng",
  modelCode: "Mã model",
  category: "Loại",
  warrantyMonths: "Số tháng bảo hành",
  number: "Số hợp đồng",
  plan: "Gói",
  targetPlanId: "Gói đề xuất",
  planId: "Gói",
  startsOn: "Bắt đầu",
  primary: "Kỳ chính",
  effectiveOn: "Hiệu lực",
};
const statuses: Record<string, string> = {
  ACTIVE: "Hoạt động",
  INACTIVE: "Ngừng hoạt động",
  INVITED: "Chờ kích hoạt",
  SUSPENDED: "Tạm khóa",
  DISABLED: "Vô hiệu hóa",
  PROCESSING: "Đang xử lý",
  PENDING: "Chờ xử lý",
  REJECTED: "Đã từ chối",
  APPROVED: "Đã duyệt",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn tất",
  DRAFT: "Bản nháp",
  PUBLISHED: "Đã phát hành",
  RETIRED: "Ngừng sử dụng",
  IN_SERVICE: "Đang bảo dưỡng",
  OUT_OF_SERVICE: "Ngừng vận hành",
};
type Entry = {
  id: string;
  group: string;
  actorName: string;
  occurredAt: string;
  action: string;
  targetId: string;
  targetName: string;
  warehouseId?: string;
  branchName: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  reason?: string;
};
type Result = {
  items: Entry[];
  options: string[];
  total: number;
  missing: string[];
  asOf: string;
};
const date = (offset = 0) =>
  new Date(Date.now() + 25200000 - offset * 86400000)
    .toISOString()
    .slice(0, 10);
const stamp = (v: string) =>
  new Date(v).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
const display = (v: unknown): string =>
  v == null
    ? "—"
    : Array.isArray(v)
      ? v.map((r) => roleNames[r as WorkspaceRole] || r).join(", ")
      : typeof v === "boolean"
        ? v
          ? "Có"
          : "Không"
        : typeof v === "number"
          ? v.toLocaleString("vi-VN")
          : typeof v === "string" && /^\d{4}-\d{2}-\d{2}T/.test(v)
            ? stamp(v)
            : typeof v === "string" && /^[a-f0-9-]{36}$/i.test(v)
              ? "Mã …" + v.slice(-6)
              : Object.hasOwn(statuses, String(v))
                ? statuses[String(v)]
                : String(v);
const caption = (r: Entry) =>
  r.action === "STAFF_STATUS"
    ? r.after.status === "SUSPENDED"
      ? "Tạm khóa tài khoản"
      : "Mở khóa tài khoản"
    : titles[r.action] || "Cập nhật " + groups[r.group].toLowerCase();
const target = (r: Entry) =>
  r.targetName
    ? display(r.targetName)
    : groups[r.group] + " · …" + r.targetId.slice(-6);
const changes = (r: Entry) =>
  Array.from(
    new Set([...Object.keys(r.before), ...Object.keys(r.after)]),
  ).filter((k) => JSON.stringify(r.before[k]) !== JSON.stringify(r.after[k]));
function source(r: Entry) {
  if (r.group === "equipment") return "/app/equipment/" + r.targetId;
  if (r.group === "policy") return "/app/equipment-models/" + r.targetId;
  if (r.group === "subscription") return "/app/subscription";
  if (r.group === "staff")
    return "/app/organization/users?staffId=" + r.targetId;
  if (r.group === "branch")
    return (
      "/app/organization/branches" +
      (r.action === "BRANCH_REMOVED" ? "" : "/" + r.targetId)
    );
  if (r.action.startsWith("WAREHOUSE"))
    return "/app/inventory/warehouses/" + r.targetId;
  if (r.warehouseId)
    return (
      "/app/inventory/warehouses/" +
      r.warehouseId +
      (r.action.startsWith("RESTOCK") ? "?tab=restock" : "/parts/" + r.targetId)
    );
  return r.action.startsWith("PART")
    ? "/app/inventory/parts/" + r.targetId
    : "/app/inventory/transactions";
}
function Detail({ row: r, close }: { row: Entry; close: () => void }) {
  const diff = changes(r);
  return (
    <AdminDialog className="activity-drawer" title={caption(r)} close={close}>
      <div className="activity-content">
        <p className="activity-kicker">{groups[r.group]}</p>
        <h3>{target(r)}</h3>
        <dl>
          {[
            ["Người thực hiện", r.actorName],
            ["Thời gian", stamp(r.occurredAt)],
            ["Cơ sở", r.branchName || "Chưa ghi nhận"],
          ].map(([key, v]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <h4>Nội dung thay đổi</h4>
        {diff.length ? (
          <table>
            <thead>
              <tr>
                <th>Thông tin</th>
                <th>Trước</th>
                <th>Sau</th>
              </tr>
            </thead>
            <tbody>
              {diff.map((k) => (
                <tr key={k}>
                  <td>{fields[k] || k}</td>
                  <td>{display(r.before[k])}</td>
                  <td>
                    <strong>{display(r.after[k])}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p>Nguồn chỉ ghi nhận hành động, chưa có giá trị đối chiếu.</p>
        )}
        {r.reason && (
          <>
            <h4>Lý do</h4>
            <p>{r.reason}</p>
          </>
        )}
        <Link className="ws-button" to={source(r)}>
          Mở hồ sơ liên quan <ChevronRight size={16} />
        </Link>
      </div>
    </AdminDialog>
  );
}
const initial = () => ({
  q: "",
  from: date(29),
  to: date(),
  group: "",
  action: "",
  actorId: "",
  branchId: "",
});
export function TenantLog() {
  const [params] = useSearchParams();
  const user = params.get("userId");
  return <Log key={user || "all"} user={user} />;
}
function Log({ user }: { user: string | null }) {
  const [filter, setFilter] = useState(initial),
    [draft, setDraft] = useState(initial),
    [advanced, toggle] = useState(false),
    [page, turn] = useState(1),
    [row, open] = useState<Entry | null>(null),
    [asOf, refresh] = useState(() => new Date().toISOString()),
    [busy, exporting] = useState(false),
    [error, report] = useState("");
  const branches = useBranches(advanced, 0);
  const people = useDirectory<StaffMember[]>(
    "organization",
    advanced || user ? "/branches/review/staff" : null,
  );
  function path(n: number, size = 20) {
    const query = new URLSearchParams({
      page: String(n),
      pageSize: String(size),
      asOf,
    });
    for (const [k, v] of Object.entries(filter)) if (v) query.set(k, v);
    return (
      "/branches/review/events" +
      (user ? "/" + encodeURIComponent(user) : "") +
      "?" +
      query
    );
  }
  const state = useDirectory<Result>("organization", path(page));
  const response = state.value;
  // A previous server build only returned raw events. Never render those as a complete page.
  const data =
    response &&
    Number.isInteger(response.total) &&
    Array.isArray(response.missing) &&
    Array.isArray(response.items) &&
    response.items.every(
      (r) =>
        r &&
        Object.hasOwn(groups, r.group) &&
        r.before &&
        r.after &&
        typeof r.targetId === "string",
    )
      ? response
      : null;
  const apply = (v: typeof filter) => {
    if (
      v.from > v.to ||
      Date.parse(v.to) - Date.parse(v.from) > 92 * 86400000
    ) {
      report("Chọn khoảng thời gian hợp lệ, tối đa 93 ngày.");
      return;
    }
    report("");
    turn(1);
    setDraft(v);
    setFilter(v);
    refresh(new Date().toISOString());
  };
  async function excel() {
    if (!data) return;
    const generation = getSessionGeneration();
    exporting(true);
    report("");
    try {
      const all: Entry[] = [];
      for (let n = 1; all.length < data.total; n++) {
        const part = await api.organization<Result>(path(n, 100));
        if (generation !== getSessionGeneration()) return;
        if (
          part.missing.length ||
          part.total !== data.total ||
          !part.items.length
        )
          throw new Error(
            "Dữ liệu đã thay đổi hoặc thiếu nguồn. Hãy làm mới trước khi xuất.",
          );
        all.push(...part.items);
      }
      const headers = [
        "Thời gian",
        "Người thực hiện",
        "Nhóm",
        "Hành động",
        "Đối tượng",
        "Cơ sở",
        "Chi tiết thay đổi",
        "Lý do",
      ];
      const rows = all.map((r) =>
        Object.fromEntries(
          [
            stamp(r.occurredAt),
            r.actorName,
            groups[r.group],
            caption(r),
            target(r),
            r.branchName,
            changes(r)
              .map(
                (k) =>
                  (fields[k] || k) +
                  ": " +
                  display(r.before[k]) +
                  " → " +
                  display(r.after[k]),
              )
              .join(" | "),
            r.reason || "",
          ].map((v, i) => [headers[i], v]),
        ),
      );
      downloadBlob(
        new Blob([makeXlsx(headers, rows, "Nhật ký")], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
        "nhat-ky-" + filter.from + "-" + filter.to + ".xlsx",
      );
    } catch (e) {
      report(errorText(e));
    } finally {
      exporting(false);
    }
  }
  const set = (key: keyof typeof draft, value: string) =>
    setDraft({
      ...draft,
      [key]: value,
      ...(key === "group" ? { action: "" } : {}),
    });
  const count = [
    filter.group,
    filter.action,
    filter.actorId,
    filter.branchId,
  ].filter(Boolean).length;
  return (
    <SetupPage
      title="Nhật ký hoạt động"
      className="portal-org"
      wide
      actions={
        <>
          <button
            className="ws-button ws-button--secondary"
            disabled={busy}
            onClick={() => apply(filter)}
          >
            <RefreshCw size={16} />
            Làm mới
          </button>
          <button
            className="ws-button"
            disabled={busy || !data?.total || !!data.missing.length}
            onClick={excel}
          >
            <Download size={16} />
            {busy ? "Đang xuất…" : "Xuất Excel"}
          </button>
        </>
      }
    >
      <section className="activity-log m1-card registration-directory">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            apply(draft);
          }}
        >
          <div className="activity-bar">
            <label className="activity-search">
              <Search size={17} />
              <input
                type="search"
                maxLength={100}
                aria-label="Tìm trong nhật ký"
                placeholder="Tìm người thực hiện, tên hoặc mã hồ sơ…"
                value={draft.q}
                onChange={(e) => set("q", e.target.value)}
              />
            </label>
            <select
              aria-label="Khoảng thời gian"
              value={
                [1, 7, 30, 90].find(
                  (n) => draft.from === date(n - 1) && draft.to === date(),
                ) || "custom"
              }
              onChange={(e) => {
                if (e.target.value === "custom") {
                  toggle(true);
                  return;
                }
                apply({
                  ...draft,
                  from: date(Number(e.target.value) - 1),
                  to: date(),
                  action: "",
                });
              }}
            >
              <option value="1">Hôm nay</option>
              {[7, 30, 90].map((n) => (
                <option value={n} key={n}>
                  {n} ngày qua
                </option>
              ))}
              <option value="custom">Tùy chọn ngày</option>
            </select>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              aria-expanded={advanced}
              onClick={() => toggle(!advanced)}
            >
              <SlidersHorizontal size={16} />
              Bộ lọc {count > 0 && "(" + count + ")"}
            </button>
            <button type="submit" className="ws-button">
              Tìm kiếm
            </button>
          </div>
          {advanced && (
            <div className="activity-filters">
              <label>
                Từ ngày
                <input
                  required
                  type="date"
                  max={date()}
                  value={draft.from}
                  onChange={(e) => set("from", e.target.value)}
                />
              </label>
              <label>
                Đến ngày
                <input
                  required
                  type="date"
                  max={date()}
                  value={draft.to}
                  onChange={(e) => set("to", e.target.value)}
                />
              </label>
              <label>
                Người thực hiện
                <select
                  value={draft.actorId}
                  onChange={(e) => set("actorId", e.target.value)}
                >
                  <option value="">Tất cả nhân viên</option>
                  {people.value?.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} · {m.email}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Cơ sở
                <select
                  value={draft.branchId}
                  onChange={(e) => set("branchId", e.target.value)}
                >
                  <option value="">Tất cả cơ sở</option>
                  {branches.items.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Nhóm nghiệp vụ
                <select
                  value={draft.group}
                  onChange={(e) => set("group", e.target.value)}
                >
                  <option value="">Tất cả nhóm</option>
                  {Object.entries(groups)
                    .filter(([key]) => !user || key === "staff")
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Hành động
                <select
                  value={draft.action}
                  onChange={(e) => set("action", e.target.value)}
                >
                  <option value="">Tất cả hành động</option>
                  {Object.entries(titles)
                    .filter(
                      ([key]) =>
                        !draft.group ||
                        (
                          {
                            staff: /^STAFF/,
                            branch: /^(BRANCH|SITE)/,
                            equipment: /^EQUIPMENT/,
                            policy: /^(MODEL|POLICY|WARRANTY)/,
                            stock: /^(PART|RESTOCK|ADJUST|WAREHOUSE|STOCK)/,
                            subscription: /^(UPGRADE|CONTRACT|PRIMARY|LEGACY)/,
                          } as Record<string, RegExp>
                        )[draft.group].test(key),
                    )
                    .map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                </select>
              </label>
              {(people.error || branches.error) && (
                <p role="alert">{people.error || branches.error}</p>
              )}
            </div>
          )}
        </form>
        <div className="activity-meta">
          <span>
            {data ? data.total + " hoạt động" : "Nhật ký"} ·{" "}
            {filter.from.split("-").reverse().join("/")} –{" "}
            {filter.to.split("-").reverse().join("/")}
            {filter.group && " · " + groups[filter.group]}
            {filter.q && " · “" + filter.q + "”"}
          </span>
          {user && (
            <Link to="/app/organization/activity">
              Bỏ lọc ·{" "}
              {people.value?.find((m) => m.id === user)?.fullName ||
                "nhân viên"}
            </Link>
          )}
          <button type="button" onClick={() => apply(initial())}>
            Đặt lại
          </button>
        </div>
        {(error || state.error) && <p role="alert">{error || state.error}</p>}
        {response && !data && (
          <p role="alert">
            Phiên bản API nhật ký chưa tương thích. Hãy khởi động lại backend
            rồi chọn Làm mới.
          </p>
        )}
        {!!data?.missing.length && (
          <p role="alert">
            Dữ liệu chưa đầy đủ. Tạm ngừng xuất Excel vì thiếu nguồn{" "}
            {data.missing.join(", ")}.
          </p>
        )}
        <div className="activity-scroll registration-directory__table admin-directory__table" tabIndex={0}>
          <table>
            <thead>
              <tr>
                {[
                  "Thời gian",
                  "Người thực hiện",
                  "Hành động",
                  "Đối tượng",
                  "Cơ sở",
                  "",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((r) => (
                <tr key={r.id} onClick={() => open(r)}>
                  <td>
                    {stamp(r.occurredAt).split(" ")[0]}
                    <small>
                      {stamp(r.occurredAt).split(" ").slice(1).join(" ")}
                    </small>
                  </td>
                  <td>{r.actorName}</td>
                  <td>
                    <button
                      className="activity-action"
                      data-tone={
                        /REJECT|CANCEL|VOID|REMOV|RETIRE/.test(r.action) ||
                        r.after.status === "SUSPENDED" ||
                        r.after.status === "INACTIVE"
                          ? "red"
                          : /APPROV|WAITING|COMPLETE|APPLIED|PUBLISH/.test(
                                r.action,
                              )
                            ? "green"
                            : /BRANCH|TRANSFER|MOVED|ADJUST/.test(r.action)
                              ? "amber"
                              : "blue"
                      }
                    >
                      {caption(r)}
                    </button>
                  </td>
                  <td>
                    {target(r)}
                    <small>{groups[r.group]}</small>
                  </td>
                  <td>{r.branchName || "—"}</td>
                  <td>
                    <ChevronRight size={16} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {state.loading ? (
          <p role="status">Đang tải nhật ký…</p>
        ) : (
          data &&
          !data.items.length &&
          !data.missing.length && (
            <p>
              Không có hoạt động phù hợp. Hãy thử đổi khoảng ngày hoặc bỏ bớt bộ
              lọc.
            </p>
          )
        )}
        {data && (
          <DirectoryPagination
            page={page}
            total={data.total}
            label="hoạt động"
            onChange={turn}
          />
        )}
      </section>
      {row && <Detail row={row} close={() => open(null)} />}
    </SetupPage>
  );
}
