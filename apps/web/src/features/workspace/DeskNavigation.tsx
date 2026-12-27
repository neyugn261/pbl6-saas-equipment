import type { ReactNode } from "react";
import {
  ArrowRight,
  ChevronRight,
  CalendarDays,
  ClipboardList,
  PackagePlus,
  Users,
  GitBranch,
  Warehouse,
  Wrench,
  Boxes,
  Truck,
  PackageSearch,
  type LucideIcon,
} from "lucide-react";
import { Link } from "react-router-dom";

const metricIcons: Record<string, LucideIcon> = {
  "model-setup": Boxes,
  services: Wrench,
  coordination: Users,
  "maintenance-due": CalendarDays,
  planning: CalendarDays,
  parts: ClipboardList,
  support: Truck,
  stock: PackageSearch,
  restock: PackagePlus,
};
function shortcutIcon(path: string) {
  if (path.includes("restock")) return PackagePlus;
  if (path.includes("warehouses")) return Warehouse;
  if (path.includes("branches")) return GitBranch;
  if (path.includes("users") || path.includes("technicians")) return Users;
  if (path.includes("maintenance")) return CalendarDays;
  return path.includes("work-orders") ? Wrench : ClipboardList;
}

type DeskAction =
  { to: string; state?: unknown } | { onClick: () => void; expanded?: boolean };

export function DeskRow({
  action,
  code,
  title,
  detail,
  status,
  actionLabel,
}: {
  action: DeskAction;
  code: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  status?: ReactNode;
  actionLabel?: string;
}) {
  const content = (
    <>
      <span className="desk-row-copy">
        <small>{code}</small>
        <strong>{title}</strong>
        {detail && <small>{detail}</small>}
      </span>
      {status}
      <ChevronRight size={17} aria-hidden="true" />
    </>
  );
  return "to" in action ? (
    <Link
      className="desk-row"
      to={action.to}
      state={action.state}
      title={actionLabel}
    >
      {content}
    </Link>
  ) : (
    <button
      className="desk-row"
      type="button"
      onClick={action.onClick}
      aria-expanded={action.expanded}
      title={actionLabel}
    >
      {content}
    </button>
  );
}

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
  const colors = ["var(--shop-accent)", "#346b65", "#446283", "#896622", "#74518b"];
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
          const Icon = item.icon ?? metricIcons[item.key] ?? ClipboardList;
          return (
            <Link
              key={item.key}
              to={item.to}
              className="service-desk-metric"
              aria-current={item.current}
              data-pending={item.pending}
              style={{ "--tone": colors[index] } as React.CSSProperties}
            >
              <span className="service-desk-metric-label">
                {item.label}
                <i>{Icon && <Icon size={19} aria-hidden="true" />}</i>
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
        {!!links.length && (
          <section>
            <h2>Truy cập nhanh</h2>
            {links.map(([label, path]) => {
              const Icon = shortcutIcon(path);
              return (
                <Link className="desk-shortcut" key={path} to={path}>
                  <Icon size={17} aria-hidden="true" />
                  {label}
                  <ArrowRight size={15} aria-hidden="true" />
                </Link>
              );
            })}
          </section>
        )}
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
      </aside>
    </div>
  );
}
