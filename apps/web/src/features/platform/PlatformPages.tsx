import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { api } from "../../api/client";
import {
  Screen,
  State,
  Field,
  Feedback,
  AdminDialog,
  Pager,
} from "../../routes/administration-ui";
import { useDirectory } from "../../routes/registration-data";
import { useMutation, values } from "../../routes/administration-form";
import { ServiceCard, ServiceFacts } from "../workspace/ServiceDetailUI";
import type { Page } from "../../types/domain";
import { ContractRows } from "../../routes/TenantContracts";
import {
  contractStatuses,
  type TenantContract,
} from "../../routes/tenant-contract-data";
import {
  InvitationDelivery,
  InvitationExpiry,
  type TenantAdmin,
} from "../../routes/TenantProvisioning";
import PlatformAudit from "./PlatformAudit";
import { StatusBadge } from "../../components/Badges";
import DirectoryPicker from "./PlatformPicker";
import {
  money,
  vnDate,
  endDate,
  type Plan,
  type Usage,
  type UsageRow,
} from "./platform-data";
import { useTenantLabels } from "./tenant-labels";
import PlatformInvite from "./PlatformInvite";
import "./platform.css";

function useFilters() {
  const [params, set] = useSearchParams();
  const page = Math.max(1, Number(params.get("page")) || 1);
  function change(key: string, value: string, clear: string[] = []) {
    const next = new URLSearchParams(params);
    next.delete("page");
    clear.forEach((key) => next.delete(key));
    if (value) next.set(key, value);
    else next.delete(key);
    set(next);
  }
  function paging(p: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    set(next);
  }
  return {
    params,
    page,
    change,
    paging,
    reset: () => set({}),
    query: new URLSearchParams({
      ...Object.fromEntries(params),
      page: String(page),
      pageSize: "20",
    }).toString(),
  };
}
const refreshButton = (reload: () => void) => (
  <button className="ws-button ws-button--secondary" onClick={reload}>
    Làm mới
  </button>
);

