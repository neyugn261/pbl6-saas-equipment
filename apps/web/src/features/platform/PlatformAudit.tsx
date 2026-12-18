import { PlatformFilters } from "./PlatformFilters";
import { useState } from "react";
import { Link } from "react-router-dom";
import { AdminDialog, Screen, State } from "../../routes/administration-ui";
import { useDirectory } from "../../routes/registration-data";
import { ServiceCard } from "../workspace/ServiceDetailUI";
import PlatformPicker from "./PlatformPicker";
import { useTenantLabels } from "./tenant-labels";
import { money, vnDate } from "./platform-data";

const actions: Record<string, string> = {
  UPGRADE_REQUEST_CREATED: "Gửi đề xuất nâng cấp",
  UPGRADE_REQUEST_APPROVED: "Duyệt đề xuất nâng cấp",
  UPGRADE_REQUEST_PROCESSING: "Tiếp nhận đề xuất nâng cấp",
  UPGRADE_REQUEST_REJECTED: "Từ chối đề xuất nâng cấp",
  UPGRADE_REQUEST_APPLIED: "Ghi nhận phụ lục nâng cấp",
  UPGRADE_REQUEST_COMPLETED: "Ghi nhận nâng cấp hoàn tất",
  UPGRADE_REQUEST_CANCELLED: "Rút đề xuất nâng cấp",
  CONTRACT_AMENDED: "Ghi nhận phụ lục hợp đồng",
  TENANT_CREATED: "Tạo doanh nghiệp",
  TENANT_UPDATED: "Sửa doanh nghiệp",
  TENANT_STATUS_CHANGED: "Đổi trạng thái doanh nghiệp",
  PLAN_CREATED: "Tạo gói thuê bao",
  PLAN_UPDATED: "Sửa gói thuê bao",
  CONTRACT_CREATED: "Tạo hợp đồng",
  CONTRACT_RENEWED: "Gia hạn hợp đồng",
  CONTRACT_TERMINATED: "Chấm dứt hợp đồng",
  PRIMARY_PERIOD_CONFIRMED: "Xác nhận kỳ chính",
  LEGACY_TERMS_CONFIRMED: "Bổ sung điều khoản cũ",
  SUBSCRIPTION_REQUEST_REVIEWED: "Xác minh đăng ký",
  SUBSCRIPTION_REQUEST_APPROVED: "Duyệt đăng ký",
  SUBSCRIPTION_REQUEST_REJECTED: "Từ chối đăng ký",
  TENANT_ADMIN_INVITED: "Mời quản trị viên",
  TENANT_ADMIN_INVITATION_RESENT: "Gửi lại lời mời",
  TENANT_ADMIN_INVITATION_CANCELLED: "Hủy lời mời",
  TENANT_ADMIN_UPDATED: "Sửa tài khoản quản trị",
  TENANT_ADMIN_STATUS_CHANGED: "Đổi trạng thái quản trị viên",
  TENANT_ADMIN_PASSWORD_RESET: "Yêu cầu đặt lại mật khẩu",
  ADMIN_INVITATION_QUEUED: "Tiếp nhận lời mời quản trị",
  ADMIN_INVITATION_CANCELLED: "Hủy lời mời quản trị",
  ADMIN_STATUS_CHANGED: "Đổi trạng thái quản trị",
  ADMIN_PASSWORD_RESET_REQUESTED: "Yêu cầu đặt lại mật khẩu",
  ADMIN_PASSWORD_REISSUE_QUEUED: "Tiếp nhận cấp lại mật khẩu",
};
const targetNames: Record<string, string> = {
  UPGRADE_REQUEST: "Đề xuất nâng cấp",
  TENANT: "Doanh nghiệp",
  Tenant: "Doanh nghiệp",
  PLAN: "Gói thuê bao",
  SUBSCRIPTION_PLAN: "Gói thuê bao",
  TENANT_CONTRACT: "Hợp đồng",
  CONTRACT: "Hợp đồng",
  SUBSCRIPTION_REQUEST: "Yêu cầu đăng ký",
  USER: "Tài khoản",
  TENANT_ADMIN: "Quản trị viên",
};
const sourceName = (value: string) =>
  value === "identity"
    ? "Tài khoản"
    : value === "organization"
      ? "Doanh nghiệp"
      : value;

