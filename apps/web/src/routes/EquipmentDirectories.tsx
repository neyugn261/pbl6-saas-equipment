import { SiteBranchRouting } from "../features/workspace/BranchManagement";
import EquipmentDirectory from "../features/equipment/EquipmentDirectory";
import SiteLocationTree from "../features/workspace/LocationTreeView";
import TableToolbar from "../features/workspace/TableToolbar";
import CustomerOverview from "../features/workspace/CustomerOverview";
import DirectoryExport from "../components/DirectoryExport";
import { api } from "../api/client";
import {
  ServiceCard,
  ServiceSections,
  ServiceFacts,
} from "../features/workspace/ServiceDetailUI";
import { DataState, EmptyState } from "../features/workspace/WorkspaceUI";
import CustomerServicePanel from "../features/workspace/CustomerServicePanel";
import { useRef, useState } from "react";
import { ArrowRight, Eye, MapPin } from "lucide-react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useSession } from "../auth/session";
import { StatusBadge } from "../components/Badges";
import type { Page } from "../types/domain";
import {
  DirectoryPagination,
  LoadState,
  QuickForm,
  SetupPage,
} from "./registration-shared";
import type {
  ImportedRepresentative,
  RepresentativeReadiness,
} from "./CustomerRepresentative";
import {
  type DirectoryRow,
  setupRoles,
  useDirectory,
} from "./registration-data";
import "./equipment-registration.css";
import "./customer-dossier.css";

