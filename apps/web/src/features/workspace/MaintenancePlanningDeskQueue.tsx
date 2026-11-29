import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, RefreshCw } from "lucide-react";
import { useSession } from "../../auth/session";
import type { PlanningQueueResponse } from "./MaintenancePlanningPanel";
import { Badge, DataState } from "./WorkspaceUI";
import { formatDate, useWorkspaceData, value } from "./workspace-data";
import "./request-follow-up.css";

const DESK_PAGE_SIZE = 5;

function packageSummary(item: PlanningQueueResponse["items"][number]): string {
  const parts: string[] = [];
  if (item.maintenanceCount) parts.push(`${item.maintenanceCount} kỳ`);
  if (item.fixedDates.length > 0) {
    parts.push(`${item.fixedDates.length} ngày cố định`);
  } else if (item.frequencyValue && item.frequencyUnit) {
    parts.push(`Chu kỳ ${item.frequencyValue} ${item.frequencyUnit}`);
  }
  if (item.effectiveDate) {
    parts.push(`Hiệu lực ${formatDate(item.effectiveDate)}`);
  }
  return parts.length ? parts.join(" · ") : "Chưa có chi tiết chu kỳ/ngày";
}

export default function MaintenancePlanningDeskQueue({
  revision = 0,
}: {
  revision?: number;
}) {
  const { profile } = useSession();
  const [localRev, setLocalRev] = useState(0);
  const allowed =
    profile?.userType === "TENANT_STAFF" &&
    profile.roles.some((r) => ["SERVICE_MANAGER", "TENANT_ADMIN"].includes(r));

  const state = useWorkspaceData<PlanningQueueResponse>(
    "maintenance",
    allowed ? `/planning-queue?page=1&pageSize=${DESK_PAGE_SIZE}` : null,
    revision + localRev,
  );

  if (!allowed) return null;

  const items = state.data?.items ?? [];
  const counts = state.data?.counts;
  const total = state.data?.total;
  const waitingTotal =
    (counts?.waitingPlanning ?? 0) + (counts?.missingCommitment ?? 0);
  const tone = waitingTotal > 0 ? "amber" : "neutral";

  const countFilters = counts
    ? [
        {
          key: "WAITING_PLANNING",
          label: "Có gói chưa lập",
          count: counts.waitingPlanning,
          to: "/app/maintenance?tab=planning&planningState=WAITING_PLANNING",
        },
        {
          key: "MISSING_COMMITMENT",
          label: "Thiếu cam kết",
          count: counts.missingCommitment,
          to: "/app/maintenance?tab=planning&planningState=MISSING_COMMITMENT",
        },
        {
          key: "PREPARED",
          label: "Đã chuẩn bị (chờ bàn giao)",
          count: counts.prepared,
          to: "/app/maintenance?tab=planning&planningState=PREPARED",
        },
        {
          key: "ACTIVE",
          label: "Đang chạy",
          count: counts.active,
          to: "/app/maintenance?tab=planning&planningState=ACTIVE",
        },
      ]
    : [];

  return (
    <section
      className={`request-follow-up request-follow-up--${tone}`}
      aria-label="Hàng đợi chờ lập kế hoạch bảo trì"
    >
      <header className="request-follow-up__header">
        <h2 className="request-follow-up__title">
          <CalendarDays aria-hidden="true" size={18} />
          <span>Hàng đợi chờ lập kế hoạch bảo trì</span>
          {total !== undefined && (
            <Link
              to="/app/maintenance?tab=planning"
              className="request-follow-up__count"
              style={{ textDecoration: "none" }}
              aria-label={`${total} thiết bị chờ lập lịch — mở danh sách đầy đủ`}
            >
              {total}
            </Link>
          )}
        </h2>
        <div className="request-follow-up__controls">
          {!state.error && (
            <button
              type="button"
              className="ws-button ws-button--secondary"
              onClick={() => setLocalRev((v) => v + 1)}
            >
              <RefreshCw aria-hidden="true" size={14} />
              Làm mới
            </button>
          )}
          <Link className="ws-button" to="/app/maintenance?tab=planning">
            Mở trang lập kế hoạch bảo trì
            <ArrowRight aria-hidden="true" size={14} />
          </Link>
        </div>
      </header>

      {countFilters.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
          }}
          aria-label="Bộ lọc nhanh theo số đếm lập lịch"
        >
          {countFilters.map((f) => (
            <Link
              key={f.key}
              to={f.to}
              className="request-follow-up__count"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 10px",
                textDecoration: "none",
                border: "1px solid var(--shop-line, #cdd4cb)",
              }}
            >
              <span>{f.label}:</span>
              <strong>{f.count}</strong>
            </Link>
          ))}
        </div>
      )}

      <DataState {...state} retry={() => setLocalRev((v) => v + 1)}>
        {items.length ? (
          <ul className="request-follow-up__list">
            {items.map((item) => {
              const queryCode = item.serialNumber || item.assetCode || "";
              const targetUrl = queryCode
                ? `/app/maintenance?tab=planning&q=${encodeURIComponent(queryCode)}`
                : "/app/maintenance?tab=planning";
              return (
                <li key={item.equipmentId}>
                  <Link
                    to={targetUrl}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 12,
                      flexWrap: "wrap",
                      textDecoration: "none",
                      color: "inherit",
                    }}
                  >
                    <span>
                      <strong>
                        {value(item.assetCode, "Thiết bị")} ·{" "}
                        {value(item.serialNumber)}
                      </strong>{" "}
                      —{" "}
                      {value(item.equipmentName ?? item.modelName, "Chưa rõ model")}
                    </span>
                    <Badge status={item.planningState} />
                  </Link>
                  <p>
                    {value(item.customerName, "Chưa rõ khách hàng")}
                    {item.customerSiteName ? ` · ${item.customerSiteName}` : ""}
                    {item.branchName ? ` · ${item.branchName}` : ""}
                  </p>
                  <small>
                    {packageSummary(item)} ·{" "}
                    {item.handoverCompleted
                      ? "Đã hoàn tất bàn giao"
                      : "Chưa xong bàn giao"}{" "}
                    ·{" "}
                    <Link className="ws-text-link" to={targetUrl}>
                      Đi tới lập kế hoạch bảo trì →
                    </Link>
                  </small>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="request-follow-up__empty" role="status">
            Không có thiết bị nào đang chờ lập kế hoạch bảo trì.{" "}
            <Link className="ws-text-link" to="/app/maintenance?tab=planning">
              Mở trang lập kế hoạch bảo trì →
            </Link>
          </p>
        )}
      </DataState>
    </section>
  );
}