type Audit = {
  id: string;
  action: string;
  actorId: string;
  tenantId: string | null;
  targetType: string;
  targetId: string;
  occurredAt: string;
  source: string;
  reason: string | null;
  before: unknown;
  after: unknown;
};
const fieldNames: Record<string, string> = {
  name: "Tên",
  code: "Mã",
  status: "Trạng thái",
  legalName: "Tên pháp lý",
  taxCode: "Mã số thuế",
  address: "Địa chỉ",
  email: "Email",
  phone: "Điện thoại",
  planId: "Gói thuê bao",
  primary: "Kỳ chính",
  monthlyPrice: "Giá tháng",
  equipmentLimit: "Hạn mức thiết bị",
  userLimit: "Hạn mức tài khoản",
  branchLimit: "Hạn mức chi nhánh",
  active: "Đang cung cấp",
  version: "Phiên bản",
  fullName: "Họ tên",
  description: "Mô tả",
  reason: "Lý do",
  startsOn: "Bắt đầu",
  endsOn: "Kết thúc",
  endsExclusive: "Thời điểm hết hiệu lực",
  createdAt: "Tạo lúc",
  updatedAt: "Cập nhật lúc",
};
function flatten(value: unknown, prefix = ""): Record<string, string> {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object")
    return { [prefix || "Giá trị"]: String(value) };
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, v]) => {
      const label = prefix
        ? `${prefix} / ${fieldNames[key] ?? key}`
        : (fieldNames[key] ?? key);
      return v && typeof v === "object"
        ? Object.entries(flatten(v, label))
        : [
            [
              label,
              v === null
                ? "—"
                : typeof v === "boolean"
                  ? v
                    ? "Có"
                    : "Không"
                  : ["monthlyPrice", "total", "mrr"].includes(key) &&
                      typeof v === "number"
                    ? money(v)
                    : ["startsOn", "endsOn", "createdAt", "updatedAt"].includes(
                          key,
                        ) &&
                        typeof v === "string" &&
                        Number.isFinite(Date.parse(v))
                      ? vnDate(v)
                      : key === "status"
                        ? ((
                            {
                              PENDING: "Chờ tiếp nhận",
                              PROCESSING: "Đang xác minh",
                              APPROVED: "Đã phê duyệt",
                              REJECTED: "Đã từ chối",
                              ACTIVE: "Hoạt động",
                              INVITED: "Chờ kích hoạt",
                              SUSPENDED: "Tạm khóa",
                              DISABLED: "Vô hiệu hóa",
                            } as Record<string, string>
                          )[String(v)] ?? String(v))
                        : String(v),
            ],
          ];
    }),
  );
}
export default function PlatformAudit({ tenantId }: { tenantId?: string }) {
  const [action, setAction] = useState(""),
    [actor, setActor] = useState(""),
    [tenant, setTenant] = useState(""),
    [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [stack, setStack] = useState([""]),
    [revision, refresh] = useState(0),
    [selected, select] = useState<Audit | null>(null);
  const [copyFeedback, setCopyFeedback] = useState("");
  const query = new URLSearchParams({ pageSize: "20" });
  if (tenantId || tenant) query.set("tenantId", tenantId || tenant);
  if (action) query.set("action", action);
  if (actor) query.set("actorId", actor);
  if (from) query.set("from", new Date(`${from}T00:00:00+07:00`).toISOString());
  if (to)
    query.set(
      "to",
      new Date(Date.parse(`${to}T00:00:00+07:00`) + 86399999).toISOString(),
    );
  if (stack.at(-1)) query.set("cursor", stack.at(-1)!);
  const invalid = !!(from && to && from > to),
    data = useDirectory<{
      items: Audit[];
      nextCursor: string | null;
      incomplete: boolean;
    }>(
      "organization",
      invalid ? null : `/platform/audit-logs?${query}`,
      revision,
    );
  const labels = useTenantLabels(
    data.value?.items.flatMap((r) => (r.tenantId ? [r.tenantId] : [])) ?? [],
  );
  const reset = () => {
    setAction("");
    setActor("");
    setTenant("");
    setFrom("");
    setTo("");
    setStack([""]);
  };
  const reload = () => {
    setStack([""]);
    refresh((r) => r + 1);
  };
  const changes = selected
    ? { before: flatten(selected.before), after: flatten(selected.after) }
    : null;
  const content = (
    <ServiceCard flushBody title="Hoạt động quản trị">
      <PlatformFilters
        reset={reset}
        count={[from, to, actor].filter(Boolean).length}
        advanced={
          <>
            <label>
              Từ ngày · giờ Việt Nam
              <input
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setStack([""]);
                }}
              />
            </label>
            <label>
              Đến hết ngày
              <input
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setStack([""]);
                }}
              />
            </label>
            <label>
              Mã người thao tác
              <input
                placeholder="Dán mã người thao tác"
                value={actor}
                onChange={(e) => {
                  setActor(e.target.value);
                  setStack([""]);
                }}
              />
            </label>
          </>
        }
      >
        {!tenantId && (
          <PlatformPicker
            label="Doanh nghiệp"
            path="/tenants"
            selected={tenant}
            onChange={(id) => {
              setTenant(id);
              setStack([""]);
            }}
          />
        )}
        <label>
          Hành động
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setStack([""]);
            }}
          >
            <option value="">Tất cả hành động</option>
            {Object.entries(actions).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </PlatformFilters>
      {invalid && (
        <p role="alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</p>
      )}
      <State {...data} retry={reload} />
      {data.value?.incomplete && (
        <p role="alert">
          Một nguồn chưa đọc được. Dữ liệu chưa đầy đủ; phân trang tạm dừng để
          tránh bỏ sót. Vui lòng làm mới.
        </p>
      )}
      {data.value && (
        <>
          <div className="ws-table-wrap">
            <table className="ws-table platform-audit-table platform-actions-table">
              <thead>
                <tr>
                  <th>Thời điểm</th>
                  <th>Thao tác / đối tượng</th>
                  <th>Doanh nghiệp</th>
                  <th>Người thao tác / nguồn</th>
                  <th>Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {data.value.items.map((r) => (
                  <tr key={`${r.source}:${r.id}`}>
                    <td>{new Date(r.occurredAt).toLocaleString("vi-VN")}</td>
                    <td>
                      {actions[r.action] ?? r.action}
                      <small>
                        {targetNames[r.targetType] ?? "Hồ sơ quản trị"}
                      </small>
                    </td>
                    <td>
                      {r.tenantId ? (
                        <Link to={`/admin/tenants/${r.tenantId}`}>
                          {labels.value?.find((l) => l.id === r.tenantId)
                            ?.name ?? "Xem doanh nghiệp"}
                        </Link>
                      ) : (
                        "Nền tảng"
                      )}
                    </td>
                    <td>
                      <span className="platform-id">{r.actorId}</span>
                      <small>{sourceName(r.source)}</small>
                    </td>
                    <td>
                      <button
                        className="ws-button ws-button--secondary"
                        onClick={() => select(r)}
                      >
                        Xem thay đổi
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!data.value.items.length && (
            <div className="platform-empty">
              <strong>Chưa có hoạt động phù hợp</strong>Thử thay đổi hoặc xóa bộ
              lọc.
            </div>
          )}
          <div className="ws-actions platform-audit-pagination">
            <button
              className="ws-button ws-button--secondary"
              disabled={stack.length === 1}
              onClick={() => setStack((s) => s.slice(0, -1))}
            >
              Trước
            </button>
            <span>Trang {stack.length}</span>
            <button
              className="ws-button ws-button--secondary"
              disabled={!data.value.nextCursor || data.value.incomplete}
              onClick={() => setStack((s) => [...s, data.value!.nextCursor!])}
            >
              Sau
            </button>
          </div>
        </>
      )}
      {selected && changes && (
        <AdminDialog
          title={actions[selected.action] ?? selected.action}
          close={() => select(null)}
        >
          <div className="admin-stack">
            <p>
              {new Date(selected.occurredAt).toLocaleString("vi-VN")} ·{" "}
              {sourceName(selected.source)}
            </p>
            <p>
              Đối tượng:{" "}
              {targetNames[selected.targetType] ?? selected.targetType}
            </p>
            <p className="platform-id">Mã hồ sơ: {selected.targetId}</p>
            <p>Người thao tác: {selected.actorId}</p>
            <button
              className="ws-button ws-button--secondary"
              onClick={() => {
                void navigator.clipboard.writeText(selected.actorId).then(
                  () => setCopyFeedback("Đã sao chép mã người thao tác."),
                  () =>
                    setCopyFeedback(
                      "Chưa sao chép được. Bạn có thể chọn mã phía trên.",
                    ),
                );
              }}
            >
              Sao chép mã người thao tác
            </button>
            {copyFeedback && <p role="status">{copyFeedback}</p>}
            {selected.reason && <p>Lý do: {selected.reason}</p>}
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Trường</th>
                    <th>Trước</th>
                    <th>Sau</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    ...new Set([
                      ...Object.keys(changes.before),
                      ...Object.keys(changes.after),
                    ]),
                  ].map((key) => (
                    <tr
                      key={key}
                      className={
                        changes.before[key] !== changes.after[key]
                          ? "platform-diff-changed"
                          : undefined
                      }
                    >
                      <th>{key}</th>
                      <td>{changes.before[key] ?? "—"}</td>
                      <td>{changes.after[key] ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <button
              className="ws-button ws-button--secondary"
              onClick={() => select(null)}
            >
              Đóng
            </button>
          </div>
        </AdminDialog>
      )}
    </ServiceCard>
  );
  return tenantId ? (
    content
  ) : (
    <Screen
      title="Nhật ký quản trị"
      actions={
        <button className="ws-button ws-button--secondary" onClick={reload}>
          Làm mới
        </button>
      }
    >
      {content}
    </Screen>
  );
}