export function PlatformPlansPage() {
  const f = useFilters(),
    [revision, refresh] = useState(0),
    [editing, edit] = useState<Plan | "new" | null>(null);
  const data = useDirectory<Page<Plan>>(
    "organization",
    `/platform/plans?${f.query}`,
    revision,
  );
  return (
    <Screen
      title="Gói thuê bao Servio"
      description="Các gói dùng chung nghiệp vụ cốt lõi; giá catalogue chỉ áp dụng cho thỏa thuận mới."
      actions={
        <>
          {refreshButton(() => refresh((r) => r + 1))}
          <button className="ws-button" onClick={() => edit("new")}>
            Thêm gói
          </button>
        </>
      }
    >
      <ServiceCard title="Danh mục gói thuê bao">
        <div className="platform-toolbar">
          <label>
            Tìm tên / mã gói
            <input
              value={f.params.get("q") ?? ""}
              onChange={(e) => f.change("q", e.target.value)}
            />
          </label>
          <label>
            Trạng thái
            <select
              value={f.params.get("active") ?? ""}
              onChange={(e) => f.change("active", e.target.value)}
            >
              <option value="">Tất cả</option>
              <option value="true">Đang cung cấp</option>
              <option value="false">Ngừng cung cấp</option>
            </select>
          </label>
        </div>
        <State {...data} />
        {data.value && (
          <>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Gói</th>
                    <th>Phí / tháng</th>
                    <th>Thiết bị</th>
                    <th>Tài khoản nội bộ</th>
                    <th>Chi nhánh</th>
                    <th>Trạng thái</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.value.items.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {p.name}
                        <small>
                          {p.code} · {p.tenantsUsing ?? "Chưa xác định"} doanh
                          nghiệp đang dùng
                        </small>
                      </td>
                      <td>{money(p.monthlyPrice)}</td>
                      <td>{p.equipmentLimit}</td>
                      <td>{p.userLimit}</td>
                      <td>{p.branchLimit}</td>
                      <td>{p.active ? "Đang cung cấp" : "Ngừng cung cấp"}</td>
                      <td>
                        <button
                          className="ws-button ws-button--secondary"
                          onClick={() => edit(p)}
                        >
                          Chỉnh sửa
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.value.total && <p>Chưa có gói phù hợp.</p>}
            <Pager page={f.page} total={data.value.total} change={f.paging} />
          </>
        )}
      </ServiceCard>
      {editing && (
        <PlanEditor
          plan={editing === "new" ? undefined : editing}
          close={() => edit(null)}
          saved={() => {
            edit(null);
            refresh((r) => r + 1);
          }}
        />
      )}
    </Screen>
  );
}
function PlanEditor({
  plan,
  close,
  saved,
}: {
  plan?: Plan;
  close: () => void;
  saved: () => void;
}) {
  const action = useMutation(),
    [dirty, setDirty] = useState(false);
  const canClose = () => !dirty || window.confirm("Bỏ các thay đổi chưa lưu?");
  const dismiss = () => {
    if (canClose()) close();
  };
  return (
    <AdminDialog
      title={plan ? "Chỉnh sửa gói" : "Thêm gói thuê bao"}
      close={close}
      beforeClose={canClose}
      busy={action.busy}
    >
      <form
        className="live-form admin-form"
        onChange={() => setDirty(true)}
        onSubmit={(e) => {
          e.preventDefault();
          const input = values(e);
          if (
            plan?.active &&
            input.active === "false" &&
            !window.confirm(
              "Ngừng cung cấp gói cho hợp đồng/gia hạn mới? Các kỳ đã ký được giữ nguyên.",
            )
          )
            return;
          void action.run(async () => {
            await api.organization(
              `/platform/plans${plan ? `/${plan.id}` : ""}`,
              {
                method: plan ? "PATCH" : "POST",
                body: {
                  code: input.code,
                  name: input.name,
                  description: input.description,
                  monthlyPrice: Number(input.monthlyPrice),
                  equipmentLimit: Number(input.equipmentLimit),
                  userLimit: Number(input.userLimit),
                  branchLimit: Number(input.branchLimit),
                  active: input.active === "true",
                  ...(plan ? { version: plan.version } : {}),
                },
              },
            );
            saved();
          });
        }}
      >
        <Feedback action={action} />
        <fieldset disabled={action.busy}>
          <div className="ws-form-grid">
            <Field
              name="code"
              label="Mã gói (không đổi)"
              value={plan?.code}
              readOnly={!!plan}
              required
            />
            <Field name="name" label="Tên gói" value={plan?.name} required />
            <Field
              name="description"
              label="Mô tả"
              value={plan?.description}
              max={2000}
            />
            {(
              [
                "monthlyPrice",
                "equipmentLimit",
                "userLimit",
                "branchLimit",
              ] as const
            ).map((key, i) => (
              <label key={key}>
                {
                  [
                    "Phí VND / tháng",
                    "Quota thiết bị",
                    "Quota tài khoản",
                    "Quota chi nhánh",
                  ][i]
                }
                <input
                  name={key}
                  type="number"
                  step="1"
                  min={i === 0 ? 0 : 1}
                  max={i === 0 ? 1e9 : 2147483647}
                  defaultValue={plan?.[key]}
                  required
                />
              </label>
            ))}
            <label>
              Trạng thái
              <select name="active" defaultValue={String(plan?.active ?? true)}>
                <option value="true">Đang cung cấp</option>
                <option value="false">Ngừng cung cấp</option>
              </select>
            </label>
          </div>
          <p>Thay đổi không sửa giá/quota các kỳ đã ký.</p>
          <div className="ws-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={dismiss}
            >
              Hủy
            </button>
            <button className="ws-button" type="submit">
              Lưu gói
            </button>
          </div>
        </fieldset>
      </form>
    </AdminDialog>
  );
}

