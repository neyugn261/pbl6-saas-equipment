import { SiteBranchRouting } from "../features/workspace/BranchManagement";
import EquipmentDirectory from "../features/equipment/EquipmentDirectory";
import SiteLocationTree from '../features/workspace/LocationTreeView';
import TableToolbar from '../features/workspace/TableToolbar';
import CustomerOverview, { CustomerMaintenance } from '../features/workspace/CustomerOverview';
import {
  ServiceCard,
  ServiceSections,
  ServiceFacts,
} from "../features/workspace/ServiceDetailUI";
import { DataState, EmptyState } from "../features/workspace/WorkspaceUI";
import CustomerServicePanel from "../features/workspace/CustomerServicePanel";
import { useState, type FormEvent } from "react";
import { ArrowRight, Ban, CircleCheck, Eye, MapPin, Pencil, Plus } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "../api/client";
import { useSession } from "../auth/session";
import { StatusBadge } from "../components/Badges";
import type { Page } from "../types/domain";
import { DirectoryPagination, LoadState, QuickForm, SetupPage } from "./registration-shared";
import { AdminDialog } from "./administration-ui";
import type { ImportedRepresentative, RepresentativeReadiness } from "./CustomerRepresentative";
import {
  type DirectoryRow,
  errorText,
  setupRoles,
  useDirectory,
} from "./registration-data";
import "./equipment-registration.css";
import "./customer-dossier.css";

