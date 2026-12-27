import { PlatformUpgradeQueue } from "../features/platform/SubscriptionUpgrade";
import TenantOverview from "../features/workspace/TenantOverview";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  Building2,
  CalendarClock,
  Mail,
  Plus,
  type LucideIcon,
} from "lucide-react";
import { ServiceCard } from "../features/workspace/ServiceDetailUI";
import type { Page } from "../types/domain";
import { Pager, Screen, State } from "./administration-ui";
import { useDirectory } from "./registration-data";
import { ContractRows } from "./TenantContracts";
import { contractStatuses, type TenantContract } from "./tenant-contract-data";
import { AdminAccountRows, type TenantAdmin } from "./TenantProvisioning";
import { PlatformMetrics } from "../features/platform/PlatformPages";

const pageQuery = (page: number) => `page=${page}&pageSize=20`;

function QueueLink({
  to,
  label,
  total,
  icon: Icon,
  selected,
}: {
  to: string;
  label: string;
  total?: number;
  icon: LucideIcon;
  selected?: boolean;
}) {
  return (
    <Link
      className="ws-stat admin-queue-link"
      to={to}
      aria-current={selected ? "page" : undefined}
    >
      <span className="ws-stat-top">
        <span>{label}</span>
        <span className="ws-stat-icon">
          <Icon size={17} aria-hidden="true" />
        </span>
      </span>
      <span className="admin-queue-value">
        <strong>{total ?? "—"}</strong>
        <ArrowRight size={16} aria-hidden="true" />
      </span>
    </Link>
  );
}

export function PlatformAdministrationDashboard() {
  const [query, setQuery] = useSearchParams();
  const [revision, refresh] = useState(0);
  const q = query.get("queue");
  const queue = q === "contracts" || q === "invitations" ? q : "activation";
  const requestedPage = Number(query.get("page"));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const input = query.get("status");
  const status =
    input && Object.hasOwn(contractStatuses, input) ? input : "EXPIRING";
  const activation = useDirectory<Page<{ tenantId: string; code: string }>>(
    "identity",
    `/platform/provisioning/awaiting-activation?${pageQuery(queue === "activation" ? page : 1)}`,
    revision,
  );
  const invitations = useDirectory<Page<TenantAdmin>>(
    "identity",
    `/platform/provisioning/invitations?${pageQuery(queue === "invitations" ? page : 1)}`,
    revision,
  );
  const expiry = useDirectory<Page<TenantContract>>(
    "organization",
    "/tenant-contracts?pageSize=1&status=EXPIRING",
    revision,
  );
  const requests = useDirectory<
    Page<{ id: string; reference: string; legalName: string; status: string }>
  >(
    "organization",
    "/platform/subscription-requests/attention?page=1&pageSize=5",
    revision,
  );
  const contracts = useDirectory<Page<TenantContract>>(
    "organization",
    queue === "contracts"
      ? `/tenant-contracts?${pageQuery(page)}&status=${status}`
      : null,
    revision,
  );
  const selected =
    queue === "contracts"
      ? contracts
      : queue === "invitations"
        ? invitations
        : activation;
  const reload = () => refresh((value) => value + 1);
  return (
    <Screen
      title="Tổng quan nền tảng"
      actions={
        <Link className="ws-button" to="/admin/tenants/new">
          <Plus size={16} /> Thêm doanh nghiệp
        </Link>
      }
    >
      <PlatformMetrics />
      <PlatformUpgradeQueue />
      <ServiceCard
        title="Đăng ký cần tiếp nhận / xác minh"
        actions={
          <Link className="ws-text-link" to="/admin/registration-requests">
            Xem toàn bộ {requests.value ? `(${requests.value.total})` : ""} →
          </Link>
        }
      >
        <State {...requests} retry={reload} />
        {requests.value &&
          (requests.value.items.length ? (
            <ul className="admin-work-list">
              {requests.value.items.map((row) => (
                <li key={row.id}>
                  <div>
                    <Link to={`/admin/registration-requests/${row.id}`}>
                      {row.legalName}
                    </Link>
                    <small>{row.reference}</small>
                  </div>
                  <span className="platform-state">
                    {row.status === "PENDING"
                      ? "Chờ tiếp nhận"
                      : "Đang xác minh"}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p>Không có đăng ký đang chờ xử lý.</p>
          ))}
      </ServiceCard>
      <nav
        className="admin-queues admin-queues--platform"
        aria-label="Việc quản trị nền tảng"
      >
        <QueueLink
          to="/admin?queue=activation"
          label="Doanh nghiệp chờ kích hoạt"
          total={activation.value?.total}
          icon={Building2}
          selected={queue === "activation"}
        />
        <QueueLink
          to="/admin?queue=contracts&status=EXPIRING"
          label="Hợp đồng sắp hết hạn"
          total={expiry.value?.total}
          icon={CalendarClock}
          selected={queue === "contracts" && status === "EXPIRING"}
        />
        <QueueLink
          to="/admin?queue=invitations"
          label="Lời mời chưa kích hoạt"
          total={invitations.value?.total}
          icon={Mail}
          selected={queue === "invitations"}
        />
      </nav>
      <ServiceCard
        title={
          queue === "activation"
            ? "Doanh nghiệp chờ kích hoạt"
            : queue === "invitations"
              ? "Lời mời chưa kích hoạt"
              : "Hợp đồng sử dụng PBL6"
        }
        flushBody={queue === "contracts"}
        actions={
          queue === "contracts" && (
            <div className="admin-filter">
              <select
                aria-label="Trạng thái hợp đồng"
                value={status}
                onChange={(e) => setQuery({ queue, status: e.target.value })}
              >
                {Object.entries(contractStatuses).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          )
        }
      >
        {queue === "contracts" ? (
          (selected.loading || selected.error) && (
            <div className="contract-panel-inset">
              <State {...selected} retry={reload} />
            </div>
          )
        ) : (
          <State {...selected} retry={reload} />
        )}
        {queue === "activation" &&
          activation.value &&
          (activation.value.items.length ? (
            <ul className="admin-work-list">
              {activation.value.items.map((row) => (
                <li key={row.tenantId}>
                  <Link
                    className="ws-text-link"
                    to={`/admin/tenants/${row.tenantId}#section=admins`}
                  >
                    {row.code} <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p>Không có doanh nghiệp chờ kích hoạt.</p>
          ))}
        {queue === "invitations" && invitations.value && (
          <AdminAccountRows rows={invitations.value.items} />
        )}
        {queue === "contracts" && contracts.value && (
          <ContractRows rows={contracts.value.items} showTenant />
        )}
        {selected.value && (page > 1 || selected.value.total > 20) && (
          <Pager
            page={page}
            total={selected.value.total}
            change={(value) => setQuery({ queue, status, page: String(value) })}
          />
        )}
      </ServiceCard>
    </Screen>
  );
}

export function TenantAdministrationDashboard() {
  return <TenantOverview />;
}
