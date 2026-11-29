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
    profile.roles.some((r) =>
      ["SERVICE_MANAGER", "TENANT_ADMIN", "DISPATCHER"].includes(r),
    );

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
            <span
              className="request-follow-up__count"
              aria-label={`${total} thiết bị chờ lập lịch`}
            >
              {total}
            </span>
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

      {counts && (
        <small style={{ color: "var(--shop-muted)" }}>
          Có gói chưa lập: <strong>{counts.waitingPlanning}</strong> · Thiếu cam
          kết: <strong>{counts.missingCommitment}</strong> · Đã chuẩn bị (chờ
          bàn giao): <strong>{counts.prepared}</strong>
        </small>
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
                      — {value(item.equipmentName ?? item.modelName, "Chưa rõ model")}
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
