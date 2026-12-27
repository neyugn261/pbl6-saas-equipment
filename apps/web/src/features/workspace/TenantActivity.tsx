import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ChartNoAxesCombined,
  ChartBar,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import {
  ComposedChart,
  ResponsiveContainer,
  Bar,
  Line,
  Tooltip,
  CartesianGrid,
  XAxis,
  YAxis,
} from "recharts";
import { Records, type Drill } from "../reports/ReportInsights";
import "../reports/report-hub.css";
import "./tenant-activity.css";

const groups = [
  ["finished", "Hoàn tất", "#237b68"],
  ["working", "Đang xử lý", "#4976ad"],
  ["waiting", "Chờ xử lý", "#d79a38"],
  ["paused", "Tạm dừng", "#9070ae"],
  ["cancelled", "Đã hủy", "#909b9e"],
] as const;
type Key = (typeof groups)[number][0];
type Bucket = {
  branchId: string | null;
  created: number;
  byStatus: Record<Key, number> | null;
};
export type ActivityData = {
  daily: { day: string; created: number; completed: number }[];
  branches: Bucket[];
  createdCount: number;
  completedCount: number;
};
type Props = {
  branches: { id: string; name: string }[];
  branch: string;
  from: string;
  to: string;
  months: string;
  reportLink: string;
  onPeriod: (v: string) => void;
  data: ActivityData | null;
  loading: boolean;
  error: string;
};
const fmt = (n: number) => n.toLocaleString("vi-VN");
const date = (s: string) => s.split("-").reverse().join("/");
function timeline(
  data: ActivityData,
  from: string,
  to: string,
  monthly: boolean,
) {
  const points = [];
  for (let start = from; start <= to;) {
    const d = new Date(start + "T00:00:00Z");
    if (monthly) d.setUTCMonth(d.getUTCMonth() + 1);
    else d.setUTCDate(d.getUTCDate() + 1);
    const next = d.toISOString().slice(0, 10);
    const end =
      next > to ? to : new Date(+d - 86400000).toISOString().slice(0, 10);
    const point = {
      start,
      end,
      label: monthly ? date(start).slice(3) : date(start).slice(0, 5),
      created: 0,
      completed: 0,
    };
    for (const row of data.daily)
      if (row.day >= start && row.day < next) {
        point.created += row.created;
        point.completed += row.completed;
      }
    points.push(point);
    start = next;
  }
  return points;
}
export function TenantActivity({
  branches,
  branch,
  from,
  to,
  months,
  onPeriod,
  data,
  loading,
  error,
  reportLink,
}: Props) {
  const [choice, setChoice] = useState<"branch" | "time">();
  const [page, turn] = useState(0);
  const [selected, select] = useState<Drill>();
  const byBranch =
    (choice ?? (branch || branches.length <= 1 ? "time" : "branch")) ===
    "branch";
  const names = new Map(branches.map((b) => [b.id, b.name]));
  const rows = (data?.branches ?? [])
    .filter((b) => b.created > 0)
    .map((b) => ({
      ...b,
      name: b.branchId
        ? (names.get(b.branchId) ?? "Chi nhánh · " + b.branchId.slice(-6))
        : "Chưa phân bổ",
    }));
  const pages = Math.ceil(rows.length / 5),
    current = Math.min(page, Math.max(0, pages - 1));
  const peak = Math.max(1, rows[0]?.created ?? 0);
  const missing = rows.some((b) => !b.byStatus);
  function open(row: Bucket & { name: string }, key: string, label: string) {
    select({
      name: row.name + " · " + label,
      key,
      unallocated: !row.branchId,
      period: { from, to, branchId: row.branchId ?? "" },
    });
  }
  const points =
    byBranch || !data ? [] : timeline(data, from, to, months !== "1");
  function inspect(i: number, key: "created" | "completed") {
    const p = points[i];
    if (p && p[key])
      select({
        key,
        name:
          (key === "created" ? "Lệnh tạo mới" : "Lệnh hoàn tất") +
          " · " +
          p.label,
        period: { branchId: branch, from: p.start, to: p.end },
      });
  }
  return (
    <section
      className="tenant-home-panel tenant-home-activity"
      aria-label="Hoạt động dịch vụ"
    >
      <header>
        <div>
          <h2>Hoạt động dịch vụ</h2>
          <p>
            {date(from)} – {date(to)} ·{" "}
            {branch
              ? (names.get(branch) ?? "Chi nhánh đã chọn")
              : "Toàn doanh nghiệp"}
          </p>
        </div>
        <div className="ta-controls">
          <div role="group" aria-label="Chế độ biểu đồ">
            <button aria-pressed={byBranch} onClick={() => setChoice("branch")}>
              <ChartBar size={16} />
              Theo chi nhánh
            </button>
            <button aria-pressed={!byBranch} onClick={() => setChoice("time")}>
              <ChartNoAxesCombined size={16} />
              Theo thời gian
            </button>
          </div>
          <select
            aria-label="Kỳ hoạt động"
            value={months}
            onChange={(e) => {
              turn(0);
              onPeriod(e.target.value);
            }}
          >
            <option value="1">Tháng này</option>
            {[3, 6, 12].map((n) => (
              <option key={n} value={n}>
                {n} tháng gần nhất
              </option>
            ))}
          </select>
        </div>
      </header>
      {loading ? (
        <div role="status" className="tenant-home-chart-state">
          Đang tải hoạt động dịch vụ…
        </div>
      ) : error || !data || (byBranch && missing) ? (
        <p role="alert" className="tenant-home-error">
          Chưa tải được số liệu hoạt động. Hãy làm mới trang.
        </p>
      ) : byBranch ? (
        rows.length ? (
          <div className="ta-body">
            <div className="ta-legend">
              <strong>{fmt(data.createdCount)} lệnh tạo trong kỳ</strong>
              {groups.map(([k, label, color]) => (
                <span key={k}>
                  <i style={{ background: color }} />
                  {label}
                </span>
              ))}
            </div>
            {rows.slice(current * 5, current * 5 + 5).map((r) => (
              <div key={r.branchId ?? "none"} className="ta-row">
                <div className="ta-title">
                  <button
                    onClick={() =>
                      open(r, "created", "Tất cả lệnh tạo trong kỳ")
                    }
                  >
                    {r.name}
                  </button>
                  <b>{fmt(r.created)} lệnh</b>
                </div>
                <div className="ta-track">
                  {groups.map(([k, label, color]) => {
                    const n = r.byStatus?.[k] ?? 0;
                    return n ? (
                      <button
                        key={k}
                        aria-label={r.name + " · " + label + ": " + n}
                        title={
                          label +
                          " · " +
                          fmt(n) +
                          " lệnh (" +
                          Math.round((n / r.created) * 100) +
                          "%)"
                        }
                        onClick={() => open(r, k, label)}
                        style={{
                          width: (n / peak) * 100 + "%",
                          background: color,
                        }}
                      />
                    ) : null;
                  })}
                </div>
                <div className="ta-counts">
                  {groups.map(([k, label, color]) => {
                    const n = r.byStatus?.[k] ?? 0;
                    return n ? (
                      <button key={k} onClick={() => open(r, k, label)}>
                        <i style={{ background: color }} />
                        <b>{fmt(n)}</b> {label.toLowerCase()}
                      </button>
                    ) : null;
                  })}
                </div>
              </div>
            ))}
            {pages > 1 && (
              <div className="ta-pages">
                <button
                  aria-label="Trang trước"
                  disabled={!current}
                  onClick={() => turn(current - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                {current + 1} / {pages}
                <button
                  aria-label="Trang sau"
                  disabled={current + 1 >= pages}
                  onClick={() => turn(current + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="tenant-home-chart-state">
            Chưa có lệnh tạo trong kỳ. Chọn khoảng thời gian dài hơn để xem
            thêm.
          </div>
        )
      ) : data.createdCount || data.completedCount ? (
        <>
          <div className="ta-legend ta-time">
            <span>
              <i style={{ background: "#7ca5cc" }} />
              Tạo mới <b>{fmt(data.createdCount)}</b>
            </span>
            <span>
              <i className="ta-line" />
              Hoàn tất <b>{fmt(data.completedCount)}</b>
            </span>
          </div>
          <div className="tenant-home-chart">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={points}
                margin={{ top: 12, right: 24, left: -15, bottom: 0 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="#e1e7e3"
                  strokeDasharray="4 5"
                />
                <XAxis
                  dataKey="label"
                  fontSize={12}
                  minTickGap={16}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  fontSize={12}
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: "#eef3f0" }}
                  contentStyle={{
                    borderRadius: 9,
                    borderColor: "var(--shop-line)",
                    background: "var(--shop-paper)",
                  }}
                />
                <Bar
                  name="Tạo mới"
                  dataKey="created"
                  fill="#7ca5cc"
                  maxBarSize={54}
                  radius={[5, 5, 0, 0]}
                  cursor="pointer"
                  onClick={(_, i) => inspect(i, "created")}
                />
                <Line
                  name="Hoàn tất"
                  type="linear"
                  dataKey="completed"
                  stroke="#17735e"
                  strokeWidth={2.6}
                  dot={{ r: 3, fill: "#fff" }}
                  activeDot={({ cx, cy, index }) => (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={6}
                      fill="#17735e"
                      stroke="white"
                      strokeWidth={2}
                      cursor="pointer"
                      onClick={() => inspect(index, "completed")}
                    />
                  )}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      ) : (
        <div className="tenant-home-chart-state">
          Chưa có lệnh tạo mới hoặc hoàn tất trong kỳ.
        </div>
      )}
      <footer>
        <span>
          {byBranch
            ? "Trạng thái hiện tại của lệnh tạo trong kỳ. Chọn một nhóm để xem hồ sơ."
            : "Số hoàn tất bao gồm cả lệnh tạo trước kỳ."}
        </span>
        <Link to={reportLink}>
          Xem báo cáo chi tiết <ArrowRight size={14} />
        </Link>
      </footer>
      {selected?.period && (
        <Records
          item={selected}
          scope={selected.period}
          close={() => select(undefined)}
        />
      )}
    </section>
  );
}
