import type { ReactNode } from "react";
import {
  ArrowRight,
  ClipboardList,
  PackagePlus,
  Users,
  GitBranch,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";

export type DeskMetric = {
  key: string;
  label: string;
  unit: string;
  icon?: LucideIcon;
  hint?: string;
  state: { loading: boolean; error?: string };
  count?: number;
  to: string;
};

export function DeskNavigation({
  metrics,
  active,
  children,
  links = [],
  showDistribution = true,
}: {
  children: ReactNode;
  links?: [string, string][];
  metrics: DeskMetric[];
  active: string;
  showDistribution?: boolean;
}) {
  const items = metrics.map((item) => {
    const count =
      !item.state.loading && !item.state.error ? item.count : undefined;
    return {
      ...item,
      current: active === item.key ? ("page" as const) : undefined,
      pending: count !== undefined && count > 0 ? "true" : undefined,
      accessibleCount:
        count === undefined ? undefined : `${count} ${item.unit} còn lại`,
      displayCount: item.state.loading ? "…" : (count ?? "—"),
      hint: item.state.loading
        ? "Đang tải số việc…"
        : count === undefined
          ? "Chưa tải được số liệu"
          : count === 0
            ? "Không còn việc chờ"
            : (item.hint ?? "Mở danh sách để xử lý"),
    };
  });
  const complete = metrics.every(
    (m) => !m.state.loading && !m.state.error && m.count != null,
  );
  const total = metrics.reduce((sum, m) => sum + (m.count ?? 0), 0);
  const colors = ["var(--shop-accent)", "#37796c", "#526c8d", "#ad8134"];
  let angle = 0;
  const stops = metrics.flatMap((metric, i) => {
    if (!metric.count) return [];
    const from = angle;
    angle += (metric.count / total) * 360;
    return [
      colors[i] +
        " " +
        from +
        "deg " +
        (angle - Math.min(1.6, (angle - from) / 4)) +
        "deg",
      "var(--shop-paper) " + angle + "deg",
    ];
  });
  return (
    <div className="desk-layout">
      <div className="service-desk-metrics" aria-label="Nhóm công việc">
        {items.map((item, index) => {
          const Icon =
            item.icon ?? [GitBranch, PackagePlus, Users, ClipboardList][index];
          return (
            <Link
              key={item.key}
              to={item.to}
              className="service-desk-metric"
              aria-current={item.current}
              data-pending={item.pending}
            >
              <span className="service-desk-metric-label">
                {item.label}
                <i style={{ color: colors[index] }}>
                  {Icon && <Icon size={18} aria-hidden="true" />}
                </i>
              </span>
              <strong
                className="service-desk-count"
                aria-live="polite"
                aria-label={item.accessibleCount}
              >
                {item.displayCount}
              </strong>
              <small>
                {item.hint}
                <ArrowRight size={14} aria-hidden="true" />
              </small>
            </Link>
          );
        })}
      </div>
      <div className="desk-work">{children}</div>
      <aside className="desk-side">
        <section>
          <h2>Phân bổ công việc</h2>
          {showDistribution && (
            <div
              className="desk-ring"
              aria-hidden="true"
              style={{
                background:
                  complete && total
                    ? "conic-gradient(" + stops.join(",") + ")"
                    : "var(--shop-line)",
              }}
            >
              <div>
                <b>{complete ? total : "—"}</b>
                <small>Tổng số mục</small>
              </div>
            </div>
          )}
          <nav
            className="service-desk-tabs"
            aria-label="Công việc trên Bàn làm việc"
          >
            {items.map((item, index) => (
              <Link key={item.key} to={item.to} aria-current={item.current}>
                <i style={{ background: colors[index] }} />
                {item.label}
                <span
                  className="service-desk-tab-count"
                  data-pending={item.pending}
                  aria-label={item.accessibleCount}
                >
                  {item.displayCount}
                </span>
              </Link>
            ))}
          </nav>
        </section>
        {!!links.length && (
          <section>
            <h2>Truy cập nhanh</h2>
            {links.map(([label, path]) => (
              <Link className="desk-shortcut" key={path} to={path}>
                {label}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ))}
          </section>
        )}
      </aside>
    </div>
  );
}
