import {StaffDuties} from "./TenantGovernance";
import { closedCaseStatuses } from "./service-detail-data";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { RefreshCw } from "lucide-react";
import { api } from "../../api/client";
import { useSession, getSessionGeneration } from "../../auth/session";
import { StatusBadge } from "../../components/Badges";
import { DirectorySearchPicker } from "../../components/DirectorySearchPicker";
import { AdminDialog, State } from "../../routes/administration-ui";
import { useDirectory, errorText } from "../../routes/registration-data";
import {
  DirectoryPagination,
  SetupPage,
} from "../../routes/registration-shared";
import type { Page } from "../../types/domain";
import { serviceLabels } from "./service-detail-data";
import { formatDate } from "./workspace-data";
import "./management.css";
import "../../routes/equipment-registration.css";

export type Branch = { id: string; code: string; name: string; status: string };
type Context = { branch: Branch | null };

export function StaffBranchPicker({
  selected,
  onSelect,
  disabled,
}: {
  selected: Branch | null;
  onSelect: (branch: Branch | null) => void;
  disabled?: boolean;
}) {
  return (
    <DirectorySearchPicker
      area="organization"
      path="/branches"
      label="Chi nhánh chính"
      placeholder="Tìm theo tên hoặc mã chi nhánh…"
      detail={(branch) => branch.code}
      selected={selected}
      onSelect={onSelect}
      disabled={disabled}
      required
    />
  );
}

function BranchSelect({
  value,
  onChange,
  disabled = false,
  required = false,
  empty = "Chọn chi nhánh",
}: {
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  required?: boolean;
  empty?: string;
}) {
  const [q, setQ] = useState("");
  const data = useDirectory<Page<Branch>>(
    "organization",
    `/branches?pageSize=100&status=ACTIVE&q=${encodeURIComponent(q)}`,
  );
  return (
    <>
      <label className="ws-label">
        Tìm chi nhánh
        <input
          type="search"
          maxLength={100}
          placeholder="Tên hoặc mã chi nhánh…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={disabled}
        />
      </label>
      <label className="ws-label">
        <span>
          Chi nhánh
          {required && (
            <span className="admin-required" aria-hidden="true">
              {" "}
              *
            </span>
          )}
        </span>
        <select
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          disabled={disabled || data.loading || !!data.error}
        >
          <option value="">
            {data.loading ? "Đang tải chi nhánh…" : empty}
          </option>
          {value && !data.value?.items.some((b) => b.id === value) && (
            <option value={value}>Chi nhánh hiện tại</option>
          )}
          {data.value?.items.map((b) => (
            <option key={b.id} value={b.id}>
              {b.code} · {b.name}
            </option>
          ))}
        </select>
      </label>
      {data.error && (
        <p className="m1-error ws-full" role="alert">
          {data.error}
        </p>
      )}
      {data.value && data.value.total > 100 && (
        <small className="admin-field-hint ws-full">
          Thu hẹp tên hoặc mã để tìm thêm chi nhánh.
        </small>
      )}
    </>
  );
}

export function BranchScopeNotice() {
  const { profile } = useSession();
  const admin = profile?.roles.includes("TENANT_ADMIN");
  const scoped = profile?.userType === "TENANT_STAFF" && !admin;
  const data = useDirectory<Context>(
    "organization",
    scoped ? "/staff/me/branch" : null,
  );
  if (profile?.userType !== "TENANT_STAFF") return null;
  if (admin)
    return (
      <p className="m1-hint">
        Phạm vi quản trị: toàn doanh nghiệp.{" "}
        <Link to="/app/organization/service-branches">
          Xem theo chi nhánh và phân bổ hồ sơ
        </Link>
      </p>
    );
  return (
    <div
      role={
        data.error || (!data.loading && !data.value?.branch)
          ? "alert"
          : "status"
      }
      className="m1-hint"
    >
      {data.loading
        ? "Đang xác định chi nhánh…"
        : data.error
          ? `Không xác định được chi nhánh: ${data.error}`
          : data.value?.branch
            ? `Chi nhánh làm việc: ${data.value.branch.name}. Yêu cầu, công việc và kho áp dụng phạm vi chi nhánh; khách hàng, thiết bị và kế hoạch bảo trì dùng chung doanh nghiệp.`
            : "Chưa có chi nhánh chính đang hoạt động. Liên hệ Tenant Admin để được gán trước khi xử lý dịch vụ."}
    </div>
  );
}