const quotaLabels: Record<string, string> = {
  UNKNOWN: "Chưa xác định",
  NORMAL: "Bình thường",
  NEAR: "Sắp đạt giới hạn",
  AT_LIMIT: "Đã đạt giới hạn",
  OVER: "Vượt giới hạn",
};
function Quota({
  count,
  limit,
  state,
}: {
  count: number | null;
  limit?: number;
  state: string;
}) {
  const ratio = count !== null && limit ? (count / limit) * 100 : null;
  const percent =
    ratio !== null && ratio < 100 && ratio > 99.99
      ? "<100"
      : ratio !== null && ratio > 100 && ratio < 100.01
        ? ">100"
        : ratio?.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  return (
    <div className="platform-quota" data-state={state}>
      <div className="platform-quota-heading">
        <strong>
          {count === null ? "—" : count.toLocaleString("vi-VN")} /{" "}
          {limit?.toLocaleString("vi-VN") ?? "—"}
        </strong>
        <span>{ratio === null ? "—" : `${percent}%`}</span>
      </div>
      <div
        className="platform-quota-track"
        role="progressbar"
        aria-label="Mức sử dụng"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={ratio === null ? undefined : Math.min(100, ratio)}
        aria-valuetext={
          ratio === null
            ? "Chưa xác định"
            : `${percent}% — ${quotaLabels[state]}`
        }
      >
        {ratio !== null && (
          <span style={{ width: `${Math.min(100, ratio)}%` }} />
        )}
      </div>
      <span className="platform-quota-status">{quotaLabels[state]}</span>
      <small>
        {count === null
          ? "Chưa tải được số liệu"
          : !limit
            ? "Chưa có quota từ kỳ chính hiệu lực"
            : count > limit
              ? `Vượt ${count - limit}`
              : `Còn ${limit - count}`}
      </small>
    </div>
  );
}
export function UsageTable({ rows }: { rows: UsageRow[] }) {
  return (
    <div className="ws-table-wrap">
      <table className="ws-table">
        <thead>
          <tr>
            <th>Doanh nghiệp / gói</th>
            <th>Thiết bị</th>
            <th>Tài khoản nội bộ</th>
            <th>Chi nhánh</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.tenant.id}>
              <td>
                <Link to={`/admin/tenants/${r.tenant.id}`}>
                  {r.tenant.name}
                </Link>
                <small>
                  {r.current?.planName ?? "Chưa có kỳ chính hiệu lực"}
                </small>
                {r.current && (
                  <small>Hết {endDate(r.current.endsExclusive)}</small>
                )}
              </td>
              <td>
                <Quota
                  count={r.equipment}
                  limit={r.current?.equipmentLimit}
                  state={r.quota.equipment}
                />
              </td>
              <td>
                <Quota
                  count={r.users?.total ?? null}
                  limit={r.current?.userLimit}
                  state={r.quota.users}
                />
                {r.users && (
                  <small>
                    {r.users.active} hoạt động · {r.users.validInvited} lời mời
                    còn hạn · {r.users.suspended} tạm khóa
                  </small>
                )}
              </td>
              <td>
                <Quota
                  count={r.branches}
                  limit={r.current?.branchLimit}
                  state={r.quota.branches}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function PlatformUsagePage({ tenantId }: { tenantId?: string }) {
  const f = useFilters(),
    [revision, refresh] = useState(0);
  const data = useDirectory<Usage>(
    "organization",
    `/platform/usage?${f.query}${tenantId ? `&tenantId=${tenantId}` : ""}`,
    revision,
  );
  const content = (
    <ServiceCard title="Sử dụng theo doanh nghiệp">
      <div className="platform-toolbar">
        {!tenantId && (
          <label>
            Tìm doanh nghiệp
            <input
              value={f.params.get("q") ?? ""}
              onChange={(e) => f.change("q", e.target.value)}
            />
          </label>
        )}
        {!tenantId && (
          <label>
            Mức sử dụng
            <select
              value={f.params.get("quota") ?? ""}
              onChange={(e) => f.change("quota", e.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(quotaLabels).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {!tenantId && (
          <DirectoryPicker
            label="Gói hiệu lực"
            area="organization"
            path="/platform/plans"
            selected={f.params.get("planId") ?? ""}
            onChange={(id) => f.change("planId", id)}
          />
        )}
        {!tenantId && (
          <button className="ws-button ws-button--secondary" onClick={f.reset}>
            Xóa bộ lọc
          </button>
        )}
      </div>
      <p>Chỉ theo dõi và cảnh báo; vượt quota không chặn nghiệp vụ.</p>
      <State {...data} />
      {data.value && (
        <>
          {data.value.failures.length > 0 && (
            <p role="alert">
              Một số nguồn chưa đọc được; chỉ số chưa biết không được coi là 0.
              Chọn Làm mới để thử lại.
            </p>
          )}
          <UsageTable rows={data.value.items} />
          {!data.value.total && <p>Không có doanh nghiệp phù hợp.</p>}
          {!tenantId && (
            <Pager page={f.page} total={data.value.total} change={f.paging} />
          )}
          <small>
            Thời điểm đánh giá:{" "}
            {new Date(data.value.asOf).toLocaleString("vi-VN")}
          </small>
        </>
      )}
    </ServiceCard>
  );
  return tenantId ? (
    content
  ) : (
    <Screen
      title="Mức sử dụng nền tảng"
      description="Theo dõi quy mô sử dụng theo hợp đồng và nhận biết doanh nghiệp cần hỗ trợ."
      actions={refreshButton(() => refresh((r) => r + 1))}
    >
      {data.value?.summary.quota && (
        <div className="platform-summary">
          {Object.entries(data.value.summary.quota).map(([state, count]) => (
            <Link key={state} to={`/admin/usage?quota=${state}`}>
              {quotaLabels[state]}
              <strong>{count}</strong>
            </Link>
          ))}
        </div>
      )}
      {content}
    </Screen>
  );
}
export function PlatformMetrics() {
  const [revision, refresh] = useState(0),
    data = useDirectory<Usage>(
      "organization",
      "/platform/usage?pageSize=1",
      revision,
    );
  const s = data.value?.summary,
    colors = ["var(--shop-accent)", "#d49a72", "#6c796d", "#cdd4cb"];
  const expiring = useDirectory<Page<TenantContract>>(
    "organization",
    "/tenant-contracts?status=EXPIRING&pageSize=1",
    revision,
  );
  return (
    <div className="platform-metrics">
      <State {...data} retry={() => refresh((r) => r + 1)} />
      {s && (
        <>
          <div className="platform-kpis">
            <Link to="/admin/tenants">
              Doanh nghiệp<strong>{s.tenants}</strong>
              <small>{s.active} đang hoạt động</small>
            </Link>
            <Link to="/admin/contracts">
              Giá trị thuê bao / tháng<strong>{money(s.mrr)}</strong>
              <small>
                {s.mrrCoverage}/{s.tenants} doanh nghiệp đủ dữ liệu
              </small>
            </Link>
            <Link to="/admin/usage">
              Thiết bị quản lý
              <strong>
                {s.equipmentCoverage || !s.tenants
                  ? s.equipment.toLocaleString("vi-VN")
                  : "Chưa đọc được"}
              </strong>
              <small>
                Đã đọc {s.equipmentCoverage}/{s.tenants} doanh nghiệp
              </small>
            </Link>
            <Link to="/admin/contracts?status=EXPIRING">
              Hợp đồng cần gia hạn
              <strong>{expiring.value?.total ?? "Chưa đọc được"}</strong>
              <small>Kỳ còn 0–30 ngày, chưa có kỳ nối tiếp</small>
            </Link>
          </div>
          <p>
            Giá trị thuê bao đã xác định, không phải tiền đã thu; gồm hợp đồng
            hiệu lực của cả doanh nghiệp tạm khóa. {s.tenants - s.mrrCoverage}{" "}
            doanh nghiệp chưa có kỳ chính hiệu lực.
          </p>
          {s.plans.length > 0 && (
            <div className="platform-charts">
              <ServiceCard title="Giá trị thuê bao theo gói">
                <ResponsiveContainer width="100%" height={230}>
                  <BarChart data={s.plans}>
                    <XAxis dataKey="name" />
                    <YAxis />
                    <Tooltip formatter={(value) => money(Number(value))} />
                    <Bar
                      dataKey="mrr"
                      fill="var(--shop-accent)"
                      name="VND / tháng"
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ServiceCard>
              <ServiceCard title="Doanh nghiệp theo gói">
                <ResponsiveContainer width="100%" height={230}>
                  <PieChart>
                    <Pie data={s.plans} nameKey="name" dataKey="tenants" label>
                      {s.plans.map((p, i) => (
                        <Cell key={p.code} fill={colors[i % colors.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
                <ul>
                  {s.plans.map((p) => (
                    <li key={p.code}>
                      {p.name}: {p.tenants} doanh nghiệp
                    </li>
                  ))}
                </ul>
              </ServiceCard>
            </div>
          )}
        </>
      )}
    </div>
  );
}
export function PlatformContractsPage() {
  const f = useFilters(),
    [revision, refresh] = useState(0),
    data = useDirectory<Page<TenantContract>>(
      "organization",
      `/tenant-contracts?${f.query}`,
      revision,
    );
  return (
    <Screen
      title="Hợp đồng thuê nền tảng"
      description="Tra cứu điều khoản đã ký, thời hạn và kỳ phí; các gói cũ vẫn được giữ trong lịch sử."
      actions={refreshButton(() => refresh((r) => r + 1))}
    >
      <ServiceCard title="Hợp đồng pháp lý và lịch sử">
        <div className="platform-toolbar">
          <DirectoryPicker
            label="Doanh nghiệp"
            area="organization"
            path="/tenants"
            selected={f.params.get("tenantId") ?? ""}
            onChange={(id) => f.change("tenantId", id)}
          />
          <DirectoryPicker
            label="Gói kỳ đã ký"
            area="organization"
            path="/platform/plans"
            selected={f.params.get("planId") ?? ""}
            onChange={(id) => f.change("planId", id)}
          />
          <label>
            Hết hạn từ
            <input
              type="date"
              value={f.params.get("endsFrom") ?? ""}
              onChange={(e) => f.change("endsFrom", e.target.value)}
            />
          </label>
          <label>
            Hết hạn đến
            <input
              type="date"
              value={f.params.get("endsTo") ?? ""}
              onChange={(e) => f.change("endsTo", e.target.value)}
            />
          </label>
          <label>
            Số hợp đồng / doanh nghiệp
            <input
              value={f.params.get("q") ?? ""}
              onChange={(e) => f.change("q", e.target.value)}
            />
          </label>
          <label>
            Trạng thái
            <select
              value={f.params.get("status") ?? ""}
              onChange={(e) => f.change("status", e.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(contractStatuses).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <button className="ws-button ws-button--secondary" onClick={f.reset}>
            Xóa bộ lọc
          </button>
        </div>
        <State {...data} />
        {data.value && (
          <>
            <ContractRows rows={data.value.items} showTenant />
            <Pager page={f.page} total={data.value.total} change={f.paging} />
          </>
        )}
        <p>
          Tạo hợp đồng từ hồ sơ doanh nghiệp. Phiên bản pháp lý mới nhất và kỳ
          phí đang hiệu lực được quản lý riêng.
        </p>
      </ServiceCard>
    </Screen>
  );
}
export function PlatformAdminsPage() {
  const f = useFilters(),
    [revision, refresh] = useState(0),
    data = useDirectory<Page<TenantAdmin>>(
      "identity",
      `/platform/provisioning/admins?${f.query}`,
      revision,
    );
  const [inviting, invite] = useState(false),
    [notice, setNotice] = useState("");
  const counts = useDirectory<Record<string, number>>(
    "identity",
    `/platform/provisioning/summary?${new URLSearchParams({ ...(f.params.get("tenantId") ? { tenantId: f.params.get("tenantId")! } : {}), ...(f.params.get("q") ? { q: f.params.get("q")! } : {}) })}`,
    revision,
  );
  const labels = useTenantLabels(
    data.value?.items.map((r) => r.tenantId) ?? [],
  );
  return (
    <Screen
      title="Quản trị viên doanh nghiệp"
      description="Theo dõi tài khoản quản trị, hiệu lực lời mời và quá trình gửi thư riêng biệt."
      actions={
        <>
          {refreshButton(() => refresh((r) => r + 1))}
          <button className="ws-button" onClick={() => invite(true)}>
            Mời quản trị viên
          </button>
        </>
      }
    >
      {notice && <p role="status">{notice}</p>}
      {inviting && (
        <PlatformInvite
          close={() => invite(false)}
          saved={() => {
            invite(false);
            setNotice(
              "Đã tiếp nhận lời mời. Xem cột Lời mời / gửi thư để theo dõi kết quả.",
            );
            refresh((r) => r + 1);
          }}
        />
      )}
      {counts.value && (
        <div className="platform-summary">
          {[
            ["", "Tổng tài khoản"],
            ["ACTIVE", "Hoạt động"],
            ["INVITED", "Chờ kích hoạt"],
            ["SUSPENDED", "Tạm khóa"],
            ["DISABLED", "Vô hiệu hóa"],
          ].map(([status, label]) => (
            <button
              className="platform-summary-button"
              key={status}
              onClick={() => f.change("status", status, ["invitation"])}
            >
              {label}
              <strong>{counts.value![status || "total"]}</strong>
            </button>
          ))}
        </div>
      )}
      <ServiceCard title="Tài khoản Tenant Admin">
        <div className="platform-toolbar">
          <DirectoryPicker
            label="Doanh nghiệp"
            area="organization"
            path="/tenants"
            selected={f.params.get("tenantId") ?? ""}
            onChange={(id) => f.change("tenantId", id)}
          />
          <label>
            Lời mời
            <select
              value={f.params.get("invitation") ?? ""}
              onChange={(e) => f.change("invitation", e.target.value)}
            >
              <option value="">Tất cả</option>
              <option value="VALID">Còn hạn kích hoạt</option>
              <option value="EXPIRED">Hết hiệu lực</option>
              <option value="FAILED">Gửi email lỗi</option>
            </select>
          </label>
          <label>
            Tìm họ tên / email
            <input
              value={f.params.get("q") ?? ""}
              onChange={(e) => f.change("q", e.target.value)}
            />
          </label>
          <label>
            Trạng thái
            <select
              value={f.params.get("status") ?? ""}
              onChange={(e) => f.change("status", e.target.value)}
            >
              <option value="">Tất cả</option>
              {["ACTIVE", "INVITED", "SUSPENDED", "DISABLED"].map((s) => (
                <option key={s} value={s}>
                  {
                    {
                      ACTIVE: "Hoạt động",
                      INVITED: "Chờ kích hoạt",
                      SUSPENDED: "Tạm khóa",
                      DISABLED: "Vô hiệu hóa",
                    }[s]
                  }
                </option>
              ))}
            </select>
          </label>
          <button className="ws-button ws-button--secondary" onClick={f.reset}>
            Xóa bộ lọc
          </button>
        </div>
        <State {...data} />
        {labels.error && (
          <p role="alert">
            Chưa đọc được tên doanh nghiệp. Liên kết hồ sơ vẫn khả dụng.
          </p>
        )}
        {data.value && (
          <>
            <div className="ws-table-wrap">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>Quản trị viên</th>
                    <th>Doanh nghiệp</th>
                    <th>Tài khoản</th>
                    <th>Lời mời / gửi thư</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.value.items.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.fullName}
                        <small>{row.email}</small>
                        {row.phone && <small>{row.phone}</small>}
                      </td>
                      <td>
                        <Link to={`/admin/tenants/${row.tenantId}`}>
                          {labels.value?.find((l) => l.id === row.tenantId)
                            ?.name ?? "Xem doanh nghiệp"}
                        </Link>
                        <small>
                          {
                            labels.value?.find((l) => l.id === row.tenantId)
                              ?.code
                          }
                        </small>
                      </td>
                      <td>
                        <StatusBadge status={row.status} />
                        {row.activatedAt && (
                          <small>Kích hoạt {vnDate(row.activatedAt)}</small>
                        )}
                      </td>
                      <td>
                        {row.status === "INVITED" ? (
                          <>
                            <InvitationDelivery account={row} />
                            <InvitationExpiry account={row} />
                            {row.invitation && (
                              <small>
                                Hạn kích hoạt{" "}
                                {new Date(
                                  row.invitation.expiresAt,
                                ).toLocaleString("vi-VN")}
                              </small>
                            )}
                          </>
                        ) : (
                          <span>Không có lời mời chờ kích hoạt</span>
                        )}
                      </td>
                      <td>
                        <Link
                          className="ws-button ws-button--secondary"
                          to={`/admin/tenants/${row.tenantId}#section=admins`}
                        >
                          Quản lý tài khoản
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.value.total && (
              <div className="platform-empty">
                <strong>Không có tài khoản phù hợp</strong>Thử xóa bộ lọc hoặc
                mời quản trị viên từ hồ sơ doanh nghiệp.
              </div>
            )}
            <Pager page={f.page} total={data.value.total} change={f.paging} />
          </>
        )}
        <p>
          Chọn tài khoản để mở đúng hồ sơ doanh nghiệp và xử lý lời mời, mật
          khẩu, trạng thái.
        </p>
      </ServiceCard>
    </Screen>
  );
}
export function PlatformAuditPage({ tenantId }: { tenantId?: string }) {
  return <PlatformAudit tenantId={tenantId} />;
}
export function TenantSubscriptionOverview({ tenantId }: { tenantId: string }) {
  const [revision, refresh] = useState(0),
    action = useMutation();
  const data = useDirectory<{
    current: UsageRow["current"];
    next: UsageRow["next"];
    candidates: import("./platform-data").Period[];
    onboarding?: { id: string; reference: string } | null;
  }>("organization", `/platform/tenants/${tenantId}/subscription`, revision);
  return (
    <ServiceCard title="Thuê bao hiệu lực">
      {data.value?.onboarding && (
        <p>
          Nguồn cấp quyền:{" "}
          <Link to={`/admin/registration-requests/${data.value.onboarding.id}`}>
            {data.value.onboarding.reference}
          </Link>
        </p>
      )}
      <State {...data} />
      <Feedback action={action} />
      {data.value &&
        (data.value.current ? (
          <ServiceFacts
            items={[
              { label: "Gói hiện tại", value: data.value.current.planName },
              {
                label: "Giá tháng thỏa thuận",
                value: money(data.value.current.monthlyPrice),
              },
              {
                label: "Giá trị quy đổi tháng",
                value: money(data.value.current.mrr),
              },
              {
                label: "Hết hạn kỳ",
                value: endDate(data.value.current.endsExclusive),
              },
              {
                label: "Kỳ tiếp theo",
                value: data.value.next
                  ? `${data.value.next.planName} · từ ${vnDate(data.value.next.startsOn)}`
                  : "Chưa ký",
              },
            ]}
          />
        ) : (
          <>
            <p>
              Chưa có kỳ thuê bao chính hiệu lực. Hợp đồng cũ chưa được suy diễn
              giá/quota.
            </p>
            {data.value.candidates?.length > 0 && (
              <form
                className="live-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = values(e);
                  if (
                    !window.confirm(
                      "Chọn kỳ này làm nguồn quota/MRR chính dựa trên thỏa thuận đã xác minh?",
                    )
                  )
                    return;
                  void action.run(async () => {
                    await api.organization(
                      `/platform/tenants/${tenantId}/periods/${input.periodId}/primary`,
                      { method: "POST", body: { reason: input.reason } },
                    );
                    refresh((r) => r + 1);
                  });
                }}
              >
                <fieldset disabled={action.busy}>
                  <label>
                    Kỳ đã ký chưa phải kỳ chính
                    <select name="periodId" required>
                      {data.value.candidates.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.planName} · {vnDate(p.startsOn)} –{" "}
                          {endDate(p.endsExclusive)} · {money(p.total)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Field
                    name="reason"
                    label="Căn cứ chọn kỳ chính"
                    required
                    max={1000}
                  />
                  <button className="ws-button" type="submit">
                    Xác nhận kỳ chính
                  </button>
                </fieldset>
              </form>
            )}
          </>
        ))}
    </ServiceCard>
  );
}