export function CustomerDirectoryPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") || "",
    status = params.get("status") || "";
  const page = Math.max(1, Number(params.get("page")) || 1);
  function filter(values: Record<string, string>) {
    const next = new URLSearchParams(params);
    next.delete("page");
    Object.entries(values).forEach(([key, value]) =>
      value ? next.set(key, value) : next.delete(key),
    );
    setParams(next, { replace: true });
  }
  const state = useDirectory<Page<DirectoryRow>>(
    "organization",
    `/customers?page=${page}&pageSize=20&q=${encodeURIComponent(q)}${status ? `&status=${status}` : ""}`,
  );
  async function exportCounts(rows: Record<string, unknown>[]) {
    const ids = rows.map((x) => x.id).join(",");
    const [equipment, requests] = await Promise.all([
      api.assetM2<
        Record<string, { equipmentCount: number; inWarranty: number }>
      >("/equipment/customer-counts?ids=" + ids),
      api.requestsLive<
        Record<string, { openCount: number; lastRequestAt: string | null }>
      >("/service-requests/reports/customers?ids=" + ids),
    ]);
    return rows.map((row) => ({
      ...row,
      ...equipment[String(row.id)],
      ...requests[String(row.id)],
    }));
  }
  const ids = state.value?.items.map((x) => x.id).join(",");
  const counts = useDirectory<
    Record<string, { equipmentCount: number; inWarranty: number }>
  >("assetM2", ids ? "/equipment/customer-counts?ids=" + ids : null);
  const requests = useDirectory<
    Record<string, { openCount: number; lastRequestAt: string | null }>
  >(
    "requestsLive",
    ids ? "/service-requests/reports/customers?ids=" + ids : null,
  );
  return (
    <SetupPage
      title="Khách hàng"
      description="Doanh nghiệp đang sử dụng thiết bị và các địa điểm được phục vụ."
    >
      <section className="m1-card registration-directory">
        <TableToolbar
          query={q}
          onQuery={(value) => filter({ q: value })}
          placeholder="Tìm tên hoặc mã khách hàng…"
          onReset={() => setParams({})}
        >
          <label>
            Trạng thái
            <select
              value={status}
              onChange={(event) => filter({ status: event.target.value })}
            >
              <option value="">Tất cả</option>
              <option value="ACTIVE">Đang hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </select>
          </label>
          <DirectoryExport
            area="organization"
            path={`/customers?q=${encodeURIComponent(q)}${status ? "&status=" + status : ""}`}
            filename="khach-hang"
            enrich={exportCounts}
            columns={[
              { key: "siteCount", label: "Số cơ sở" },
              { key: "equipmentCount", label: "Số thiết bị" },
              { key: "inWarranty", label: "Còn bảo hành" },
              { key: "openCount", label: "Yêu cầu đang mở" },
              { key: "lastRequestAt", label: "Lần gửi yêu cầu gần nhất" },
              { key: "code", label: "Mã khách hàng" },
              { key: "name", label: "Tên khách hàng" },
              { key: "taxCode", label: "Mã số thuế" },
              { key: "address", label: "Địa chỉ" },
              { key: "email", label: "Email" },
              { key: "phone", label: "Điện thoại" },
              { key: "status", label: "Trạng thái" },
            ]}
          />
        </TableToolbar>
        <LoadState {...state} />
        {state.value && (
          <>
            <div className="registration-directory__table">
              <table>
                <thead>
                  <tr>
                    <th>Khách hàng</th>
                    <th>Liên hệ</th>
                    <th>Địa chỉ / mã số thuế</th>
                    <th>Cơ sở / thiết bị</th>
                    <th>Dịch vụ đang mở</th>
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
                      <td>
                        {row.email || "Chưa có email"}
                        <small>{row.phone || "Chưa có số điện thoại"}</small>
                      </td>
                      <td>
                        {row.address || "Chưa ghi nhận địa chỉ"}
                        <small>
                          {row.taxCode || "Chưa ghi nhận mã số thuế"}
                        </small>
                      </td>
                      <td>
                        {row.siteCount ?? "—"} cơ sở
                        <small>
                          {counts.value?.[row.id]?.equipmentCount ?? "—"} thiết
                          bị · {counts.value?.[row.id]?.inWarranty ?? "—"} còn
                          bảo hành
                        </small>
                        {counts.error && (
                          <small>Chưa tải được số liệu thiết bị</small>
                        )}
                      </td>
                      <td>
                        <Link to={`/app/service-requests?customerId=${row.id}`}>
                          {requests.value?.[row.id]?.openCount ?? "—"} yêu cầu
                        </Link>
                        <small>
                          {requests.value?.[row.id]?.lastRequestAt
                            ? "Gần nhất " +
                              new Date(
                                requests.value[row.id].lastRequestAt!,
                              ).toLocaleDateString("vi-VN")
                            : "Chưa ghi nhận yêu cầu"}
                        </small>
                        {requests.error && (
                          <small>Chưa tải được số liệu dịch vụ</small>
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          status={row.status || "INACTIVE"}
                          label={
                            row.status === "ACTIVE"
                              ? "Đang hoạt động"
                              : "Ngừng hoạt động"
                          }
                        />
                      </td>
                      <td className="customer-directory__action">
                        <Link
                          className="row-icon-action"
                          to={`/app/customers/${row.id}`}
                          title="Xem chi tiết"
                          aria-label={`Xem chi tiết khách hàng ${row.name}`}
                        >
                          <Eye size={17} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {state.value.items.length === 0 && (
              <p className="registration-directory__empty">
                Chưa có khách hàng phù hợp.
              </p>
            )}
            <DirectoryPagination
              page={page}
              total={state.value.total}
              label="khách hàng"
              onChange={(value) => {
                const next = new URLSearchParams(params);
                next.set("page", String(value));
                setParams(next);
              }}
            />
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
  const [equipmentParams, setEquipmentParams] = useState(
    () => new URLSearchParams(),
  );
  const equipmentSection = useRef<HTMLDivElement>(null);
  function selectLocation(siteId: string, locationId: string) {
    const next = new URLSearchParams(equipmentParams);
    next.set("siteId", siteId);
    if (locationId) next.set("locationId", locationId);
    else next.delete("locationId");
    next.delete("page");
    setEquipmentParams(next);
    equipmentSection.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  }
  const [form, setForm] = useState<{
    kind: "customer";
    row: DirectoryRow;
  } | null>(null);
  const customerPath = id ? `/customers/${id}` : null;
  const state = useDirectory<DirectoryRow>(
    "organization",
    customerPath,
    revision,
  );
  const customer = state.value;
  const manage = profile?.roles.some((role) => setupRoles.includes(role));
  const isTenantAdmin = profile?.roles.includes("TENANT_ADMIN");
  const refresh = () => setRevision((value) => value + 1);
  const formPath = form ? customerPath : null;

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
          <ServiceSections
            items={[
              {
                key: "overview",
                label: "Tổng quan",
                content: (
                  <div className="sd-stack">
                    <CustomerOverview customerId={id} revision={revision} />
                    <div className="sd-columns customer-dossier__profile">
                      <ServiceCard
                        title="Thông tin doanh nghiệp"
                        actions={
                          manage && (
                            <button
                              type="button"
                              className="ws-button ws-button--secondary"
                              onClick={() =>
                                setForm({ kind: "customer", row: customer })
                              }
                            >
                              Chỉnh sửa
                            </button>
                          )
                        }
                      >
                        <ServiceFacts
                          items={[
                            {
                              label: "Mã khách hàng",
                              value: customer.code || "—",
                            },
                            {
                              label: "Mã số thuế",
                              value: customer.taxCode || "—",
                            },
                            {
                              label: "Địa chỉ",
                              value: customer.address || "—",
                            },
                          ]}
                        />
                      </ServiceCard>
                      {profile?.userType === "TENANT_STAFF" && (
                        <CustomerAdministrators
                          customerId={id}
                          canManage={Boolean(isTenantAdmin)}
                        />
                      )}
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
                      routeBranch={Boolean(isTenantAdmin)}
                      onSelectLocation={selectLocation}
                      selectedLocationId={
                        equipmentParams.get("locationId") ?? ""
                      }
                      selectedSiteId={equipmentParams.get("siteId") ?? ""}
                    />
                    <div
                      ref={equipmentSection}
                      className="customer-dossier__equipment"
                    >
                      <EquipmentDirectory
                        customer={customer}
                        revision={revision}
                        embeddedView={{
                          params: equipmentParams,
                          onChange: setEquipmentParams,
                        }}
                      />
                    </div>
                  </div>
                ),
              },
              {
                key: "services",
                label: "Yêu cầu & lệnh",
                content: <CustomerServicePanel customerId={id} />,
              },
            ]}
          />
        )}
        {form && formPath && (
          <QuickForm
            key={`${form.kind}:${form.row.id}`}
            kind={form.kind}
            path={formPath}
            initial={form.row}
            onSaved={() => {
              setForm(null);
              refresh();
            }}
            onCancel={() => setForm(null)}
          />
        )}
      </div>
    </SetupPage>
  );
}

function CustomerStatus({ status }: { status?: string }) {
  return (
    <StatusBadge
      status={status || "INACTIVE"}
      label={status === "ACTIVE" ? "Đang hoạt động" : "Ngừng hoạt động"}
    />
  );
}

function CustomerSites({
  customerId,
  revision,
  routeBranch,
  onSelectLocation,
  selectedLocationId,
  selectedSiteId,
}: {
  customerId: string;
  revision: number;
  routeBranch: boolean;
  onSelectLocation: (siteId: string, locationId: string) => void;
  selectedLocationId: string;
  selectedSiteId: string;
}) {
  const [refreshCount, setRefreshCount] = useState(0);
  const refreshSites = () => setRefreshCount((value) => value + 1);
  const sites = useDirectory<DirectoryRow[]>(
    "organization",
    `/customers/${customerId}/sites`,
    revision + refreshCount,
  );
  return (
    <ServiceCard title="Địa điểm đặt thiết bị" flushBody>
      <DataState {...sites} retry={refreshSites}>
        {sites.value?.length ? (
          <ul className="customer-dossier__sites">
            {sites.value.map((row) => (
              <li key={row.id}>
                <div className="customer-dossier__site-head">
                  <div className="customer-dossier__site-identity">
                    <span className="customer-dossier__site-icon">
                      <MapPin size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <div className="customer-dossier__site-title">
                        <h3>
                          <button
                            type="button"
                            className="customer-dossier__site-select"
                            aria-pressed={
                              selectedSiteId === row.id && !selectedLocationId
                            }
                            onClick={() => onSelectLocation(row.id, "")}
                          >
                            {row.name}
                          </button>
                        </h3>
                        {row.code && <small>{row.code}</small>}
                      </div>
                      <p>{row.address || "Chưa có địa chỉ"}</p>
                    </div>
                  </div>
                  <CustomerStatus status={row.status} />
                </div>
                <div className="customer-dossier__site-details">
                  <SiteLocationTree
                    occupiedOnly
                    siteId={row.id}
                    selectedLocationId={
                      selectedSiteId === row.id ? selectedLocationId : ""
                    }
                    onSelectLocation={(locationId) =>
                      onSelectLocation(row.id, locationId)
                    }
                  />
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
        ) : (
          <EmptyState
            title="Chưa có địa điểm"
            description="Địa điểm sẽ xuất hiện sau khi được ghi nhận trong hồ sơ đăng ký thiết bị."
          />
        )}
      </DataState>
    </ServiceCard>
  );
}

function CustomerAdministrators({
  customerId,
  canManage,
}: {
  customerId: string;
  canManage: boolean;
}) {
  const [retry, setRetry] = useState(0);
  const accounts = useDirectory<RepresentativeReadiness>(
    "organization",
    `/customers/${customerId}/representatives`,
    retry,
  );
  const administrators = accounts.value?.representatives ?? [];
  const candidates = useDirectory<ImportedRepresentative>(
    "assetM2",
    accounts.value && !administrators.length
      ? `/seller-intake/customers/${customerId}/representative`
      : null,
    retry,
  );
  const contacts = useDirectory<(DirectoryRow & { isPrimary: boolean })[]>(
    "organization",
    candidates.value?.imported && !candidates.value.customerAdmin
      ? `/customers/${customerId}/contacts`
      : null,
    retry,
  );
  const declared = candidates.value?.customerAdmin;
  const suggested =
    declared ?? contacts.value?.find((row) => row.isPrimary && row.email);
  return (
    <ServiceCard title="Quản trị viên khách hàng">
      <DataState {...accounts} retry={() => setRetry((value) => value + 1)}>
        {administrators.length ? (
          <ul className="m2-linked-list customer-dossier__admins">
            {administrators.map((account) => (
              <li key={account.id}>
                <div>
                  <strong>{account.fullName}</strong>
                  <p>
                    <a
                      className="ws-text-link"
                      href={`mailto:${account.email}`}
                    >
                      {account.email}
                    </a>
                  </p>
                </div>
                <StatusBadge status={account.status} />
              </li>
            ))}
          </ul>
        ) : (
          <DataState
            loading={candidates.loading || contacts.loading}
            error={candidates.error || contacts.error}
            retry={() => setRetry((value) => value + 1)}
          >
            {suggested ? (
              <div>
                <strong>{suggested.name}</strong>
                <p>
                  <a
                    className="ws-text-link"
                    href={`mailto:${suggested.email}`}
                  >
                    {suggested.email}
                  </a>
                </p>
                <small>
                  {declared
                    ? "Đại diện theo file nhập"
                    : "Liên hệ bàn giao theo file nhập"}{" "}
                  · Chưa có tài khoản được gắn
                </small>
              </div>
            ) : (
              <p>Chưa có quản trị viên được gắn với khách hàng.</p>
            )}
          </DataState>
        )}
      </DataState>
      {canManage && (
        <Link
          className="ws-text-link customer-dossier__representative"
          to={`/app/organization/customers/${customerId}/representative`}
        >
          Quản lý tài khoản đại diện <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </ServiceCard>
  );
}
