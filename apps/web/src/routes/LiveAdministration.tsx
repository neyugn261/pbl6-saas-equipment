import InvitePage from "./InvitePage";
import { SiteEquipment } from "./SiteIssues";
import { SiteLocations } from "./SiteMembers";
import DirectoryExport from "../components/DirectoryExport";
import { ManagerInviteDialog, SiteAccounts } from "./SiteAccounts";
import {
  contractDate,
  contractDetailPath,
  contractStatuses,
} from "./tenant-contract-data";
import { SiteLocationContents } from "../features/workspace/LocationTreeView";
import EquipmentDirectory from "../features/equipment/EquipmentDirectory";
import {
  ServiceCard,
  ServiceFacts,
  ServiceSections,
} from "../features/workspace/ServiceDetailUI";
import TableToolbar from "../features/workspace/TableToolbar";
import { useRef, useState } from "react";
import {
  Link,
  Navigate,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  Building2,
  Mail,
  MapPin,
  Pencil,
  Plus,
  UserCog,
  UserPlus,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import {
  getSessionGeneration,
  useSession,
  type Profile,
} from "../auth/session";
import { StatusBadge } from "../components/Badges";
import {
  AccountIdentity,
  AdminDialog,
  Feedback,
  Field,
  Screen,
  State,
} from "./administration-ui";
import { useMutation, values } from "./administration-form";
import { ChangePasswordPanel } from "./PasswordPages";
import { useDirectory } from "./registration-data";
import { DirectoryPagination, SetupPage } from "./registration-shared";
import DirectoryPicker from "../features/platform/PlatformPicker";
import StaffCreateDialog from "./StaffCreateDialog";
import {
  StaffDuties,
  type StaffMember,
} from "../features/workspace/TenantGovernance";
import StaffInvitations from "./StaffInvitations";
import TenantContracts from "./TenantContracts";
import {
  PlatformAuditPage,
  PlatformUsagePage,
  TenantSubscriptionOverview,
} from "../features/platform/PlatformPages";
import { vnDate, endDate } from "../features/platform/platform-data";
import UserManagement, { type ManagedUser } from "./UserManagement";
import { PlatformTenantAdmins } from "./TenantProvisioning";
import type { EquipmentRecord, Page } from "../types/domain";
import {
  roleNames as workspaceRoleNames,
  staffCreationRoles,
  type WorkspaceRole,
} from "../features/workspace/role-workspace";
import "./live-administration.css";
import "./equipment-registration.css";

type Tenant = {
  contractSummary?: {
    total: number;
    recent: {
      id: string;
      number: string;
      revision: number;
      startsOn: string;
      endsOn: string;
      status: keyof typeof contractStatuses;
    }[];
  };
  effectivePlan?: string | null;
  subscriptionEndsExclusive?: string | null;
  id: string;
  code: string;
  name: string;
  plan: string;
  status: string;
  createdAt: string;
  updatedAt?: string;
} & Partial<Record<(typeof profileFields)[number]["name"], string | null>>;
const profileFields = [
  {
    name: "legalName",
    label: "Tên pháp lý",
    max: 200,
    example: "Công ty TNHH Thiết bị An Phú",
  },
  { name: "taxCode", label: "Mã số thuế", max: 30, example: "0123456789" },
  {
    name: "address",
    label: "Địa chỉ",
    max: 500,
    example: "12 Nguyễn Văn Linh, Đà Nẵng",
  },
  {
    name: "contactName",
    label: "Người liên hệ",
    max: 150,
    example: "Nguyễn Minh Anh",
  },
  {
    name: "email",
    label: "Email liên hệ",
    max: 255,
    type: "email",
    example: "lienhe@example.com",
  },
  { name: "phone", label: "Số điện thoại", max: 30, example: "0901 234 567" },
] as const;

type EditableTenantKey =
  "name" | "plan" | (typeof profileFields)[number]["name"];
type TenantDraft = Record<EditableTenantKey, string>;

function TenantProfileFields({
  tenant,
  group,
  draft,
  onChange,
}: {
  tenant?: Tenant;
  group: "legal" | "contact";
  draft?: TenantDraft | null;
  onChange?: (key: EditableTenantKey, value: string) => void;
}) {
  const fields =
    group === "legal" ? profileFields.slice(0, 3) : profileFields.slice(3);
  return fields.map(({ example, ...field }) => (
    <Field
      key={field.name}
      {...field}
      value={draft?.[field.name] ?? tenant?.[field.name]}
      example={!tenant ? example : undefined}
      placeholder={tenant && !draft ? "Chưa cập nhật" : undefined}
      readOnly={!!tenant && !draft}
      onChange={
        draft && onChange ? (value) => onChange(field.name, value) : undefined
      }
      className={tenant && field.name === "address" ? "ws-full" : undefined}
    />
  ));
}

const tenantStatusLabels: Record<string, string> = {
  ACTIVE: "Hoạt động",
  SUSPENDED: "Tạm khóa",
  DISABLED: "Vô hiệu hóa",
};
const branchStatuses = { ACTIVE: "Hoạt động", INACTIVE: "Không hoạt động" };
const userStatuses = {
  INVITED: "Chờ kích hoạt",
  ACTIVE: "Hoạt động",
  SUSPENDED: "Tạm khóa",
  DISABLED: "Đã vô hiệu hóa",
};
type Branch = {
  primaryStaffCount?: number;
  servicedSiteCount?: number;
  id: string;
  code: string;
  name: string;
  address: string;
  email: string | null;
  phone: string | null;
  status: string;
};
type Site = {
  id: string;
  code: string;
  name: string;
  address: string;
  status: string;
};

export function TenantListPage() {
  const [params, setParams] = useSearchParams();
  const [revision, refresh] = useState(0);
  const q = (params.get("q") ?? "").trim().slice(0, 100);
  const requestedStatus = params.get("status") ?? "";
  const status = Object.hasOwn(tenantStatusLabels, requestedStatus)
    ? requestedStatus
    : "";
  const requestedPage = Number(params.get("page"));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const query = new URLSearchParams({ page: String(page), pageSize: "20", q });
  for (const key of ["planId", "contractState"])
    if (params.get(key)) query.set(key, params.get(key)!);
  if (status) query.set("status", status);
  const data = useDirectory<Page<Tenant>>(
    "organization",
    `/tenants?${query}`,
    revision,
  );
  function filter(
    key: "q" | "status" | "planId" | "contractState",
    value: string,
  ) {
    const next = new URLSearchParams(params);
    next.delete("page");
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  return (
    <SetupPage
      title="Doanh nghiệp sử dụng"
      wide
      actions={
        <Link className="m1-button" to="/admin/tenants/new">
          Tạo doanh nghiệp
        </Link>
      }
    >
      <section
        className="m1-card registration-directory"
        aria-label="Danh sách doanh nghiệp"
      >
        <TableToolbar
          query={q}
          onQuery={(value) => filter("q", value)}
          placeholder="Tìm tên hoặc mã doanh nghiệp…"
          onReset={() => setParams({}, { replace: true })}
        >
          <label>
            Trạng thái
            <select
              value={status}
              onChange={(event) => filter("status", event.target.value)}
            >
              <option value="">Tất cả</option>
              {Object.entries(tenantStatusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Thuê bao
            <select
              value={params.get("contractState") ?? ""}
              onChange={(e) => filter("contractState", e.target.value)}
            >
              <option value="">Tất cả</option>
              <option value="ACTIVE">Có kỳ chính hiệu lực</option>
              <option value="NONE">Chưa có kỳ chính hiệu lực</option>
              <option value="EXPIRING">Sắp hết hạn</option>
            </select>
          </label>
          <DirectoryPicker
            label="Gói thuê bao"
            area="organization"
            path="/platform/plans"
            selected={params.get("planId") ?? ""}
            onChange={(id) => filter("planId", id)}
          />
        </TableToolbar>
        {(data.loading || data.error) && (
          <div className="ws-card-body">
            <State {...data} retry={() => refresh((value) => value + 1)} />
          </div>
        )}
        {data.value && (
          <>
            {data.value.items.length > 0 ? (
              <div
                className="registration-directory__table"
                role="region"
                aria-label="Bảng doanh nghiệp"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Doanh nghiệp</th>
                      <th scope="col">Gói dịch vụ</th>
                      <th scope="col">Hợp đồng</th>
                      <th scope="col">Hạn kỳ chính</th>
                      <th scope="col">Ngày tham gia</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.value.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link to={`/admin/tenants/${row.id}`}>
                            {row.name}
                          </Link>
                          <small>{row.code}</small>
                        </td>
                        <td>{row.effectivePlan ?? "Chưa xác định"}</td>
                        <td className="tenant-contract-cell">
                          {row.contractSummary ? (
                            row.contractSummary.total > 0 ? (
                              <div className="tenant-contract-summary">
                                <strong>
                                  {row.contractSummary.total} hợp đồng
                                  {row.contractSummary.total >
                                  row.contractSummary.recent.length
                                    ? ` · ${row.contractSummary.recent.length} gần nhất`
                                    : ""}
                                </strong>
                                <ul>
                                  {row.contractSummary.recent.map(
                                    (contract) => (
                                      <li key={contract.id}>
                                        <div>
                                          <Link
                                            className="ws-text-link"
                                            to={contractDetailPath(
                                              row.id,
                                              contract.id,
                                            )}
                                          >
                                            {contract.number}
                                          </Link>
                                          <span
                                            className="tenant-contract-status"
                                            data-status={contract.status}
                                          >
                                            {contractStatuses[contract.status]}
                                          </span>
                                        </div>
                                        <small>
                                          Pháp lý:{" "}
                                          {contractDate(contract.startsOn)} –{" "}
                                          {contractDate(contract.endsOn)}
                                        </small>
                                      </li>
                                    ),
                                  )}
                                </ul>
                                <Link
                                  className="ws-text-link tenant-contract-manage"
                                  to={`/admin/tenants/${row.id}#section=contracts`}
                                >
                                  Toàn bộ hợp đồng & lịch sử →
                                </Link>
                              </div>
                            ) : (
                              <div className="tenant-contract-summary">
                                <span>Chưa có hợp đồng</span>
                                <Link
                                  className="ws-text-link tenant-contract-manage"
                                  to={`/admin/tenants/${row.id}#section=contracts`}
                                >
                                  Thêm hợp đồng →
                                </Link>
                              </div>
                            )
                          ) : (
                            <div className="tenant-contract-summary">
                              <span>Chưa tải được thông tin hợp đồng</span>
                              <Link
                                className="ws-text-link tenant-contract-manage"
                                to={`/admin/tenants/${row.id}#section=contracts`}
                              >
                                Kiểm tra hợp đồng →
                              </Link>
                            </div>
                          )}
                        </td>
                        <td>
                          {row.subscriptionEndsExclusive
                            ? endDate(row.subscriptionEndsExclusive)
                            : "Chưa có"}
                        </td>
                        <td>{vnDate(row.createdAt)}</td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td>
                          <Link
                            className="ws-text-link"
                            to={`/admin/tenants/${row.id}`}
                          >
                            Xem chi tiết →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="registration-directory__empty">
                {q || status
                  ? "Không tìm thấy doanh nghiệp phù hợp."
                  : "Chưa có doanh nghiệp."}
              </p>
            )}
            {(data.value.total > 0 || page > 1) && (
              <DirectoryPagination
                page={page}
                total={data.value.total}
                label="doanh nghiệp"
                onChange={(value) => {
                  const next = new URLSearchParams(params);
                  if (value === 1) next.delete("page");
                  else next.set("page", String(value));
                  setParams(next);
                }}
              />
            )}
          </>
        )}
      </section>
    </SetupPage>
  );
}
export function TenantCreatePage() {
  const action = useMutation();
  const navigate = useNavigate();
  const [createdTenant, setCreatedTenant] = useState<Tenant>();

  async function createAndInvite(body: Record<string, string>) {
    if (!body.adminFullName || !body.adminEmail)
      throw new Error("Nhập họ tên và email của quản trị viên.");
    const generation = getSessionGeneration();
    const tenant =
      createdTenant ??
      (await api.organization<Tenant>("/tenants", {
        method: "POST",
        body: {
          code: body.code,
          name: body.name,
          ...(body.plan ? { plan: body.plan } : {}),
          ...Object.fromEntries(
            profileFields
              .slice(0, 3)
              .filter(({ name }) => body[name])
              .map(({ name }) => [name, body[name]]),
          ),
        },
      }));
    if (generation !== getSessionGeneration()) return;
    setCreatedTenant(tenant);
    const path = `/platform/tenants/${tenant.id}/admins`;
    const invitation = {
      fullName: body.adminFullName,
      email: body.adminEmail,
      phone: body.adminPhone || undefined,
    };

    // Identity hears about the newly created tenant through TenantCreated.
    for (const delay of [0, 500, 1000, 2000, 3000]) {
      if (delay)
        await new Promise((resolve) => window.setTimeout(resolve, delay));
      if (generation !== getSessionGeneration()) return;
      try {
        await api.identity(path, { method: "POST", body: invitation });
        if (generation === getSessionGeneration())
          navigate(`/admin/tenants/${tenant.id}#section=admins`, {
            replace: true,
          });
        return;
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.code === "TENANT_NOT_FOUND"))
          throw cause;
      }
    }
    throw new Error("Doanh nghiệp đang đồng bộ. Hãy thử gửi lời mời lại.");
  }

  return (
    <Screen
      title="Tạo doanh nghiệp"
      back={{ to: "/admin/tenants", label: "Về danh sách doanh nghiệp" }}
    >
      <ServiceCard title="Hồ sơ doanh nghiệp">
        <Feedback action={action} />
        {createdTenant && action.error && (
          <p role="status">
            Đã tạo doanh nghiệp <strong>{createdTenant.name}</strong>. Kiểm tra
            lời mời trong mục Quản trị viên hoặc thử gửi lại tại đây.
          </p>
        )}
        <form
          className="live-form admin-form"
          onSubmit={(e) => {
            e.preventDefault();
            const body = values(e);
            void action.run(() => createAndInvite(body));
          }}
        >
          <fieldset disabled={action.busy}>
            <div className="tenant-form-groups">
              <div className="admin-form-section">
                <h3>Thông tin đăng ký</h3>
                <fieldset
                  className="ws-form-grid"
                  disabled={Boolean(createdTenant)}
                >
                  <Field
                    name="name"
                    label="Tên hiển thị"
                    example="Thiết bị An Phú"
                    required
                  />
                  <Field
                    name="code"
                    label="Mã doanh nghiệp"
                    example="AN-PHU"
                    hint="2–50 ký tự: chữ in hoa, số hoặc dấu gạch ngang."
                    required
                    max={50}
                    pattern="[A-Z0-9][A-Z0-9\-]{1,49}"
                  />
                  <TenantProfileFields group="legal" />
                  <Field
                    name="plan"
                    label="Gói dịch vụ"
                    example="BASIC"
                    placeholder="BASIC"
                    max={50}
                  />
                </fieldset>
              </div>
              <div className="admin-form-section tenant-form-contact">
                <h3>Quản trị viên doanh nghiệp</h3>
                <div className="ws-form-grid">
                  <Field
                    name="adminFullName"
                    label="Họ tên quản trị viên"
                    example="Nguyễn Minh Anh"
                    required
                    max={150}
                  />
                  <Field
                    name="adminEmail"
                    label="Email nhận lời mời"
                    example="quantri@example.com"
                    type="email"
                    required
                    max={255}
                  />
                  <Field
                    name="adminPhone"
                    label="Số điện thoại"
                    example="0901 234 567"
                    max={30}
                  />
                </div>
              </div>
            </div>
            <div className="ws-form-actions admin-form-actions">
              {createdTenant ? (
                <Link
                  className="ws-button ws-button--secondary"
                  to={`/admin/tenants/${createdTenant.id}#section=admins`}
                >
                  Xem quản trị viên
                </Link>
              ) : (
                <Link
                  className="ws-button ws-button--secondary"
                  to="/admin/tenants"
                >
                  Hủy
                </Link>
              )}
              <button type="submit" className="ws-button">
                {action.busy
                  ? "Đang lưu…"
                  : createdTenant
                    ? "Thử gửi lời mời lại"
                    : "Tạo và gửi lời mời"}
              </button>
            </div>
          </fieldset>
        </form>
      </ServiceCard>
    </Screen>
  );
}
export function TenantDetailPage() {
  const { id } = useParams(),
    [revision, refresh] = useState(0),
    [savedTenant, setSavedTenant] = useState<Tenant>();
  const data = useDirectory<Tenant>(
    "organization",
    id ? `/tenants/${id}` : null,
    revision,
  );
  const tenant =
    data.value &&
    (savedTenant?.id === data.value.id ? savedTenant : data.value);
  return (
    <Screen
      title={tenant?.name ?? "Chi tiết doanh nghiệp"}
      back={{ to: "/admin/tenants", label: "Về danh sách doanh nghiệp" }}
      actions={tenant && <StatusBadge status={tenant.status} />}
    >
      <State {...data} retry={() => refresh(revision + 1)} />
      {tenant && (
        <ServiceSections
          key={tenant.id}
          items={[
            {
              key: "overview",
              label: "Tổng quan",
              content: <TenantSubscriptionOverview tenantId={tenant.id} />,
            },
            {
              key: "profile",
              label: "Thông tin",
              content: <TenantProfile tenant={tenant} saved={setSavedTenant} />,
            },
            {
              key: "contracts",
              label: "Hợp đồng",
              content: (
                <TenantContracts tenantId={tenant.id} plan={tenant.plan} />
              ),
            },
            {
              key: "admins",
              label: "Quản trị viên",
              content: (
                <PlatformTenantAdmins
                  tenantId={tenant.id}
                  enabled={tenant.status === "ACTIVE"}
                />
              ),
            },
            {
              key: "usage",
              label: "Mức sử dụng",
              content: <PlatformUsagePage tenantId={tenant.id} />,
            },
            {
              key: "audit",
              label: "Lịch sử quản trị",
              content: <PlatformAuditPage tenantId={tenant.id} />,
            },
          ]}
        />
      )}
    </Screen>
  );
}

function TenantProfile({
  tenant,
  saved,
}: {
  tenant: Tenant;
  saved: (tenant: Tenant) => void;
}) {
  const action = useMutation();
  const statusAction = useMutation();
  const [draft, setDraft] = useState<TenantDraft | null>(null);
  const [changingStatus, changeStatus] = useState(false);
  const statuses = Object.entries(tenantStatusLabels).filter(
    ([status]) => status !== tenant.status,
  );
  const busy = action.busy || statusAction.busy;

  function startEditing() {
    action.setMessage("");
    setDraft({
      name: tenant.name,
      plan: tenant.plan,
      legalName: tenant.legalName ?? "",
      taxCode: tenant.taxCode ?? "",
      address: tenant.address ?? "",
      contactName: tenant.contactName ?? "",
      email: tenant.email ?? "",
      phone: tenant.phone ?? "",
    });
  }

  function updateField(key: EditableTenantKey, value: string) {
    setDraft((current) => current && { ...current, [key]: value });
  }

  return (
    <ServiceCard
      title="Thông tin doanh nghiệp"
      actions={
        <div className="ws-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            aria-haspopup="dialog"
            onClick={() => {
              statusAction.setMessage("");
              changeStatus(true);
            }}
            disabled={busy || !!draft}
          >
            Đổi trạng thái
          </button>
          {!draft && (
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={startEditing}
              disabled={busy || changingStatus}
            >
              Chỉnh sửa
            </button>
          )}
        </div>
      }
    >
      <div className="tenant-profile-metadata">
        <ServiceFacts
          items={[
            { label: "Mã doanh nghiệp", value: tenant.code },
            {
              label: "Ngày tham gia",
              value: new Date(tenant.createdAt).toLocaleDateString("vi-VN", {
                timeZone: "Asia/Ho_Chi_Minh",
              }),
            },
            {
              label: "Cập nhật gần nhất",
              value: tenant.updatedAt
                ? new Date(tenant.updatedAt).toLocaleString("vi-VN")
                : "—",
            },
          ]}
        />
      </div>
      <Feedback action={action} />
      <form
        className="live-form admin-form tenant-profile-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!draft) return;
          const input = values(event);
          void action.run(async () => {
            saved(
              await api.organization<Tenant>(`/tenants/${tenant.id}`, {
                method: "PATCH",
                body: {
                  ...input,
                  ...Object.fromEntries(
                    profileFields.map(({ name }) => [
                      name,
                      input[name] || null,
                    ]),
                  ),
                },
              }),
            );
            setDraft(null);
            action.setMessage("Đã lưu thông tin doanh nghiệp.");
          });
        }}
      >
        <fieldset disabled={busy}>
          <div className="tenant-form-groups">
            <div className="admin-form-section">
              <h3>Thông tin đăng ký</h3>
              <div className="ws-form-grid">
                <Field
                  name="name"
                  label="Tên hiển thị"
                  value={draft?.name ?? tenant.name}
                  readOnly={!draft}
                  onChange={
                    draft ? (value) => updateField("name", value) : undefined
                  }
                  required={!!draft}
                />
                <Field
                  name="plan"
                  label="Gói ghi nhận ban đầu"
                  value={draft?.plan ?? tenant.plan}
                  readOnly
                  max={50}
                />
                <TenantProfileFields
                  tenant={tenant}
                  draft={draft}
                  onChange={updateField}
                  group="legal"
                />
              </div>
            </div>
            <div className="admin-form-section tenant-form-contact">
              <h3>Thông tin liên hệ</h3>
              <div className="ws-form-grid">
                <TenantProfileFields
                  tenant={tenant}
                  draft={draft}
                  onChange={updateField}
                  group="contact"
                />
              </div>
            </div>
          </div>
          {draft && (
            <div className="ws-form-actions admin-form-actions">
              <button
                type="button"
                className="ws-button ws-button--secondary"
                onClick={() => setDraft(null)}
              >
                Hủy
              </button>
              <button type="submit" className="ws-button">
                Lưu thông tin
              </button>
            </div>
          )}
        </fieldset>
      </form>
      {!changingStatus && <Feedback action={statusAction} />}
      {changingStatus && (
        <AdminDialog
          title="Đổi trạng thái doanh nghiệp"
          close={() => changeStatus(false)}
          busy={statusAction.busy}
        >
          <form
            className="live-form admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              const body = values(event);
              void statusAction.run(async () => {
                saved(
                  await api.organization<Tenant>(
                    `/tenants/${tenant.id}/status`,
                    { method: "POST", body },
                  ),
                );
                changeStatus(false);
                statusAction.setMessage("Đã cập nhật trạng thái.");
              });
            }}
          >
            <p className="tenant-status-current">
              Trạng thái hiện tại <StatusBadge status={tenant.status} />
            </p>
            <Feedback action={statusAction} />
            <fieldset disabled={statusAction.busy}>
              <div className="ws-form-grid tenant-status-fields">
                <label>
                  Trạng thái mới
                  <select name="status" defaultValue="" required>
                    <option value="" disabled>
                      Chọn trạng thái
                    </option>
                    {statuses.map(([status, label]) => (
                      <option key={status} value={status}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <Field
                  name="reason"
                  label="Lý do thay đổi"
                  max={1000}
                  required
                />
              </div>
              <div className="ws-form-actions admin-form-actions">
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  onClick={() => changeStatus(false)}
                >
                  Hủy
                </button>
                <button type="submit" className="ws-button">
                  Cập nhật trạng thái
                </button>
              </div>
            </fieldset>
          </form>
        </AdminDialog>
      )}
    </ServiceCard>
  );
}
export function BranchesPage() {
  const [page, setPage] = useState(1),
    [q, setQ] = useState(""),
    [status, setStatus] = useState(""),
    [revision, refresh] = useState(0),
    [editing, setEditing] = useState<Branch | "new" | null>(null);
  const query = new URLSearchParams({ page: String(page), pageSize: "20", q });
  if (status) query.set("status", status);
  const data = useDirectory<Page<Branch>>(
    "organization",
    `/branches?${query}`,
    revision,
  );
  return (
    <SetupPage
      title="Cơ sở"
      className="portal-org portal-branch-page"
      description="Chọn cơ sở để xem nhân sự, địa điểm khách hàng, yêu cầu dịch vụ và kho phụ tùng."
      wide
      actions={
        <>
          <Link
            className="ws-button ws-button--secondary"
            to="/app/organization/service-branches"
          >
            Ngoại lệ phân bổ
          </Link>
          <button
            type="button"
            className="ws-button ws-button--primary"
            onClick={() => setEditing("new")}
          >
            <Plus size={16} aria-hidden="true" /> Thêm cơ sở
          </button>
        </>
      }
    >
      {editing && (
        <BranchForm
          key={editing === "new" ? "new" : editing.id}
          row={editing === "new" ? undefined : editing}
          saved={() => {
            setEditing(null);
            refresh((value) => value + 1);
          }}
          close={() => setEditing(null)}
        />
      )}
      <section
        className="m1-card registration-directory"
        aria-label="Danh sách cơ sở"
      >
        <TableToolbar
          query={q}
          onQuery={(value) => {
            setQ(value);
            setPage(1);
          }}
          placeholder="Tìm theo tên hoặc mã cơ sở…"
          onReset={() => {
            setQ("");
            setStatus("");
            setPage(1);
          }}
        >
          <label>
            Trạng thái
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả</option>
              {Object.entries(branchStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <DirectoryExport
            area="organization"
            path={`/branches?${query}`}
            filename="co-so"
            columns={[
              { key: "primaryStaffCount", label: "Nhân viên gán chính" },
              { key: "servicedSiteCount", label: "Địa điểm khách hàng" },
              { key: "code", label: "Mã cơ sở" },
              { key: "name", label: "Tên cơ sở" },
              { key: "address", label: "Địa chỉ" },
              { key: "email", label: "Email" },
              { key: "phone", label: "Điện thoại" },
              { key: "status", label: "Trạng thái" },
            ]}
          />
        </TableToolbar>
        {(data.loading || data.error) && (
          <div className="ws-card-body">
            <State {...data} retry={() => refresh((value) => value + 1)} />
          </div>
        )}
        {data.value && (
          <>
            {data.value.items.length > 0 ? (
              <div
                className="ws-table-wrap"
                role="region"
                aria-label="Bảng cơ sở"
                tabIndex={0}
              >
                <table className="ws-table portal-branch-table">
                  <thead>
                    <tr>
                      <th scope="col">Cơ sở</th>
                      <th scope="col">Địa chỉ</th>
                      <th scope="col">Phạm vi phụ trách</th>
                      <th scope="col">Liên hệ</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.value.items.map((row) => (
                      <tr key={row.id}>
                        <td>
                          <Link className="registration-directory__name" to={"/app/organization/branches/" + row.id}>
                            {row.name}
                          </Link>
                          <small>{row.code}</small>
                        </td>
                        <td data-label="Địa chỉ">{row.address || "Chưa có địa chỉ"}</td>
                        <td data-label="Phạm vi phụ trách">
                          {row.primaryStaffCount ?? "—"} nhân viên chính
                          <small>
                            {row.servicedSiteCount ?? "—"} địa điểm khách hàng
                          </small>
                        </td>
                        <td data-label="Liên hệ">
                          {row.email || row.phone || "—"}
                          {row.email && row.phone && <small>{row.phone}</small>}
                        </td>
                        <td data-label="Trạng thái">
                          <StatusBadge status={row.status} />
                        </td>
                        <td>
                          <div className="portal-branch-actions">
                            <button
                              type="button"
                              className="row-icon-action"
                              onClick={() => setEditing(row)}
                              aria-label={`Chỉnh sửa ${row.name}`}
                              title="Chỉnh sửa cơ sở"
                            >
                              <Pencil size={16} aria-hidden="true" />
                            </button>
                            <Link
                              className="row-icon-action"
                              to={"/app/organization/branches/" + row.id}
                              title="Xem chi tiết"
                              aria-label={`Xem chi tiết ${row.name}`}
                            >
                              <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="registration-directory__empty">
                Chưa có cơ sở phù hợp.
              </p>
            )}
            {(data.value.total > 0 || page > 1) && (
              <DirectoryPagination
                page={page}
                total={data.value.total}
                label="cơ sở"
                onChange={setPage}
              />
            )}
          </>
        )}
      </section>
    </SetupPage>
  );
}
export function BranchForm({
  row,
  saved,
  close,
}: {
  row?: Branch;
  saved: () => void;
  close: () => void;
}) {
  const action = useMutation();
  return (
    <AdminDialog
      title={row ? "Chỉnh sửa cơ sở" : "Thêm cơ sở"}
      className="portal-site-dialog"
      close={close}
      busy={action.busy}
    >
      <form
        className="live-form admin-form"
        onSubmit={(e) => {
          e.preventDefault();
          const input = values(e);
          const body = {
            ...input,
            phone: input.phone || (row ? null : undefined),
            email: input.email || (row ? null : undefined),
          };
          void action.run(async () => {
            await api.organization(`/branches${row ? `/${row.id}` : ""}`, {
              method: row ? "PATCH" : "POST",
              body,
            });
            saved();
          });
        }}
      >
        <Feedback action={action} />
        <fieldset disabled={action.busy}>
          <div className="ws-form-grid">
            {!row && (
              <Field
                name="code"
                label="Mã cơ sở"
                required
                max={50}
                example="DN"
              />
            )}
            <Field
              name="name"
              label="Tên cơ sở"
              value={row?.name}
              required
              max={150}
              example={row ? undefined : "Cơ sở Đà Nẵng"}
              className={row ? "ws-full" : undefined}
            />
            <Field
              name="address"
              label="Địa chỉ"
              value={row?.address}
              required
              max={2000}
              example={row ? undefined : "12 Nguyễn Văn Linh, Đà Nẵng"}
              className="ws-full"
            />
            <Field
              name="email"
              label="Email"
              value={row?.email}
              type="email"
              max={255}
            />
            <Field
              name="phone"
              label="Điện thoại"
              value={row?.phone}
              type="tel"
              max={30}
            />
            {row && (
              <label>
                Trạng thái
                <select name="status" defaultValue={row.status}>
                  {Object.entries(branchStatuses).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <div className="admin-actions">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={close}
            >
              Hủy
            </button>
            <button type="submit" className="ws-button ws-button--primary">
              {action.busy ? "Đang lưu…" : "Lưu cơ sở"}
            </button>
          </div>
        </fieldset>
      </form>
    </AdminDialog>
  );
}

type StaffSite = Pick<Site, "id" | "name" | "status">;
type Personnel = ManagedUser & {
  sites?: { customerSiteId: string; id: string | null }[];
};
type PersonnelRow = ManagedUser & {
  location?: StaffSite;
  memberId?: string | null;
};

export function UsersPage({
  site,
  branch,
  inviting = false,
  personnelRevision = 0,
  managerChanged,
}: {
  site?: Site;
  branch?: Branch;
  inviting?: boolean;
  personnelRevision?: number;
  managerChanged?: () => void;
} = {}) {
  const [params, setParams] = useSearchParams();
  const { profile } = useSession(),
    [page, setPage] = useState(1),
    [q, setQ] = useState(""),
    [status, setStatus] = useState(""),
    [role, setRole] = useState(""),
    [revision, refresh] = useState(0),
    [managedUser, manageUser] = useState<PersonnelRow | null>(null);
  const customer = profile?.userType === "CUSTOMER";
  const manager = profile?.roles.includes("CUSTOMER_SITE_MANAGER");
  const isTenantAdmin = !customer && profile?.roles.includes("TENANT_ADMIN");
  const [addingHere, setAddingHere] = useState(false);
  const addingStaff = branch ? addingHere : !customer && params.get("add") === "staff";
  const staffId = isTenantAdmin && !site && !branch ? params.get("staffId") : null;
  const linkedStaff = useDirectory<ManagedUser>(
    "identity",
    staffId && /^[a-f0-9-]{36}$/i.test(staffId) ? "/users/" + staffId : null,
    revision,
  );
  const [scope, setScope] = useState("");
  const members = useDirectory<StaffMember[]>(
    "organization",
    isTenantAdmin && (scope || branch) ? "/branches/review/staff" : null,
    revision,
  );
  const assignments = useDirectory<{ userId: string; isPrimary: boolean }[]>(
    "organization",
    isTenantAdmin && branch ? `/branches/${branch.id}/users` : null,
    revision,
  );
  const assigned = new Map(
    assignments.value?.map((item) => [item.userId, item.isPrimary]),
  );
  const filteredStaff = members.value?.filter(
    (x) =>
      (branch ? assigned.has(x.id) : !x.roles.includes("TENANT_ADMIN") && x.status === "SUSPENDED") &&
      (!status || x.status === status) &&
      (!role || x.roles.includes(role)) &&
      (x.fullName + " " + x.email)
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
  );
  const [showInvitations, setShowInvitations] = useState(false);
  const [invite, setInvite] = useState(false);
  const [assignment, setAssignment] = useState<{
    sites: StaffSite[];
    people: Personnel[];
    initial: string;
  } | null>(null);
  const admin = profile?.roles.includes("CUSTOMER_ADMIN");
  const [remove, setRemove] = useState<PersonnelRow | null>(null);
  const revoke = useMutation();
  const navigate = useNavigate();
  const selected =
    site?.id ||
    (manager ? profile?.customerSiteId : params.get("siteId")) ||
    "";
  function showStaffDialog(open: boolean) {
    if (branch) {
      setAddingHere(open);
      if (!open) refresh((n) => n + 1);
      return;
    }
    const next = new URLSearchParams(params);
    if (open) next.set("add", "staff");
    else {
      next.delete("add");
      next.delete("staffRole");
      next.delete("staffBranch");
    }
    setParams(next, { replace: true });
  }
  const query = new URLSearchParams({ page: String(page), pageSize: "20", q });
  if (status) query.set("status", status);
  if (!customer && role) query.set("role", role);
  const directory = useDirectory<Page<ManagedUser>>(
    "identity",
    customer || scope || branch ? null : `/users?${query}`,
    revision,
  );
  const people = useDirectory<{ items: Personnel[]; sites: StaffSite[] }>(
    "organization",
    customer ? "/site-members/directory" : null,
    revision + personnelRevision,
  );
  const sites = people.value?.sites ?? [];
  const byId = new Map(sites.map((s) => [s.id, s]));
  const search = q.trim().toLocaleLowerCase("vi-VN");
  const rows = (people.value?.items ?? [])
    .flatMap((user): PersonnelRow[] => {
      if (
        (status && user.status !== status) ||
        ![user.fullName, user.email]
          .join(" ")
          .toLocaleLowerCase("vi-VN")
          .includes(search)
      )
        return [];
      const links = user.sites ?? [];
      if (!links.length && !selected) return [user];
      return links
        .filter((link) => !selected || link.customerSiteId === selected)
        .map((link) => ({
          ...user,
          location: byId.get(link.customerSiteId),
          memberId: link.id,
        }));
    })
    .sort(
      (a, b) =>
        (a.location?.name ?? "").localeCompare(b.location?.name ?? "", "vi") ||
        Number(b.roles.includes("CUSTOMER_SITE_MANAGER")) -
          Number(a.roles.includes("CUSTOMER_SITE_MANAGER")) ||
        a.fullName.localeCompare(b.fullName, "vi"),
    );
  const current = customer
    ? Math.min(page, Math.max(1, Math.ceil(rows.length / 20)))
    : branch
      ? Math.min(page, Math.max(1, Math.ceil((filteredStaff?.length ?? 0) / 20)))
      : page;
  const data = customer
    ? {
        ...people,
        value: people.value && {
          items: rows.slice((current - 1) * 20, current * 20),
          total: rows.length,
        },
      }
    : scope || branch
      ? {
          loading: members.loading || (!!branch && assignments.loading),
          error: members.error || assignments.error,
          value: filteredStaff && (!branch || assignments.value)
            ? {
                items: filteredStaff.slice((current - 1) * 20, current * 20),
                total: filteredStaff.length,
              }
            : null,
        }
      : directory;
  function filterSite(id: string) {
    setParams(id ? { siteId: id } : {}, { replace: true });
    setPage(1);
  }
  const inviteLabel = (
    <>
      <UserPlus size={16} aria-hidden="true" /> Mời nhân viên
    </>
  );
  function assignManager(target?: StaffSite) {
    if (!admin || !people.value) return;
    manageUser(null);
    setAssignment({
      sites: target ? [target] : sites,
      initial: target?.id ?? selected,
      people: people.value.items,
    });
  }
  const actions = customer ? (
    <>
      {admin && !site && (
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-haspopup="dialog"
          disabled={!people.value}
          onClick={() => assignManager()}
        >
          <UserCog size={16} aria-hidden="true" /> Gán quản lý
        </button>
      )}
      {site || manager ? (
        <button
          type="button"
          className="ws-button ws-button--primary personnel-invite"
          disabled={site?.status === "INACTIVE"}
          onClick={() => setInvite(true)}
        >
          {inviteLabel}
        </button>
      ) : (
        <Link
          className="ws-button ws-button--primary personnel-invite"
          aria-haspopup="dialog"
          to={
            "/portal/users/invite" +
            (selected ? "?siteId=" + encodeURIComponent(selected) : "")
          }
        >
          {inviteLabel}
        </Link>
      )}
    </>
  ) : (
    <>
      {isTenantAdmin && !branch && (
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-haspopup="dialog"
          onClick={() => setShowInvitations(true)}
        >
          <Mail size={16} aria-hidden="true" /> Lời mời nhân viên
        </button>
      )}
      <button
        type="button"
        className="ws-button ws-button--primary personnel-invite"
        aria-haspopup="dialog"
        disabled={branch?.status === "INACTIVE"}
        onClick={() => showStaffDialog(true)}
      >
        <UserPlus size={16} aria-hidden="true" /> Thêm nhân viên
      </button>
    </>
  );
  const table = (
    <>
      {customer && (inviting || invite) && people.value && (
        <InvitePage
          sites={site ? [site] : sites}
          initial={selected}
          changed={() => refresh((n) => n + 1)}
          close={() =>
            inviting
              ? navigate(
                  "/portal/users" +
                    (selected ? "?siteId=" + encodeURIComponent(selected) : ""),
                  { replace: true },
                )
              : setInvite(false)
          }
        />
      )}
      {assignment && (
        <ManagerInviteDialog
          sites={assignment.sites}
          personnel={assignment.people}
          initial={assignment.initial}
          close={() => setAssignment(null)}
          changed={() => {
            refresh((n) => n + 1);
            managerChanged?.();
          }}
        />
      )}
      {remove && (
        <AdminDialog
          title="Gỡ nhân viên khỏi cơ sở"
          busy={revoke.busy}
          close={() => setRemove(null)}
        >
          <div className="admin-stack">
            <p>
              Gỡ <strong>{remove.fullName}</strong> khỏi {branch?.name ?? remove.location?.name}
              ? {branch ? "Tài khoản vẫn được giữ lại." : "Nhân viên sẽ mất quyền báo lỗi tại cơ sở này."}
            </p>
            {revoke.error && <p role="alert">{revoke.error}</p>}
            <div className="admin-actions site-dialog-actions">
              <button
                className="ws-button ws-button--secondary"
                disabled={revoke.busy}
                onClick={() => setRemove(null)}
              >
                Hủy
              </button>
              <button
                className="ws-button ws-button--primary"
                disabled={revoke.busy}
                onClick={() =>
                  revoke.run(async () => {
                    if (branch) {
                      await api.organization(`/branches/${branch.id}/users/${remove.id}`, { method: "DELETE" });
                    } else {
                      await api.organization(
                        `/site-members/${remove.location?.id}/${remove.memberId}/decision`,
                        { method: "POST", body: { status: "REVOKED" } },
                      );
                    }
                    setRemove(null);
                    refresh((n) => n + 1);
                  })
                }
              >
                Gỡ khỏi cơ sở
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
      {addingStaff && (
        <StaffCreateDialog
          defaultRole={
            isTenantAdmin && params.get("staffRole") === "INVENTORY_STAFF"
              ? "INVENTORY_STAFF"
              : undefined
          }
          defaultBranchId={
            branch?.id ??
            (isTenantAdmin && params.get("staffRole") === "INVENTORY_STAFF"
              ? params.get("staffBranch")
              : null)
          }
          close={() => showStaffDialog(false)}
          onCreated={() => {
            setPage(1);
            refresh((value) => value + 1);
          }}
        />
      )}
      {staffId && (
        <div className="ta-line">
          {linkedStaff.value?.userType === "TENANT_STAFF" ? (
            <>
              <strong>
                {linkedStaff.value.fullName} · {linkedStaff.value.email}
              </strong>
              <StatusBadge status={linkedStaff.value.status} />
              {linkedStaff.value.id !== profile?.id &&
                !linkedStaff.value.roles.includes("TENANT_ADMIN") && (
                  <button
                    type="button"
                    className="ws-button"
                    onClick={() => manageUser(linkedStaff.value)}
                  >
                    Quản lý nhân viên
                  </button>
                )}
            </>
          ) : linkedStaff.loading ? (
            "Đang tải nhân viên…"
          ) : (
            "Không tìm thấy nhân viên."
          )}
          <Link to="/app/organization/users">Đóng</Link>
        </div>
      )}
      {isTenantAdmin && showInvitations && (
        <StaffInvitations
          close={() => setShowInvitations(false)}
          onRemoved={() => {
            setPage(1);
            refresh((value) => value + 1);
          }}
        />
      )}
      {!addingStaff &&
        managedUser &&
        (admin &&
        managedUser.roles.includes("CUSTOMER_SITE_MANAGER") &&
        managedUser.location ? (
          <SiteAccounts
            site={managedUser.location}
            manage={{
              userId: managedUser.id,
              close: () => {
                manageUser(null);
                refresh((n) => n + 1);
                managerChanged?.();
              },
              replace: () => assignManager(managedUser.location),
            }}
          />
        ) : (
          <UserManagement
            siteOnly={!!manager}
            membership={
              (branch && assigned.has(managedUser.id)) ||
              (managedUser.memberId && managedUser.location?.status === "ACTIVE")
                ? {
                    name: branch?.name ?? managedUser.location?.name ?? "",
                    remove: () => {
                      setRemove(managedUser);
                      manageUser(null);
                    },
                  }
                : undefined
            }
            key={managedUser.id}
            user={managedUser}
            canAssignBranch={
              managedUser.userType === "TENANT_STAFF" &&
              Boolean(profile?.roles.includes("TENANT_ADMIN"))
            }
            canReissuePassword={
              managedUser.userType === "TENANT_STAFF" &&
              Boolean(profile?.roles.includes("TENANT_ADMIN"))
            }
            canAssignRoles={!customer}
            close={() => manageUser(null)}
            onUpdated={() => refresh((value) => value + 1)}
          />
        ))}
      <section
        className="m1-card registration-directory"
        aria-label="Danh sách người dùng"
      >
        <TableToolbar
          query={q}
          onQuery={(value) => {
            setQ(value);
            setPage(1);
          }}
          placeholder="Tìm theo họ tên hoặc email…"
          actions={site || branch ? actions : undefined}
          onReset={() => {
            setQ("");
            setStatus("");
            setRole("");
            setScope("");
            setPage(1);
            if (customer && !site && !manager) filterSite("");
          }}
        >
          {customer && !manager && !site && (
            <label>
              Cơ sở
              <select
                value={selected}
                onChange={(e) => filterSite(e.target.value)}
              >
                <option value="">Tất cả cơ sở</option>
                {sites.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Trạng thái
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">Tất cả</option>
              {Object.entries(userStatuses).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!customer && (
            <label>
              Vai trò
              <select
                value={role}
                onChange={(event) => {
                  setRole(event.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả</option>
                {(branch ? [...staffCreationRoles, "DISPATCHER"] as const :
                  [
                    "TENANT_ADMIN",
                    ...staffCreationRoles,
                    "CUSTOMER_ADMIN",
                    "CUSTOMER_USER",
                  ] as const
                ).map((value) => (
                  <option key={value} value={value}>
                    {workspaceRoleNames[value]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isTenantAdmin && !branch && (
            <label>
              Phạm vi
              <select
                value={scope}
                onChange={(e) => {
                  setScope(e.target.value);
                  setStatus("");
                  setPage(1);
                }}
              >
                <option value="">Tất cả</option>
                <option value="suspended">Đã khóa · rà soát bàn giao</option>
              </select>
            </label>
          )}
          {!site && !branch && !scope && (
            <DirectoryExport
              area="identity"
              path={`/users?${query}`}
              filename="nguoi-dung"
              columns={[
                { key: "fullName", label: "Họ tên" },
                { key: "email", label: "Email" },
                { key: "roles", label: "Vai trò" },
                { key: "status", label: "Trạng thái" },
                { key: "createdAt", label: "Ngày tạo" },
              ]}
            />
          )}
        </TableToolbar>
        {(data.loading || data.error) && (
          <div className="ws-card-body">
            <State {...data} retry={() => refresh((value) => value + 1)} />
          </div>
        )}
        {data.value && (
          <>
            {data.value.items.length > 0 ? (
              <div
                className="registration-directory__table admin-directory__table admin-user-table"
                role="region"
                aria-label="Bảng người dùng"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      {customer && !site && !manager && (
                        <th scope="col">Cơ sở</th>
                      )}
                      <th scope="col">{branch ? "Nhân viên" : "Người dùng"}</th>
                      <th scope="col">Vai trò</th>
                      {branch && <th scope="col">Phân công</th>}
                      <th scope="col">Trạng thái</th>
                      <th scope="col" className="admin-directory__actions">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.value.items.map((row: PersonnelRow) => {
                      const manageable =
                        row.id !== profile?.id &&
                        !row.roles.includes("TENANT_ADMIN") &&
                        row.userType !== "PLATFORM_STAFF" &&
                        (!customer ||
                          (row.userType === "CUSTOMER" &&
                            !row.roles.includes("CUSTOMER_ADMIN") &&
                            ((admin &&
                              row.roles.includes("CUSTOMER_SITE_MANAGER") &&
                              row.location?.status === "ACTIVE") ||
                              (row.roles.includes("CUSTOMER_USER") &&
                                (admin ||
                                  (manager &&
                                    row.memberId &&
                                    row.location?.status === "ACTIVE"))))));
                      return (
                        <tr key={row.id + (row.location?.id ?? "")}>
                          {customer && !site && !manager && (
                            <td>
                              <strong>
                                {row.location?.name ??
                                  (row.roles.includes("CUSTOMER_ADMIN")
                                    ? "Toàn doanh nghiệp"
                                    : "Chưa gắn cơ sở")}
                              </strong>
                            </td>
                          )}
                          <td>
                            <AccountIdentity
                              name={row.fullName}
                              email={row.email}
                            />
                          </td>
                          <td>
                            {row.roles
                              .map(
                                (role) =>
                                  workspaceRoleNames[role as WorkspaceRole] ??
                                  role,
                              )
                              .join(", ") || "Chưa gán vai trò"}
                          </td>
                          {branch && <td>{assigned.get(row.id) ? "Cơ sở chính" : "Cơ sở bổ sung"}</td>}
                          <td>
                            <StatusBadge status={row.status} />
                            {scope === "suspended" && (
                              <StaffDuties id={row.id} />
                            )}
                          </td>
                          <td className="admin-directory__actions">
                            {manageable ? (
                              <button
                                type="button"
                                className="ws-button ws-button--secondary"
                                aria-label={`Quản lý ${row.fullName}`}
                                aria-haspopup="dialog"
                                onClick={() => manageUser(row)}
                              >
                                <UserCog size={15} aria-hidden="true" />
                                <span>Quản lý</span>
                              </button>
                            ) : (
                              <span className="admin-field-hint">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="registration-directory__empty">
                Không tìm thấy người dùng.
              </p>
            )}
            {(data.value.total > 0 || page > 1) && (
              <DirectoryPagination
                page={current}
                total={data.value.total}
                label={branch ? "nhân viên" : customer ? "dòng" : "người dùng"}
                onChange={setPage}
              />
            )}
          </>
        )}
      </section>
    </>
  );
  return site || branch ? (
    <div className="portal-branch-users">{table}</div>
  ) : (
    <SetupPage
      title="Nhân sự"
      wide
      actions={actions}
      className="portal-org portal-people"
      description={
        customer
          ? manager
            ? "Mời nhân viên và quản lý quyền báo lỗi tại " +
              (byId.get(selected)?.name ?? "cơ sở của bạn") +
              "."
            : "Nhân viên có thể quét QR để báo lỗi cho quản lý tại cơ sở được mời."
          : "Quản lý tài khoản, vai trò và phân công nhân viên tại các cơ sở."
      }
    >
      {table}
    </SetupPage>
  );
}
export function ProfilePage() {
  const [revision, refresh] = useState(0),
    data = useDirectory<
      Profile & {
        phone: string | null;
        status: string;
        lastLoginAt: string | null;
      }
    >("identity", "/auth/me", revision);
  const account = data.value;
  return (
    <Screen
      title={
        account?.roles.includes("CUSTOMER_ADMIN")
          ? "Hồ sơ cá nhân"
          : "Tài khoản của tôi"
      }
    >
      <State {...data} retry={() => refresh(revision + 1)} />
      {account && (
        <div className="admin-stack account-profile">
          <ServiceCard title="Hồ sơ tài khoản">
            <div className="account-profile-summary">
              <AccountIdentity name={account.fullName} email={account.email} />
              <StatusBadge status={account.status} />
            </div>
            <ServiceFacts
              items={[
                {
                  label: "Điện thoại",
                  value: account.phone || "Chưa cập nhật",
                },
                {
                  label: "Vai trò",
                  value:
                    account.roles
                      .map(
                        (role) =>
                          workspaceRoleNames[role as WorkspaceRole] ?? role,
                      )
                      .join(", ") || "—",
                },
                {
                  label: "Đăng nhập gần nhất",
                  value: account.lastLoginAt
                    ? new Date(account.lastLoginAt).toLocaleString("vi-VN")
                    : "—",
                },
              ]}
            />
          </ServiceCard>
          <ServiceCard title="Bảo mật tài khoản">
            <div className="account-security-row">
              <strong>Mật khẩu đăng nhập</strong>
              <ChangePasswordPanel />
            </div>
          </ServiceCard>
        </div>
      )}
    </Screen>
  );
}
type SiteEdit = {
  site?: Site;
  customerId: string;
  done: () => void;
  close: () => void;
};
function SiteDialog({ site, customerId, done, close }: SiteEdit) {
  const { run, error, busy } = useMutation();
  return (
    <AdminDialog
      className="portal-site-dialog"
      title={site ? "Chỉnh sửa cơ sở" : "Thêm cơ sở"}
      close={close}
      busy={busy}
    >
      <form
        className="admin-stack"
        onSubmit={(event) => {
          event.preventDefault();
          const { name, address, status } = values(event);
          void run(async () => {
            await api.organization(
              site ? `/sites/${site.id}` : `/customers/${customerId}/sites`,
              {
                method: site ? "PATCH" : "POST",
                body: { name, address, ...(site ? { status } : {}) },
              },
            );
            done();
          });
        }}
      >
        {site && (
          <p>
            Mã cơ sở <strong>{site.code}</strong>
          </p>
        )}
        <Field
          label="Tên cơ sở"
          name="name"
          value={site?.name ?? ""}
          required
          max={150}
        />
        <Field
          label="Địa chỉ"
          name="address"
          value={site?.address ?? ""}
          required
          max={2000}
        />
        {site && (
          <label>
            Trạng thái
            <select name="status" defaultValue={site.status}>
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </select>
          </label>
        )}
        {site && (
          <p>
            Hãy thu hồi quyền nhân viên trước. Ngừng hoạt động sẽ thu hồi phân
            công quản lý cơ sở. Lịch sử thiết bị được giữ lại.
          </p>
        )}
        {error && (
          <p role="alert" className="m1-error">
            {error}
          </p>
        )}
        <div className="admin-actions">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={busy}
            onClick={close}
          >
            Hủy
          </button>
          <button
            type="submit"
            className="ws-button ws-button--primary"
            disabled={busy}
          >
            {site ? "Lưu thay đổi" : "Tạo cơ sở"}
          </button>
        </div>
      </form>
    </AdminDialog>
  );
}

export function PortalCompanyPage() {
  const { profile } = useSession();
  const [revision, refresh] = useState(0);
  const tenant =
    profile?.userType === "TENANT_STAFF" && profile.roles.includes("TENANT_ADMIN");
  const id = tenant ? profile.tenantId : profile?.customerId;
  const path = tenant ? "/staff/me/company/profile" : `/customers/${id}`;
  const data = useDirectory<{
    id: string;
    code: string;
    name: string;
    status: string;
    legalName?: string | null;
    contactName?: string | null;
    taxCode: string | null;
    address: string | null;
    email: string | null;
    phone: string | null;
  }>("organization", id ? path : null, revision);
  const company = data.value;
  const admin =
    tenant || profile?.roles.includes("CUSTOMER_ADMIN") ? profile : null;
  const companyEmail = company?.email?.trim();
  const showEmail =
    companyEmail &&
    companyEmail.toLowerCase() !== admin?.email?.trim().toLowerCase();
  return (
    <SetupPage
      title="Thông tin doanh nghiệp"
      className="portal-org portal-company"
      wide
    >
      <State {...data} retry={() => refresh((n) => n + 1)} />
      {!id && <p role="alert">Tài khoản chưa được gắn với doanh nghiệp.</p>}
      {company && company.id === id && (
        <>
          {admin && (
            <section
              className="portal-branch-manager"
              aria-label="Quản trị viên doanh nghiệp"
            >
              <span className="portal-manager-avatar" aria-hidden="true">
                {admin.fullName
                  ?.trim()
                  .split(/\s+/)
                  .slice(-2)
                  .map((part) => part[0])
                  .join("")
                  .toUpperCase()}
              </span>
              <span className="portal-manager-identity">
                <small>Quản trị viên doanh nghiệp</small>
                <span className="portal-manager-name">{admin.fullName}</span>
                <span className="portal-manager-email">{admin.email}</span>
              </span>
              <Link
                className="ws-button ws-button--secondary"
                to={tenant ? "/app/profile" : "/portal/profile"}
              >
                Xem hồ sơ <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </section>
          )}
          <section
            className="branch-profile"
            aria-label="Thông tin doanh nghiệp"
          >
            <header>
              <div>
                <span className="branch-profile__icon">
                  <Building2 size={21} aria-hidden="true" />
                </span>
                <h2>{company.name}</h2>
              </div>
              <StatusBadge status={company.status} />
            </header>
            <dl>
              <div>
                <dt>Mã doanh nghiệp</dt>
                <dd>{company.code}</dd>
              </div>
              <div>
                <dt>Mã số thuế</dt>
                <dd>{company.taxCode || "Chưa cập nhật"}</dd>
              </div>
              <div>
                <dt>Địa chỉ</dt>
                <dd>{company.address || "Chưa cập nhật"}</dd>
              </div>
              <div>
                <dt>Cơ sở</dt>
                <dd>
                  <Link to={tenant ? "/app/organization/branches" : "/portal/locations"}>
                    Xem danh sách <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </dd>
              </div>
            </dl>
            {(company.legalName || company.contactName || company.phone || showEmail) && (
              <dl className="company-contact">
                {company.legalName && (
                  <div>
                    <dt>Tên pháp lý</dt>
                    <dd>{company.legalName}</dd>
                  </div>
                )}
                {company.contactName && (
                  <div>
                    <dt>Người liên hệ</dt>
                    <dd>{company.contactName}</dd>
                  </div>
                )}
                {company.phone && (
                  <div>
                    <dt>Điện thoại doanh nghiệp</dt>
                    <dd>{company.phone}</dd>
                  </div>
                )}
                {showEmail && (
                  <div>
                    <dt>Email doanh nghiệp</dt>
                    <dd>{companyEmail}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>
        </>
      )}
    </SetupPage>
  );
}

export function PortalLocationsPage() {
  const { profile } = useSession();
  const [params] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [editing, setEditing] = useState<Site | "new" | null>(null);
  const [inviting, setInviting] = useState<Site[] | null>(null);
  const activeSiteId = params.get("siteId");
  const canManageUsers = profile?.roles.includes("CUSTOMER_ADMIN") === true;
  const data = useDirectory<Site[]>(
    "organization",
    profile?.customerId
      ? `/customers/${profile.customerId}/branch-directory`
      : null,
    revision,
  );
  const [query, search] = useState("");
  const [status, filter] = useState("");
  const [page, go] = useState(1);
  const keyword = query.trim().toLocaleLowerCase("vi-VN");
  const rows = (data.value ?? []).filter(
    (site) =>
      (!status || site.status === status) &&
      [site.name, site.code, site.address]
        .join(" ")
        .toLocaleLowerCase("vi-VN")
        .includes(keyword),
  );
  const current = Math.min(page, Math.max(1, Math.ceil(rows.length / 20)));
  if (activeSiteId && data.value?.some((site) => site.id === activeSiteId)) {
    return (
      <Navigate
        to={`/portal/locations/${encodeURIComponent(activeSiteId)}${window.location.hash}`}
        replace
      />
    );
  }
  return (
    <SetupPage
      title="Cơ sở"
      className="portal-org portal-branch-page"
      wide
      description="Chọn cơ sở để xem thiết bị, vị trí lắp đặt và nhân viên."
      actions={
        canManageUsers &&
        profile?.customerId && (
          <>
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={!data.value}
              onClick={() => setInviting(data.value)}
            >
              <UserPlus size={16} /> Mời quản lý
            </button>
            <button
              type="button"
              className="ws-button ws-button--primary"
              onClick={() => setEditing("new")}
            >
              <Plus size={16} /> Thêm cơ sở
            </button>
          </>
        )
      }
    >
      {canManageUsers && inviting && (
        <ManagerInviteDialog
          sites={inviting}
          close={() => setInviting(null)}
          changed={() => refresh((n) => n + 1)}
        />
      )}
      {canManageUsers && profile?.customerId && editing && (
        <SiteDialog
          customerId={profile.customerId}
          site={editing === "new" ? undefined : editing}
          close={() => setEditing(null)}
          done={() => {
            setEditing(null);
            refresh((n) => n + 1);
          }}
        />
      )}
      {!profile?.customerId ? (
        <p role="alert">
          Tài khoản chưa được liên kết với khách hàng. Vui lòng liên hệ quản trị
          viên.
        </p>
      ) : (
        <>
          <State {...data} retry={() => refresh(revision + 1)} />
          {data.value && (
            <section
              className="m1-card registration-directory"
              aria-label="Danh sách cơ sở"
            >
              <TableToolbar
                query={query}
                placeholder="Tìm theo tên, mã cơ sở hoặc địa chỉ…"
                onQuery={(value) => {
                  search(value);
                  go(1);
                }}
                onReset={() => {
                  search("");
                  filter("");
                  go(1);
                }}
              >
                <label>
                  Trạng thái
                  <select
                    value={status}
                    onChange={(event) => {
                      filter(event.target.value);
                      go(1);
                    }}
                  >
                    <option value="">Tất cả</option>
                    <option value="ACTIVE">Hoạt động</option>
                    <option value="INACTIVE">Ngừng hoạt động</option>
                  </select>
                </label>
              </TableToolbar>
              {rows.length ? (
                <div className="ws-table-wrap">
                  <table className="ws-table portal-branch-table">
                    <thead>
                      <tr>
                        <th scope="col">Cơ sở</th>
                        <th scope="col">Địa chỉ</th>
                        <th scope="col">Thiết bị đã lắp đặt</th>
                        {canManageUsers && <th scope="col">Người quản lý</th>}
                        <th scope="col">Trạng thái</th>
                        <th scope="col">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows
                        .slice((current - 1) * 20, current * 20)
                        .map((site) => (
                          <PortalBranch key={site.id} site={site} />
                        ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="registration-directory__empty">
                  {data.value.length
                    ? "Không tìm thấy cơ sở phù hợp."
                    : canManageUsers
                      ? "Chưa có cơ sở được ghi nhận."
                      : "Tài khoản chưa được gắn với cơ sở."}
                </p>
              )}
              {rows.length > 20 && (
                <DirectoryPagination
                  page={current}
                  total={rows.length}
                  label="cơ sở"
                  onChange={go}
                />
              )}
            </section>
          )}
        </>
      )}
    </SetupPage>
  );
}
function PortalBranch({ site }: { site: Site }) {
  const { profile } = useSession();
  const [revision, refresh] = useState(0);
  const installed = useDirectory<Page<EquipmentRecord>>(
    "assetM2",
    `/equipment?siteId=${site.id}&installationDateMissing=NO&pageSize=1`,
    revision,
  );
  const details = `/portal/locations/${encodeURIComponent(site.id)}`;
  return (
    <tr>
      <td>
        <Link className="registration-directory__name" to={details}>
          {site.name}
        </Link>
        <small>{site.code}</small>
      </td>
      <td data-label="Địa chỉ">{site.address || "Chưa có địa chỉ"}</td>
      <td data-label="Thiết bị đã lắp đặt">
        {installed.value ? (
          <strong>{installed.value.total.toLocaleString("vi-VN")}</strong>
        ) : installed.error ? (
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={() => refresh((value) => value + 1)}
          >
            Tải lại số thiết bị
          </button>
        ) : (
          <span role="status" aria-label="Đang tải số thiết bị">
            …
          </span>
        )}
      </td>
      {profile?.roles.includes("CUSTOMER_ADMIN") && (
        <td data-label="Người quản lý">
          <SiteAccounts site={site} />
        </td>
      )}
      <td data-label="Trạng thái">
        <StatusBadge status={site.status} />
      </td>
      <td>
        <div className="portal-branch-actions">
          <Link
            className="row-icon-action"
            to={details}
            title="Xem chi tiết"
            aria-label={`Xem chi tiết ${site.name}`}
          >
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </td>
    </tr>
  );
}

export function ManagedSitePage() {
  const { profile } = useSession();
  const [params] = useSearchParams();
  const openEquipment = ["equipment", "locationId", "q"].some((key) =>
    params.has(key),
  );
  const [revision, refresh] = useState(0);
  const siteId = profile?.customerSiteId;
  const data = useDirectory<Site>(
    "organization",
    siteId ? "/sites/" + siteId : null,
    revision,
  );
  const site = data.value;
  return (
    <SetupPage
      title={site?.name ?? "Cơ sở của tôi"}
      wide
      className="portal-org portal-branch-page portal-branch-page--detail"
    >
      <State {...data} retry={() => refresh((n) => n + 1)} />
      {!siteId && <p role="alert">Tài khoản chưa được phân công cơ sở.</p>}
      {site && site.id === siteId && (
        <div className="admin-stack portal-branch-detail">
          <ServiceSections
            key={site.id}
            initialKey={openEquipment ? "equipment" : undefined}
            items={[
              {
                key: "information",
                label: "Thông tin cơ sở",
                content: <SiteFacts site={site} />,
              },
              {
                key: "equipment",
                label: "Địa điểm & thiết bị",
                content: (
                  <SiteEquipmentPanel site={site} canEditLocations manager />
                ),
              },
              {
                key: "users",
                label: "Nhân sự",
                content: <UsersPage site={site} />,
              },
            ]}
          />
        </div>
      )}
    </SetupPage>
  );
}

export function SiteFacts({
  site,
  onEdit,
  children,
}: {
  site: Site;
  onEdit?: () => void;
  children?: React.ReactNode;
}) {
  return (
    <section className="branch-profile" aria-label="Thông tin cơ sở">
      <header>
        <div>
          <span className="branch-profile__icon">
            <MapPin size={21} aria-hidden="true" />
          </span>
          <h2>Thông tin cơ sở</h2>
        </div>
        {onEdit && (
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={onEdit}
          >
            <Pencil size={16} aria-hidden="true" /> Chỉnh sửa thông tin
          </button>
        )}
      </header>
      <dl>
        <div>
          <dt>Mã cơ sở</dt>
          <dd>{site.code}</dd>
        </div>
        <div>
          <dt>Tên cơ sở</dt>
          <dd>{site.name}</dd>
        </div>
        <div>
          <dt>Địa chỉ</dt>
          <dd>{site.address || "Chưa cập nhật"}</dd>
        </div>
        <div>
          <dt>Trạng thái</dt>
          <dd>
            <StatusBadge status={site.status} />
          </dd>
        </div>
      </dl>
      {children}
    </section>
  );
}

function SiteEquipmentPanel({
  site,
  canEditLocations,
  manager = false,
}: {
  site: Site;
  canEditLocations: boolean;
  manager?: boolean;
}) {
  const [params] = useSearchParams();
  const [revision, refresh] = useState(0);
  const [equipmentParams, setEquipmentParams] = useState(() => {
    const initial = new URLSearchParams({ siteId: site.id });
    for (const key of ["q", "locationId"]) {
      const value = params.get(key);
      if (manager && value) initial.set(key, value);
    }
    return initial;
  });
  const equipmentSection = useRef<HTMLDivElement>(null);
  function selectLocation(locationId: string) {
    const next = new URLSearchParams(equipmentParams);
    next.set("siteId", site.id);
    next.set("locationId", locationId);
    next.delete("page");
    setEquipmentParams(next);
    equipmentSection.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }
  const equipmentId = manager && params.get("equipment");
  if (equipmentId) return <SiteEquipment key={equipmentId} id={equipmentId} />;
  return (
    <div className="sd-stack">
      <ServiceCard
        title="Địa điểm đặt thiết bị"
        description="Chọn vị trí để lọc danh sách thiết bị bên dưới."
        actions={
          canEditLocations &&
          site.status === "ACTIVE" && (
            <SiteLocations
              siteId={site.id}
              changed={() => refresh((n) => n + 1)}
            />
          )
        }
      >
        <SiteLocationContents
          key={revision}
          siteId={site.id}
          selectedLocationId={equipmentParams.get("locationId") ?? ""}
          onSelectLocation={selectLocation}
        />
      </ServiceCard>
      <div ref={equipmentSection} className="customer-dossier__equipment">
        <EquipmentDirectory
          site={site}
          revision={revision}
          embeddedView={{
            params: equipmentParams,
            onChange: setEquipmentParams,
          }}
        />
      </div>
    </div>
  );
}

export function PortalBranchDetailPage() {
  const [personnelRevision, updatePersonnel] = useState(0);
  const [managerRevision, updateManager] = useState(0);
  const { siteId } = useParams();
  const { profile } = useSession();
  const [revision, refresh] = useState(0);
  const [editing, setEditing] = useState(false);
  const directory = profile?.customerId
    ? `/customers/${profile.customerId}/branch-directory`
    : null;
  const data = useDirectory<Site[]>("organization", directory, revision);
  const site = data.value?.find((row) => row.id === siteId);
  const canManageUsers = profile?.roles.includes("CUSTOMER_ADMIN") === true;
  return (
    <SetupPage
      title={site?.name ?? "Chi tiết cơ sở"}
      className="portal-org portal-branch-page portal-branch-page--detail"
      wide
      back={{ to: "/portal/locations", label: "Về danh sách cơ sở" }}
    >
      <State {...data} retry={() => refresh((value) => value + 1)} />
      {(!directory || (data.value && !site)) && (
        <p className="m1-error" role="alert">
          Không tìm thấy cơ sở trong phạm vi tài khoản.
        </p>
      )}
      {site && (
        <div className="admin-stack portal-branch-detail">
          {canManageUsers && (
            <div className="portal-branch-manager">
              <SiteAccounts
                key={site.id}
                site={site}
                detail
                revision={managerRevision}
                changed={() => updatePersonnel((n) => n + 1)}
              />
            </div>
          )}
          <ServiceSections
            key={site.id}
            items={[
              {
                key: "information",
                label: "Thông tin cơ sở",
                content: (
                  <SiteFacts
                    site={site}
                    onEdit={canManageUsers ? () => setEditing(true) : undefined}
                  />
                ),
              },
              {
                key: "equipment",
                label: "Địa điểm & thiết bị",
                content: (
                  <SiteEquipmentPanel
                    site={site}
                    canEditLocations={canManageUsers}
                  />
                ),
              },
              ...(canManageUsers
                ? [
                    {
                      key: "users",
                      label: "Nhân viên",
                      content: (
                        <UsersPage
                          site={site}
                          personnelRevision={personnelRevision}
                          managerChanged={() => updateManager((n) => n + 1)}
                        />
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {canManageUsers && profile?.customerId && editing && (
            <SiteDialog
              site={site}
              customerId={profile.customerId}
              close={() => setEditing(false)}
              done={() => {
                setEditing(false);
                refresh((n) => n + 1);
              }}
            />
          )}
        </div>
      )}
    </SetupPage>
  );
}
export function UnavailablePage({ type }: { type: "audit" | "settings" }) {
  const { profile } = useSession();
  return (
    <Screen title={type === "audit" ? "Nhật ký kiểm toán" : "Cài đặt"}>
      <section className="m1-card">
        <h2>Chức năng chưa được cung cấp trên web</h2>
        <p>
          {type === "audit"
            ? "Nhật ký quản trị chưa có trang tra cứu trong phiên bản hiện tại."
            : "Phiên bản hiện tại chưa hỗ trợ thay đổi cấu hình tại đây."}
        </p>
        <Link
          to={
            profile?.userType === "PLATFORM_STAFF"
              ? "/admin/dashboard"
              : "/dashboard"
          }
        >
          Về tổng quan
        </Link>
      </section>
    </Screen>
  );
}
