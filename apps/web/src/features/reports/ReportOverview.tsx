import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Records, Insights, type Drill } from "./ReportInsights";
import { useDirectory } from "../../routes/registration-data";
import { useState } from "react";
import {
  makeCsv,
  makeXlsxWorkbook,
  downloadBlob,
} from "../equipment/spreadsheet";

export type Scope = { from: string; to: string; branchId: string };
export type Stats = {
  eligibleCount: number;
  ratedCount: number;
  lowCount: number;
  repeated: { equipmentId: string; count: number }[];
  feedbackCount: number;
  averageRating: string | null;
  approvedAmount: string;
  approvedCount: number;
  internalCost: string;
  distribution: number[];
  branchRatings: { branchId: string | null; average: number; count: number }[];
};
type Counts = { created: number; completed: number };
export type Orders = {
  hours: number | null;
  types: Record<string, number>;
  outcomes: Record<string, number>;
  daily: (Counts & { day: string })[];
  branches: (Counts & { branchId: string | null; open: number })[];
  createdCount: number;
  completedCount: number;
  createdByStatus: Record<string, number>;
};
export function shift(day: string, n: number) {
  return new Date(Date.parse(day + "T00:00:00Z") + 86400000 * n)
    .toISOString()
    .slice(0, 10);
}
export function ExportMenu({
  disabled,
  run,
}: {
  disabled: boolean;
  run: (format: "csv" | "xlsx") => void;
}) {
  return (
    <select
      aria-label="Xuất báo cáo"
      className="rp-export"
      value=""
      disabled={disabled}
      onChange={(e) => run(e.target.value as "csv" | "xlsx")}
    >
      <option disabled value="">
        Xuất báo cáo
      </option>
      <option value="xlsx">Excel (.xlsx)</option>
      <option value="csv">CSV (.csv)</option>
    </select>
  );
}
export function Overview({
  orders: o,
  company,
  feedback,
  revision,
  stats,
  scope,
  names,
}: {
  orders: Orders;
  company: string;
  feedback: () => void;
  revision: number;
  stats?: Stats;
  scope: Scope;
  names: Map<string, string>;
}) {
  const days =
    Math.round((Date.parse(scope.to) - Date.parse(scope.from)) / 86400000) + 1;
  const [drill, show] = useState<Drill>();
  const [sort, order] = useState({ index: 1, sign: -1 });
  const priorFrom = shift(scope.from, -days),
    priorTo = shift(scope.from, -1);
  const previous = new URLSearchParams({
    from: priorFrom + "T00:00:00+07:00",
    to: scope.from + "T00:00:00+07:00",
  });
  if (scope.branchId) previous.set("branchId", scope.branchId);
  const before = useDirectory<Orders>(
    "workorders",
    "/reports/work-orders/summary?" + previous,
    revision,
  );
  previous.set("from", priorFrom);
  previous.set("to", priorTo);
  previous.set("pageSize", "1");
  const priorStats = useDirectory<{ summary: Stats }>(
    "requestsLive",
    "/service-requests/reports/business?" + previous,
    revision,
  );
  const old = before.value;
  const prev = [
    old?.createdCount,
    old?.completedCount,
    old
      ? old.createdCount -
        old.createdByStatus.COMPLETED -
        old.createdByStatus.CANCELLED
      : null,
    priorStats.value?.summary.averageRating,
  ];
  function delta(index: number, now: number | null) {
    const was = prev[index];
    if (now == null || was == null) return "Chưa đủ dữ liệu so sánh";
    const diff = now - Number(was);
    if (!diff) return "Không đổi";
    if (index !== 3 && !Number(was)) return "Kỳ trước 0 · tăng " + now;
    return (
      (diff > 0 ? "↑ " : "↓ ") +
      Math.abs(index === 3 ? diff : (diff / Number(was)) * 100).toLocaleString(
        "vi-VN",
        { maximumFractionDigits: 2 },
      ) +
      (index === 3 ? " điểm" : "%")
    );
  }
  const [mode, setMode] = useState(days > 31 ? 7 : 1);
  const series = new Map(o.daily.map((d) => [d.day, d]));
  const points: (Counts & { first: string; last: string; label: string })[] =
    [];
  const step = Math.max(mode, Math.ceil(days / 366));
  for (let i = 0; i < days; i += step) {
    const first = shift(scope.from, i),
      last = shift(scope.from, Math.min(i + step, days) - 1);
    let created = 0,
      completed = 0;
    if (step === 1) {
      const e = series.get(first);
      created = e?.created ?? 0;
      completed = e?.completed ?? 0;
    } else
      for (const e of o.daily) {
        if (e.day >= first && e.day <= last) {
          created += e.created;
          completed += e.completed;
        }
      }
    const short = (d: string) => d.slice(5).split("-").reverse().join("/");
    points.push({
      first,
      last,
      label: short(first) + (last === first ? "" : " – " + short(last)),
      created,
      completed,
    });
  }
  function drillPeriod(key: string, index: number) {
    const group = points[index];
    if (!group) return;
    show({
      key,
      name:
        (key === "completed" ? "Hoàn tất" : "Tạo mới") + " · " + group.label,
      period: { ...scope, from: group.first, to: group.last },
    });
  }
  const s = o.createdByStatus,
    open = o.createdCount - s.COMPLETED - s.CANCELLED;
  const groups: [string, number, string][] = [
    ["Đã hoàn tất", s.COMPLETED, "#247965"],
    ["Đang thực hiện", s.ACCEPTED + s.TRAVELLING + s.IN_PROGRESS, "#486eaa"],
    ["Chờ nhận / phân công", s.CREATED + s.ASSIGNED, "#bf8428"],
    ["Tạm dừng", s.ON_HOLD, "#8a689e"],
    ["Đã hủy", s.CANCELLED, "#bb5945"],
  ];
  let offset = 0;
  const gradient = groups
    .map(([, v, c]) => {
      const start = offset;
      offset += (100 * v) / (o.createdCount || 1);
      return c + " " + start + "% " + offset + "%";
    })
    .join(",");
  const scores = stats?.branchRatings ?? [];
  const ids = [...new Set([...o.branches, ...scores].map((b) => b.branchId))];
  const rows = ids.map((id) => {
    const b = o.branches.find((x) => x.branchId === id),
      r = scores.find((x) => x.branchId === id);
    return {
      id,
      average: r?.average ?? -1,
      name: id
        ? (names.get(id) ?? "Chi nhánh · " + id.slice(-6))
        : "Chưa phân bổ",
      created: b?.created ?? 0,
      completed: b?.completed ?? 0,
      open: b?.open ?? 0,
      score: r
        ? Number(r.average).toLocaleString("vi-VN") + " / 5 (" + r.count + ")"
        : "—",
    };
  });
  rows.sort(
    (a, b) =>
      sort.sign *
      (sort.index === 0
        ? a.name.localeCompare(b.name, "vi")
        : [0, a.created, a.completed, a.open, a.average][sort.index] -
          [0, b.created, b.completed, b.open, b.average][sort.index]),
  );
  function save(format: "csv" | "xlsx") {
    const h = [
      "Phạm vi",
      "Từ ngày",
      "Đến ngày",
      "Tạo mới",
      "Hoàn tất trong kỳ",
      "Lệnh mới còn mở",
      "Điểm (số đánh giá)",
      "Chỉ số / trạng thái",
      "Giá trị",
    ];
    const raw = [
      [
        scope.branchId ? (names.get(scope.branchId) ?? scope.branchId) : "Tổng",
        scope.from,
        scope.to,
        o.createdCount,
        o.completedCount,
        open,
        stats?.averageRating
          ? stats.averageRating + " (" + stats.feedbackCount + ")"
          : "—",
      ],
      ...[
        ["Thời gian trung bình (giờ)", o.hours ?? ""],
        ["Xử lý hoàn toàn", o.outcomes.RESOLVED ?? 0],
        ["Xử lý một phần", o.outcomes.PARTIALLY_RESOLVED ?? 0],
        ["Chưa xử lý", o.outcomes.UNRESOLVED ?? 0],
        ["Sửa chữa", o.types.REPAIR ?? 0],
        ["Bảo hành", o.types.WARRANTY ?? 0],
        ["Bảo trì", o.types.MAINTENANCE ?? 0],
        ["Khảo sát", o.types.INSPECTION ?? 0],
      ].map(([label, n]) => [
        "Phân tích",
        scope.from,
        scope.to,
        "",
        "",
        "",
        "",
        label,
        n,
      ]),
      ...points.map((p) => [
        "Diễn biến",
        p.first,
        p.last,
        p.created,
        p.completed,
      ]),
      ...rows.map((r) => [
        r.name,
        scope.from,
        scope.to,
        r.created,
        r.completed,
        r.open,
        r.score,
      ]),
      ...groups.map(([label, v]) => [
        "Trạng thái",
        scope.from,
        scope.to,
        "",
        "",
        "",
        "",
        label,
        v,
      ]),
    ];
    const data = raw.map((r) =>
      Object.fromEntries(h.map((k, i) => [k, String(r[i] ?? "")])),
    );
    downloadBlob(
      new Blob([
        format === "csv"
          ? makeCsv(h, data)
          : makeXlsxWorkbook([
              {
                headers: h,
                rows: data,
                name: "Tổng quan",
                report: { company, period: scope.from + " – " + scope.to },
              },
            ]),
      ]),
      "tong-quan-" + scope.from + "-" + scope.to + "." + format,
    );
  }
  return (
    <>
      <div className="rp-metrics">
        {[
          ["Lệnh tạo mới", o.createdCount, "Trong kỳ đã chọn"],
          ["Hoàn tất trong kỳ", o.completedCount, "Gồm cả lệnh tạo trước kỳ"],
          ["Lệnh mới còn mở", open, "Tính đến hiện tại"],
          [
            "Hài lòng khách hàng",
            stats?.averageRating
              ? Number(stats.averageRating).toLocaleString("vi-VN") + " / 5"
              : "—",
            stats
              ? stats.feedbackCount + " đánh giá"
              : "Chưa tải được phản hồi",
          ],
        ].map(([label, n, hint], i) => (
          <div key={label}>
            <button
              className="rp-metric-link"
              onClick={() =>
                i === 3
                  ? feedback()
                  : show({
                      key: ["created", "completed", "open"][i],
                      name: String(label),
                    })
              }
            >
              {label} ↗
            </button>
            <strong>{n}</strong>
            <span className="rp-delta">
              {delta(
                i,
                i === 3
                  ? stats?.averageRating
                    ? Number(stats.averageRating)
                    : null
                  : Number(n),
              )}
            </span>
            <small>{hint}</small>
          </div>
        ))}
      </div>
      <small className="rp-compare">
        So với kỳ trước · {priorFrom.split("-").reverse().join("/")} –{" "}
        {priorTo.split("-").reverse().join("/")}
      </small>
      {drill && (
        <Records
          item={drill}
          scope={drill.period ?? scope}
          close={() => show(undefined)}
        />
      )}
      <div className="rp-charts">
        <section>
          <div className="rp-row">
            <h2>Diễn biến công việc</h2>
            {days > 366 ? (
              <small>Mỗi {step} ngày</small>
            ) : (
              <select
                aria-label="Nhóm thời gian"
                value={mode}
                onChange={(e) => setMode(+e.target.value)}
              >
                <option value={1}>Theo ngày</option>
                <option value={7}>Mỗi 7 ngày</option>
              </select>
            )}
          </div>
          <div className="rp-key">
            <span>
              <i style={{ background: "#486eaa" }} />
              Tạo mới
            </span>
            <span>
              <i style={{ background: "#247965" }} />
              Hoàn tất
            </span>
          </div>
          {o.createdCount + o.completedCount === 0 ? (
            <p className="rp-empty">
              Không có lệnh tạo mới hoặc hoàn tất trong kỳ.
            </p>
          ) : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart
                data={points}
                margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="4 5" />
                <XAxis
                  dataKey="label"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={22}
                  fontSize={12}
                />
                <YAxis
                  allowDecimals={false}
                  axisLine={false}
                  tickLine={false}
                  fontSize={12}
                />
                <Tooltip cursor={{ fill: "#edf1ef" }} />
                <Bar
                  name="Tạo mới"
                  dataKey="created"
                  cursor="pointer"
                  onClick={(_, index) => drillPeriod("created", index)}
                  fill="#486eaa"
                  maxBarSize={30}
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  name="Hoàn tất"
                  dataKey="completed"
                  cursor="pointer"
                  onClick={(_, index) => drillPeriod("completed", index)}
                  fill="#247965"
                  maxBarSize={30}
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </section>
        <section>
          <h2>Trạng thái lệnh tạo trong kỳ</h2>
          <div className="rp-ring-wrap">
            <div
              className="rp-ring"
              aria-hidden="true"
              style={{
                background: o.createdCount
                  ? "conic-gradient(" + gradient + ")"
                  : "#e6ebe7",
              }}
            >
              <strong>
                {o.createdCount}
                <small>Lệnh mới</small>
              </strong>
            </div>
            <div>
              {groups.map(([label, n, color], i) => (
                <button
                  type="button"
                  disabled={!n}
                  onClick={() =>
                    show({
                      key: [
                        "finished",
                        "working",
                        "waiting",
                        "paused",
                        "cancelled",
                      ][i],
                      name: label,
                    })
                  }
                  key={label}
                  className="rp-line"
                >
                  <i style={{ background: color }} />
                  {label}
                  <b>{n}</b>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
      <Insights o={o} stats={stats} show={show} />
      <section>
        <div className="rp-row">
          <h2>Hoạt động theo chi nhánh</h2>
          <ExportMenu run={save} disabled={!stats} />
        </div>
        <div className="rp-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Chi nhánh",
                  "Tạo mới",
                  "Hoàn tất trong kỳ",
                  "Lệnh mới còn mở",
                  "Điểm (số đánh giá)",
                ].map((h, index) => (
                  <th
                    key={h}
                    aria-sort={
                      sort.index === index
                        ? sort.sign > 0
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                  >
                    <button
                      onClick={() =>
                        order({
                          index,
                          sign:
                            sort.index === index
                              ? -sort.sign
                              : index === 0
                                ? 1
                                : -1,
                        })
                      }
                    >
                      {h}{" "}
                      {sort.index === index ? (sort.sign > 0 ? "↑" : "↓") : "↕"}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id ?? "none"}>
                  <td>{r.name}</td>
                  <td>{r.created}</td>
                  <td>{r.completed}</td>
                  <td>{r.open}</td>
                  <td>{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <p className="rp-empty">Chưa có hoạt động trong kỳ.</p>
        )}
        <small>Điểm đánh giá tính theo yêu cầu được tạo trong kỳ.</small>
      </section>
    </>
  );
}
