import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export type DeskMetric = {
  key: string;
  label: string;
  unit: string;
  state: { loading: boolean; error?: string };
  count?: number;
  to: string;
};

export function DeskNavigation({
  metrics,
  active,
  showTabs = true,
}: {
  metrics: DeskMetric[];
  active: string;
  showTabs?: boolean;
}) {
  const items = metrics.map((item) => {
    const count = !item.state.loading && !item.state.error ? item.count : undefined;
    return {
      ...item,
      current: active === item.key ? ("page" as const) : undefined,
      pending: count !== undefined && count > 0 ? "true" : undefined,
      accessibleCount: count === undefined ? undefined : `${count} ${item.unit} còn lại`,
      displayCount: item.state.loading ? "…" : count ?? "—",
      hint: item.state.loading
        ? "Đang tải số việc…"
        : count === undefined
          ? "Chưa tải được số liệu"
          : count === 0
            ? "Không còn việc chờ"
            : "Mở danh sách để xử lý",
    };
  });
  return (
    <>
      <div className="service-desk-metrics" aria-label="Công việc còn lại">
        {items.map((item) => (
          <Link key={item.key} to={item.to} className="service-desk-metric"
            aria-current={item.current} data-pending={item.pending}>
            <span className="service-desk-metric-label">{item.label}</span>
            <strong className="service-desk-count" aria-live="polite" aria-label={item.accessibleCount}>
              {item.displayCount}
            </strong>
            <small>{item.hint}<ArrowRight size={14} aria-hidden="true" /></small>
          </Link>
        ))}
      </div>
      {showTabs && (
        <nav className="service-desk-tabs" aria-label="Công việc trên Bàn làm việc">
          {items.map((item) => (
            <Link key={item.key} to={item.to} aria-current={item.current}>
              {item.label}
              <span className="service-desk-tab-count" data-pending={item.pending}
                aria-label={item.accessibleCount}>
                {item.displayCount}
              </span>
            </Link>
          ))}
        </nav>
      )}
    </>
  );
}