export function CustomerDirectoryPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') || '', status = params.get('status') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  function filter(values: Record<string, string>) {
    const next = new URLSearchParams(params); next.delete('page');
    Object.entries(values).forEach(([key, value]) => value ? next.set(key, value) : next.delete(key));
    setParams(next, { replace: true });
  }
  const state = useDirectory<Page<DirectoryRow>>(
    "organization",
    `/customers?page=${page}&pageSize=20&q=${encodeURIComponent(q)}${status ? `&status=${status}` : ''}`,
  );
  return (
    <SetupPage
      title="Khách hàng"
      description="Doanh nghiệp đang sử dụng thiết bị và các địa điểm được phục vụ."
    >
      <section className="m1-card registration-directory">
        <TableToolbar query={q} onQuery={value => filter({ q: value })} placeholder="Tìm tên hoặc mã khách hàng…" onReset={() => setParams({})}>
          <label>Trạng thái<select value={status} onChange={event => filter({ status: event.target.value })}><option value="">Tất cả</option><option value="ACTIVE">Đang hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option></select></label>
        </TableToolbar>
        <LoadState {...state} />
        {state.value && (
          <>
            <div className="registration-directory__table"><table>
              <thead>
                <tr>
                  <th>Khách hàng</th>
                  <th>Liên hệ</th>
                  <th>Trạng thái</th>
                  <th className="customer-directory__action">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {state.value.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/app/customers/${row.id}`}>{row.name}</Link>
                      <small>{row.code}</small>
                    </td>
                    <td>{row.email || row.phone || "Chưa có"}</td>
                    <td><StatusBadge status={row.status || "INACTIVE"} label={row.status === "ACTIVE" ? "Đang hoạt động" : "Ngừng hoạt động"} /></td>
                    <td className="customer-directory__action">
                      <Link className="row-icon-action" to={`/app/customers/${row.id}`} title="Xem chi tiết" aria-label={`Xem chi tiết khách hàng ${row.name}`}>
                        <Eye size={17} aria-hidden="true" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            {state.value.items.length === 0 && (
              <p className="registration-directory__empty">Chưa có khách hàng phù hợp.</p>
            )}
            <DirectoryPagination page={page} total={state.value.total} label="khách hàng" onChange={value => { const next = new URLSearchParams(params); next.set('page', String(value)); setParams(next); }} />
          </>
        )}
      </section>
    </SetupPage>
  );
}
export function CustomerWorkspacePage() {
  const { id } = useParams();
  return <CustomerWorkspace key={id} id={id} />;
}

function CustomerWorkspace({ id }: { id?: string }) {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0);
  const [form, setForm] = useState<
    { kind: "customer" | "site"; row: DirectoryRow } | null
  >(null);
  const customerPath = id ? `/customers/${id}` : null;
  const state = useDirectory<DirectoryRow>("organization", customerPath, revision);
  const customer = state.value;
  const manage = profile?.roles.some(role => setupRoles.includes(role));
  const isTenantAdmin = profile?.roles.includes("TENANT_ADMIN");
  const refresh = () => setRevision(value => value + 1);
  const formPath = form?.kind === "customer"
    ? customerPath
    : form?.kind === "site"
      ? `/sites/${form.row.id}`
      : null;

  return (
    <SetupPage
      wide
      title={customer?.name || "Chi tiết khách hàng"}
      back={{ to: "/app/customers", label: "Về danh sách khách hàng" }}
      actions={customer && <CustomerStatus status={customer.status} />}
    >
      <div className="customer-dossier">
        <LoadState {...state} />
        {customer && id && (
          <ServiceSections items={[
            {
              key: "overview",
              label: "Tổng quan",
              content: (
                <div className="sd-stack">
                  <CustomerOverview customerId={id} revision={revision} />
                  <div className="sd-columns customer-dossier__profile">
                    <ServiceCard
                      title="Thông tin doanh nghiệp"
                      actions={manage && (
                        <button type="button" className="ws-button ws-button--secondary" onClick={() => setForm({ kind: "customer", row: customer })}>
                          Chỉnh sửa
                        </button>
                      )}
                    >
                      <ServiceFacts items={[
                        { label: "Mã khách hàng", value: customer.code || "—" },
                        { label: "Mã số thuế", value: customer.taxCode || "—" },
                        { label: "Địa chỉ", value: customer.address || "—" },
                      ]} />
                    </ServiceCard>
                    {profile?.userType === "TENANT_STAFF" && <CustomerAdministrators customerId={id} canManage={Boolean(isTenantAdmin)} />}
                  </div>
                </div>
              ),
            },
            {
              key: "sites",
              label: "Địa điểm & thiết bị",
              content: (
                <div className="sd-stack">
                  <CustomerSites
                    customerId={id}
                    revision={revision}
                    manage={Boolean(manage)}
                    routeBranch={Boolean(isTenantAdmin)}
                    edit={row => setForm({ kind: "site", row })}
                  />
                  <EquipmentDirectory customer={customer} revision={revision} />
                </div>
              ),
            },
            {
              key: "services",
              label: "Yêu cầu & lệnh",
              content: <CustomerServicePanel customerId={id} />,
            },
            {
              key: "maintenance",
              label: "Bảo trì",
              content: <CustomerMaintenance customerId={id} />,
            },
          ]} />
        )}
        {form && formPath && (
          <QuickForm
            key={`${form.kind}:${form.row.id}`}
            kind={form.kind}
            path={formPath}
            initial={form.row}
            onSaved={() => { setForm(null); refresh(); }}
            onCancel={() => setForm(null)}
          />
        )}
      </div>
    </SetupPage>
  );
}

function CustomerStatus({ status }: { status?: string }) {
  return <StatusBadge status={status || "INACTIVE"} label={status === "ACTIVE" ? "Đang hoạt động" : "Ngừng hoạt động"} />;
}

function CustomerSites({ customerId, revision, manage, routeBranch, edit }: {
  customerId: string;
  revision: number;
  manage: boolean;
  routeBranch: boolean;
  edit: (row: DirectoryRow) => void;
}) {
  const [refreshCount, setRefreshCount] = useState(0);
  const refreshSites = () => setRefreshCount(value => value + 1);
  const sites = useDirectory<DirectoryRow[]>("organization", `/customers/${customerId}/sites`, revision + refreshCount);
  return (
    <ServiceCard
      title="Địa điểm đặt thiết bị"
      flushBody
    >
      <DataState {...sites} retry={refreshSites}>
        {sites.value?.length ? (
          <ul className="customer-dossier__sites">
            {sites.value.map(row => (
              <li key={row.id}>
                <div className="customer-dossier__site-head">
                  <div className="customer-dossier__site-identity">
                    <span className="customer-dossier__site-icon"><MapPin size={18} aria-hidden="true" /></span>
                    <div>
                      <div className="customer-dossier__site-title">
                        <h3>{row.name}</h3>
                        {row.code && <small>{row.code}</small>}
                      </div>
                      <p>{row.address || "Chưa có địa chỉ"}</p>
                    </div>
                  </div>
                  <CustomerStatus status={row.status} />
                  {manage && (
                    <button type="button" className="row-icon-action" title="Chỉnh sửa địa điểm" aria-label={`Chỉnh sửa địa điểm ${row.name}`} onClick={() => edit(row)}>
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                  )}
                </div>
                <div className="customer-dossier__site-details">
                  <SiteLocationTree siteId={row.id} />
                  {routeBranch && (
                    <details className="customer-dossier__routing">
                      <summary>Chi nhánh phục vụ</summary>
                      <SiteBranchRouting
                        siteId={row.id}
                        branchId={row.defaultServicingBranchId}
                        onSaved={refreshSites}
                      />
                    </details>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : <EmptyState title="Chưa có địa điểm" description="Địa điểm sẽ xuất hiện sau khi được ghi nhận trong hồ sơ đăng ký thiết bị." />}
      </DataState>
    </ServiceCard>
  );
}

function CustomerAdministrators({ customerId, canManage }: { customerId: string; canManage: boolean }) {
  const [retry, setRetry] = useState(0);
  const accounts = useDirectory<RepresentativeReadiness>("organization", `/customers/${customerId}/representatives`, retry);
  const administrators = accounts.value?.representatives ?? [];
  const candidates = useDirectory<ImportedRepresentative>("assetM2",
    accounts.value && !administrators.length ? `/seller-intake/customers/${customerId}/representative` : null, retry);
  const contacts = useDirectory<(DirectoryRow & { isPrimary: boolean })[]>("organization",
    candidates.value?.imported && !candidates.value.customerAdmin ? `/customers/${customerId}/contacts` : null, retry);
  const declared = candidates.value?.customerAdmin;
  const suggested = declared ?? contacts.value?.find(row => row.isPrimary && row.email);
  return (
    <ServiceCard title="Quản trị viên khách hàng">
      <DataState {...accounts} retry={() => setRetry(value => value + 1)}>
        {administrators.length ? (
          <ul className="m2-linked-list customer-dossier__admins">
            {administrators.map(account => <li key={account.id}>
              <div>
                <strong>{account.fullName}</strong>
                <p><a className="ws-text-link" href={`mailto:${account.email}`}>{account.email}</a></p>
              </div>
              <StatusBadge status={account.status} />
            </li>)}
          </ul>
        ) : (
          <DataState loading={candidates.loading || contacts.loading} error={candidates.error || contacts.error} retry={() => setRetry(value => value + 1)}>
            {suggested ? <div>
              <strong>{suggested.name}</strong>
              <p><a className="ws-text-link" href={`mailto:${suggested.email}`}>{suggested.email}</a></p>
              <small>{declared ? 'Đại diện theo file nhập' : 'Liên hệ bàn giao theo file nhập'} · Chưa có tài khoản được gắn</small>
            </div> : <p>Chưa có quản trị viên được gắn với khách hàng.</p>}
          </DataState>
        )}
      </DataState>
      {canManage && <Link className="ws-text-link customer-dossier__representative" to={`/app/organization/customers/${customerId}/representative`}>
        Quản lý tài khoản đại diện <ArrowRight size={14} aria-hidden="true" />
      </Link>}
    </ServiceCard>
  );
}
const catalogTabs = [
  { key: "manufacturers", label: "Hãng sản xuất", add: "Thêm hãng" },
  { key: "categories", label: "Loại thiết bị", add: "Thêm loại" },
  { key: "models", label: "Model thiết bị", add: "Thêm model" },
] as const;

function CatalogNavigation({ active }: { active: (typeof catalogTabs)[number]['key'] }) {
  return <nav className="registration-catalog-nav" aria-label="Danh mục thiết bị">
    {catalogTabs.map(tab => <Link key={tab.key} to={`/app/equipment-models?view=${tab.key}`} aria-current={active === tab.key ? "page" : undefined}>{tab.label}</Link>)}
  </nav>;
}

export function EquipmentModelsPage() {
  const [params] = useSearchParams();
  const view = catalogTabs.find(tab => tab.key === params.get("view")) ?? catalogTabs[2];
  return view.key === "models"
    ? <EquipmentModelDirectory key={`${params.get('manufacturerId')}:${params.get('categoryId')}`} params={params} />
    : <EquipmentTaxonomyDirectory key={`${view.key}:${params.get('q')}`} kind={view.key} label={view.label} add={view.add} initialQuery={params.get('q') ?? ''} />;
}

function EquipmentTaxonomyDirectory({ kind, label, add, initialQuery }: { kind: "manufacturers" | "categories"; label: string; add: string; initialQuery: string }) {
  const [q, setQ] = useState(initialQuery);
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [creating, setCreating] = useState(false);
  const path = `/equipment-catalog/${kind}`;
  const state = useDirectory<(DirectoryRow & { reviewRequired?: boolean })[]>("assetM2", `${path}?q=${encodeURIComponent(q)}`, revision);
  const entries = state.value ?? [];
  const shown = entries.slice((page - 1) * 20, page * 20);
  const filterKey = kind === "manufacturers" ? "manufacturerId" : "categoryId";
  return (
    <SetupPage title="Danh mục hãng, loại và model thiết bị" actions={
      <button type="button" className="ws-button registration-primary" onClick={() => setCreating(true)}>
        <Plus size={16} aria-hidden="true" />{add}
      </button>
    }>
      <CatalogNavigation active={kind} />
      {creating && <CreateCatalogItem path={path} title={add} close={() => setCreating(false)} onSaved={() => {
        setCreating(false); setQ(""); setPage(1); refresh(value => value + 1);
      }} />}
      <section className="m1-card registration-directory" aria-label={label}>
        <TableToolbar query={q} onQuery={value => { setPage(1); setQ(value); }} placeholder={`Tìm tên hoặc mã ${label.toLowerCase()}…`} />
        {(state.loading || state.error) && <div className="ws-card-body"><LoadState {...state} /></div>}
        {state.value && (shown.length ? <>
          <div className="registration-directory__table" role="region" aria-label={`Bảng ${label.toLowerCase()}`} tabIndex={0}>
            <table>
              <thead><tr><th scope="col">{label}</th><th scope="col">Mã</th><th scope="col">Trạng thái</th><th scope="col">Model</th></tr></thead>
              <tbody>{shown.map(row => <tr key={row.id}>
                <td>{row.name}</td><td>{row.code}</td>
                <td><StatusBadge status={row.status ?? "INACTIVE"} label={row.reviewRequired ? "Cần đối chiếu" : row.status === "ACTIVE" ? "Đang dùng" : "Ngừng dùng"} /></td>
                <td><Link className="registration-catalog-link" to={`/app/equipment-models?${new URLSearchParams({ view: 'models', [filterKey]: row.id, filterName: row.name })}`}>Xem model <ArrowRight size={14} aria-hidden="true" /></Link></td>
              </tr>)}</tbody>
            </table>
          </div>
          <DirectoryPagination page={page} total={entries.length} label={label.toLowerCase()} onChange={setPage} />
        </> : <p className="registration-directory__empty">{q ? "Không tìm thấy kết quả phù hợp." : "Danh mục chưa có dữ liệu."}</p>)}
      </section>
    </SetupPage>
  );
}

function CreateCatalogItem({ path, title, close, onSaved }: { path: string; title: string; close: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "").trim();
    const name = String(data.get("name") ?? "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,49}$/.test(code) || !name) {
      setError("Nhập tên và mã hợp lệ. Mã bắt đầu bằng chữ hoặc số và có thể chứa dấu chấm, gạch dưới hoặc gạch ngang.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.assetM2(path, { method: "POST", body: { code, name } });
      onSaved();
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AdminDialog title={title} close={close} busy={busy}>
      <form className="live-form" onSubmit={event => void submit(event)}>
        <label>Mã <input name="code" required maxLength={50} /></label>
        <label>Tên <input name="name" required maxLength={150} /></label>
        {error && <p className="m1-error" role="alert">{error}</p>}
        <div className="ws-form-actions">
          <button type="button" className="ws-button ws-button--secondary" onClick={close} disabled={busy}>Hủy</button>
          <button className="ws-button" disabled={busy}>{busy ? "Đang lưu…" : "Lưu"}</button>
        </div>
      </form>
    </AdminDialog>
  );
}

function EquipmentModelDirectory({ params }: { params: URLSearchParams }) {
  const [q, setQ] = useState(""),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const [creating, setCreating] = useState(false),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const query = new URLSearchParams({ page: String(page), pageSize: "20", q });
  for (const key of ['manufacturerId', 'categoryId']) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const state = useDirectory<Page<DirectoryRow & { manufacturerName?: string; category?: string; categoryName?: string }>>(
    "assetM2", `/equipment-models?${query}`, revision,
  );
  async function toggle(row: DirectoryRow) {
    const active = row.status === "ACTIVE";
    const prompt = active
      ? `Ngừng dùng model ${row.name}? Model sẽ bị ẩn khi chọn cho thiết bị mới. Hồ sơ nháp dùng chính sách model phải chờ kích hoạt lại để tiếp tục. Thiết bị đã ghi nhận và hồ sơ đã gửi vẫn được giữ lại.`
      : `Kích hoạt model ${row.name} để có thể chọn lại khi đăng ký thiết bị?`;
    if (busy || !window.confirm(prompt)) return;
    setBusy(true);
    setError("");
    try {
      await api.assetM2(`/equipment-models/${row.id}`, {
        method: "PATCH",
        body: { status: active ? "INACTIVE" : "ACTIVE" },
      });
      setRevision((v) => v + 1);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <SetupPage
      title="Danh mục hãng, loại và model thiết bị"
      actions={
        <button
          type="button"
          className="ws-button registration-primary"
          onClick={() => setCreating(true)}
        >
          <Plus size={16} aria-hidden="true" />
          Thêm model
        </button>
      }
    >
      <CatalogNavigation active="models" />
      {creating && (
        <QuickForm
          kind="model"
          path="/equipment-models"
          onSaved={() => {
            setCreating(false);
            setRevision((v) => v + 1);
          }}
          onCancel={() => setCreating(false)}
        />
      )}
      <section className="m1-card registration-directory" aria-label="Danh mục model thiết bị">
        {(query.has('manufacturerId') || query.has('categoryId')) && <div className="registration-catalog-filter">
          <span>{query.has('manufacturerId') ? 'Hãng' : 'Loại'} · {params.get('filterName') || 'Đang lọc'}</span>
          <Link to="/app/equipment-models?view=models">Bỏ lọc</Link>
        </div>}
        <TableToolbar
          query={q}
          onQuery={(value) => {
            setPage(1);
            setQ(value);
          }}
          placeholder="Tìm tên, mã model, hãng hoặc loại…"
        />
        {(state.loading || state.error || error) && (
          <div className="ws-card-body">
            <LoadState {...state} />
            {error && <p className="m1-error" role="alert">{error}</p>}
          </div>
        )}
        {state.value && (
          <>
            {state.value.items.length > 0 ? (
              <div className="registration-directory__table" role="region" aria-label="Bảng danh mục model" tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Tên model</th>
                      <th scope="col">Mã model</th>
                      <th scope="col">Hãng sản xuất</th>
                      <th scope="col">Loại thiết bị</th>
                      <th scope="col">Số thiết bị</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.value.items.map((row) => {
                      const modelPath = `/app/equipment-models/${row.id}`;
                      const active = row.status === "ACTIVE";
                      const availabilityAction = active ? "Ngừng dùng" : "Kích hoạt";
                      return (
                        <tr key={row.id}>
                          <td><Link to={modelPath}>{row.name}</Link></td>
                          <td>{row.modelCode || "—"}</td>
                          <td>{row.manufacturerName || row.manufacturer || "—"}</td>
                          <td>{row.categoryName || row.category || "—"}</td>
                          <td>{row.equipmentCount ?? "—"}</td>
                          <td>
                            <StatusBadge status={active ? "ACTIVE" : "INACTIVE"} label={active ? "Đang dùng" : "Ngừng dùng"} />
                          </td>
                          <td>
                            <div className="registration-actions model-row-actions">
                              <Link
                                to={modelPath}
                                className="model-row-action"
                                title="Xem chi tiết / Chính sách"
                                aria-label={`Xem chi tiết và chính sách của ${row.name}`}
                              >
                                <Eye size={16} aria-hidden="true" />
                              </Link>
                              <button
                                type="button"
                                className={`model-row-action${active ? " model-row-action--deactivate" : ""}`}
                                title={availabilityAction}
                                aria-label={`${availabilityAction} model ${row.name}`}
                                disabled={busy}
                                onClick={() => void toggle(row)}
                              >
                                {active ? <Ban size={16} aria-hidden="true" /> : <CircleCheck size={16} aria-hidden="true" />}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="registration-directory__empty">
                {q ? "Không tìm thấy model phù hợp." : "Danh mục chưa có model thiết bị."}
              </p>
            )}
            {state.value.total > 0 && (
              <DirectoryPagination page={page} total={state.value.total} label="model" onChange={setPage} />
            )}
          </>
        )}
      </section>
    </SetupPage>
  );
}