export function StaffBranchAssignment({
  userId,
  onSaved,
  technician = false,
}: {
  userId: string;
  technician?: boolean;
  onSaved?: () => void;
}) {
  const [revision, refresh] = useState(0),
    [selected, select] = useState<Branch | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const current = useDirectory<Context>(
    "organization",
    `/staff/${userId}/branch`,
    revision,
  );
  async function save() {
    if (!selected) return;
    const generation = getSessionGeneration();
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api.organization(`/branches/${selected.id}/users`, {
        method: "POST",
        body: { userId, isPrimary: true },
      });
      if (generation !== getSessionGeneration()) return;
      setMessage("Đã gán chi nhánh chính.");
      onSaved?.();
      refresh((v) => v + 1);
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  return (
    <section className="m1-card staff-branch-assignment">
      {selected&&current.value?.branch&&current.value.branch.id!==selected.id&&<StaffDuties id={userId}/>}
      <p className="staff-branch-current">
        Chi nhánh hiện tại
        <strong>
          {current.loading
            ? "Đang tải…"
            : current.error || current.value?.branch?.name || "Chưa được gán"}
        </strong>
      </p>
      <div className="live-form admin-form">
        <StaffBranchPicker
          selected={selected}
          onSelect={select}
          disabled={busy}
        />
        {error && (
          <p className="m1-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="live-success" role="status">
            {message}
          </p>
        )}
        <div className="ws-form-actions admin-form-actions">
          <button
            type="button"
            className="ws-button"
            disabled={!selected || busy || current.loading || !!current.error}
            onClick={() => void save()}
          >
            {busy ? "Đang lưu…" : "Gán chi nhánh chính"}
          </button>
        </div>
      </div>
      {technician && current.value?.branch && (
        <TechnicianBranchSetup
          key={`${userId}:${current.value.branch.id}`}
          userId={userId}
          branchId={current.value.branch.id}
        />
      )}
    </section>
  );
}

function TechnicianBranchSetup({
  userId,
  branchId,
}: {
  userId: string;
  branchId: string;
}) {
  const [revision, refresh] = useState(0),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const data = useDirectory<
    Page<{ id: string; branchId: string; employeeCode: string }>
  >("workorders", `/technicians?userId=${userId}`, revision);
  const row = data.value?.items[0];
  async function save() {
    const generation = getSessionGeneration();
    setBusy(true);
    setError("");
    try {
      await api.workorders(`/technicians${row ? `/${row.id}` : ""}`, {
        method: row ? "PATCH" : "POST",
        body: row
          ? { branchId }
          : { userId, branchId, employeeCode: code.trim() },
      });
      if (generation === getSessionGeneration()) refresh((v) => v + 1);
    } catch (cause) {
      if (generation === getSessionGeneration()) {
        setError(errorText(cause));
        refresh((v) => v + 1);
      }
    } finally {
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  return (
    <div className="admin-form-inset">
      <h3>Hồ sơ kỹ thuật viên</h3>
      {data.loading ? (
        <p>Đang tải hồ sơ…</p>
      ) : data.error ? (
        <p role="alert">{data.error}</p>
      ) : row?.branchId === branchId ? (
        <p role="status">{row.employeeCode} đã thuộc chi nhánh chính.</p>
      ) : (
        <>
          <p>
            {row
              ? "Chi nhánh công tác trên hồ sơ cần được cập nhật theo chi nhánh chính mới."
              : "Tạo hồ sơ để tài khoản kỹ thuật viên có thể được phân công công việc."}
          </p>
          <div className="ws-actions">
            {!row && (
              <input
                aria-label="Mã nhân viên kỹ thuật"
                placeholder="Mã nhân viên"
                value={code}
                maxLength={50}
                onChange={(e) => setCode(e.target.value)}
                disabled={busy}
              />
            )}
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy || (!row && !code.trim())}
              onClick={() => void save()}
            >
              {row ? "Cập nhật chi nhánh hồ sơ" : "Tạo hồ sơ kỹ thuật viên"}
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function SiteBranchRouting({
  siteId,
  branchId,
  onSaved,
}: {
  siteId: string;
  branchId?: string | null;
  onSaved: () => void;
}) {
  const [selected, select] = useState<string | undefined>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const chosen = selected ?? branchId ?? "";
  async function save() {
    const generation = getSessionGeneration();
    setBusy(true);
    setError("");
    try {
      await api.organization(`/sites/${siteId}`, {
        method: "PATCH",
        body: { defaultServicingBranchId: chosen || null },
      });
      if (generation === getSessionGeneration()) onSaved();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  return (
    <div>
      <p>Chi nhánh tiếp nhận yêu cầu mới</p>
      <div className="ws-form-grid">
        <BranchSelect
          value={chosen}
          onChange={select}
          disabled={busy}
          empty="Chưa phân bổ — Tenant Admin tiếp nhận"
        />
      </div>
      <button
        type="button"
        className="ws-button ws-button--secondary"
        disabled={busy || selected === undefined}
        onClick={() => void save()}
      >
        Lưu chi nhánh phục vụ
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export type CaseRow = {
  equipmentId?: string;
  customerId?: string;
  serviceRequestId?: string | null;
  id: string;
  title: string;
  status: string;
  createdAt?: string;
  requestNo?: string;
  workOrderNo?: string;
  branchId: string | null;
};
export function Allocation({
  row,
  area,
  onSaved,
  close,
}: {
  row: CaseRow;
  area: "requestsLive" | "workorders";
  onSaved: () => void;
  close: () => void;
}) {
  const [branchId, select] = useState(""),
    [reason, setReason] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const responsibility = useDirectory<{
    effectiveBranchId: string | null;
    branches: Record<string, { name: string } | null>;
  }>(
    "assetM2",
    row.equipmentId ? `/equipment/${row.equipmentId}/responsibility` : null,
  );
  async function save() {
    const generation = getSessionGeneration();
    setBusy(true);
    setError("");
    try {
      await api[area](
        `/${area === "requestsLive" ? "service-requests" : "work-orders"}/${row.id}/branch`,
        {
          method: "PATCH",
          body: {
            branchId,
            reason: reason.trim(),
            ...(area === "requestsLive"
              ? { expectedBranchId: row.branchId }
              : {}),
          },
        },
      );
      if (generation === getSessionGeneration()) onSaved();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      if (generation === getSessionGeneration()) setBusy(false);
    }
  }
  return (
    <AdminDialog title="Phân bổ chi nhánh" close={close} busy={busy}>
      <p className="admin-dialog-context">
        {[row.requestNo || row.workOrderNo, row.title]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {row.equipmentId && (
        <p className="admin-field-hint">
          <Link to={`/app/equipment/${row.equipmentId}`}>
            Xem thiết bị và địa điểm
          </Link>
        </p>
      )}
      {responsibility.value?.effectiveBranchId && (
        <div className="admin-allocation-proposal">
          <span>
            Đề xuất theo thiết bị —{" "}
            {responsibility.value.branches[
              responsibility.value.effectiveBranchId
            ]?.name ?? "Chi nhánh phụ trách"}
          </span>
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={busy}
            onClick={() => select(responsibility.value!.effectiveBranchId!)}
          >
            Áp dụng đề xuất
          </button>
        </div>
      )}
      {responsibility.value && !responsibility.value.effectiveBranchId && (
        <p className="admin-field-hint">
          Thiết bị hoặc địa điểm chưa có chi nhánh phụ trách hợp lệ. Chọn chi
          nhánh tiếp nhận hồ sơ này.
        </p>
      )}
      {responsibility.error && (
        <p role="alert">
          Không tải được đề xuất. Bạn vẫn có thể chọn chi nhánh thủ công.
        </p>
      )}
      {area === "workorders" && (
        <p className="admin-field-hint">
          Nếu công việc được tạo từ yêu cầu dịch vụ, hãy phân bổ yêu cầu trước
          rồi chọn cùng chi nhánh.
        </p>
      )}
      <form
        className="live-form admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && branchId && reason.trim()) void save();
        }}
      >
        <fieldset disabled={busy}>
          <div className="ws-form-grid">
            <BranchSelect
              value={branchId}
              onChange={select}
              disabled={busy}
              required
            />
            <label className="ws-full">
              <span>
                Lý do phân bổ{" "}
                <span className="admin-required" aria-hidden="true">
                  *
                </span>
              </span>
              <textarea
                rows={3}
                required
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          </div>
          {error && (
            <p className="m1-error" role="alert">
              {error} Tải lại danh sách để kiểm tra kết quả trước khi gửi lại.
            </p>
          )}
          <div className="ws-form-actions admin-form-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={close}
            >
              Hủy
            </button>
            <button
              type="submit"
              className="ws-button"
              disabled={!branchId || !reason.trim()}
            >
              {busy ? "Đang phân bổ…" : "Phân bổ chi nhánh"}
            </button>
          </div>
        </fieldset>
      </form>
    </AdminDialog>
  );
}

export function BranchAllocationPage() {
  const [params, setParams] = useSearchParams();
  const area = params.get("queue") === "orders" ? "workorders" : "requestsLive";
  const [filter, setFilter] = useState("unallocated"),
    [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [revision, refresh] = useState(0),
    [allocation, setAllocation] = useState<{
      area: typeof area;
      row: CaseRow;
    } | null>(null);
  const path = area === "requestsLive" ? "/service-requests" : "/work-orders";
  const data = useDirectory<Page<CaseRow>>(
    area,
    `${path}?page=${page}&pageSize=20&q=${encodeURIComponent(search)}${filter === "unallocated" ? "&unallocated=true" : filter ? `&branchId=${filter}` : ""}`,
    revision,
  );
  return (
    <SetupPage
      title="Ngoại lệ phân bổ dịch vụ"
      description="Yêu cầu mới tự chuyển đến chi nhánh phụ trách thiết bị hoặc địa điểm. Xử lý tại đây khi hồ sơ chưa có đơn vị tiếp nhận."
      wide
      actions={
        <button
          type="button"
          className="ws-button ws-button--secondary"
          onClick={() => refresh((value) => value + 1)}
          disabled={data.loading}
        >
          <RefreshCw size={15} aria-hidden="true" /> Tải lại
        </button>
      }
    >
      {allocation?.area === area && (
        <Allocation
          key={allocation.row.id}
          row={allocation.row}
          area={area}
          close={() => setAllocation(null)}
          onSaved={() => {
            setAllocation(null);
            refresh((value) => value + 1);
          }}
        />
      )}
      <section
        className="m1-card registration-directory"
        aria-label="Danh sách hồ sơ dịch vụ"
      >
        <div
          className="ws-toolbar management-toolbar admin-allocation-toolbar"
          role="group"
          aria-label="Lọc hồ sơ dịch vụ"
        >
          <label>
            Tìm hồ sơ
            <input
              type="search"
              maxLength={100}
              placeholder="Mã hoặc tiêu đề…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </label>
          <label>
            Loại hồ sơ
            <select
              value={area}
              onChange={(event) => {
                setParams(
                  event.target.value === "workorders"
                    ? { queue: "orders" }
                    : {},
                );
                setPage(1);
              }}
            >
              <option value="requestsLive">Yêu cầu dịch vụ</option>
              <option value="workorders">Công việc</option>
            </select>
          </label>
          <label>
            Phạm vi hồ sơ
            <select
              value={filter === "unallocated" ? "unallocated" : "branches"}
              onChange={(event) => {
                setFilter(
                  event.target.value === "unallocated" ? "unallocated" : "",
                );
                setPage(1);
              }}
            >
              <option value="unallocated">Chưa phân bổ</option>
              <option value="branches">Xem theo chi nhánh</option>
            </select>
          </label>
          {filter !== "unallocated" && (
            <BranchSelect
              value={filter}
              empty="Tất cả chi nhánh"
              onChange={(id) => {
                setFilter(id);
                setPage(1);
              }}
            />
          )}
        </div>
        {(data.loading || data.error) && (
          <div className="ws-card-body">
            <State {...data} />
          </div>
        )}
        {data.value && (
          <>
            {data.value.items.length > 0 ? (
              <div
                className="registration-directory__table admin-directory__table"
                role="region"
                aria-label="Bảng hồ sơ dịch vụ"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Hồ sơ</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Phân bổ</th>
                      <th scope="col">Ngày ghi nhận</th>
                      <th scope="col" className="admin-directory__actions">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.value.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link to={`/app${path}/${row.id}`}>
                            {row.title ||
                              row.requestNo ||
                              row.workOrderNo ||
                              "Hồ sơ dịch vụ"}
                          </Link>
                          {row.title && (
                            <small>{row.requestNo || row.workOrderNo}</small>
                          )}
                        </td>
                        <td>
                          <StatusBadge
                            status={row.status}
                            label={serviceLabels[row.status]}
                          />
                        </td>
                        <td>
                          <StatusBadge
                            status={row.branchId ? "ACTIVE" : "NEW"}
                            label={row.branchId ? "Đã phân bổ" : "Chưa phân bổ"}
                          />
                        </td>
                        <td>
                          {row.createdAt
                            ? formatDate(row.createdAt, true)
                            : "—"}
                        </td>
                        <td className="admin-directory__actions">
                          {!row.branchId &&
                            !closedCaseStatuses.includes(row.status) && (
                              <button
                                type="button"
                                className="ws-button ws-button--secondary"
                                onClick={() => setAllocation({ area, row })}
                              >
                                Phân bổ
                              </button>
                            )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="registration-directory__empty">
                {filter === "unallocated"
                  ? "Hàng chờ hiện không có hồ sơ."
                  : "Không tìm thấy hồ sơ phù hợp."}
              </p>
            )}
            {(data.value.total > 0 || page > 1) && (
              <DirectoryPagination
                page={page}
                total={data.value.total}
                label="hồ sơ"
                onChange={setPage}
              />
            )}
          </>
        )}
      </section>
    </SetupPage>
  );
}
