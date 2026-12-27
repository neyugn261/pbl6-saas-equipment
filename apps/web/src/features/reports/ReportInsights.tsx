import { Link } from "react-router-dom";
import { useState } from "react";
import { useDirectory } from "../../routes/registration-data";
import { AdminDialog } from "../../routes/administration-ui";
import { DirectoryPagination } from "../../routes/registration-shared";
import { RelatedName } from "../workspace/WorkspaceUI";
import { statusNames } from "../workspace/workspace-data";
import type { Orders, Scope, Stats } from "./ReportOverview";

export type Drill = {
  key: string;
  name: string;
  equipment?: string;
  period?: Scope;
  unallocated?: boolean;
};
export function Records({
  item,
  scope,
  close,
}: {
  item: Drill;
  scope: Scope;
  close: () => void;
}) {
  const [page, set] = useState(1);
  const end = new Date(Date.parse(scope.to) + 86400000)
    .toISOString()
    .slice(0, 10);
  const params = new URLSearchParams({
    page: String(page),
    ...(scope.branchId ? { branchId: scope.branchId } : {}),
  });
  if (item.equipment) {
    params.set("from", scope.from);
    params.set("to", scope.to);
    params.set("equipmentId", item.equipment);
    params.set("serviceType", "incidents");
    params.set("pageSize", "20");
  } else {
    params.set("metric", item.key);
    if (item.unallocated) params.set("unallocated", "true");
    params.set("from", scope.from + "T00:00:00+07:00");
    params.set("to", end + "T00:00:00+07:00");
  }
  const data = useDirectory<{
    total: number;
    items: {
      id: string;
      workOrderNo?: string;
      requestNo?: string;
      title: string;
      status: string;
      createdAt: string;
      completedAt?: string;
      equipmentId: string;
    }[];
  }>(
    item.equipment ? "requestsLive" : "workorders",
    (item.equipment
      ? "/service-requests/reports/business?"
      : "/reports/work-orders/records?") + params,
  );
  return (
    <AdminDialog title={item.name} close={close}>
      <div className="rp-records">
        {data.loading
          ? "Đang tải…"
          : data.error ||
            (!data.value?.total
              ? "Chưa có hồ sơ phù hợp."
              : data.value.items.map((r) => (
                  <article key={r.id}>
                    <Link
                      to={
                        (item.equipment
                          ? "/app/service-requests/"
                          : "/app/work-orders/") + r.id
                      }
                    >
                      {r.workOrderNo ?? r.requestNo} · {r.title}
                    </Link>
                    <div>
                      <RelatedName
                        area="assetM2"
                        path={"/equipment/" + r.equipmentId}
                      />
                    </div>
                    <small>
                      {statusNames[r.status] ?? r.status} · Tạo{" "}
                      {new Date(r.createdAt).toLocaleDateString("vi-VN", {
                        timeZone: "Asia/Ho_Chi_Minh",
                      })}
                      {r.completedAt
                        ? " · Hoàn tất " +
                          new Date(r.completedAt).toLocaleDateString("vi-VN", {
                            timeZone: "Asia/Ho_Chi_Minh",
                          })
                        : ""}
                    </small>
                  </article>
                )))}
        {data.value && data.value.total > 20 && (
          <DirectoryPagination
            page={page}
            total={data.value.total}
            onChange={set}
            label="hồ sơ"
          />
        )}
      </div>
    </AdminDialog>
  );
}
export function Insights({
  o,
  stats,
  show,
}: {
  o: Orders;
  stats?: Stats;
  show: (d: Drill) => void;
}) {
  function bars(
    title: string,
    metrics: Record<string, number>,
    labels: Record<string, string>,
  ) {
    const total = Object.values(metrics).reduce((a, b) => a + b, 0);
    return (
      <div>
        <h3>{title}</h3>
        {Object.entries(labels).map(([key, name]) => {
          const n = metrics[key] ?? 0;
          return (
            <button
              type="button"
              className="rp-bar"
              key={key}
              disabled={!n}
              onClick={() => show({ key, name })}
            >
              <span>{name}</span>
              <meter min={0} max={total || 1} value={n} />
              <b>{n}</b>
            </button>
          );
        })}
        {!total && <small>Chưa có dữ liệu trong kỳ.</small>}
      </div>
    );
  }
  return (
    <details className="rp-insights">
      <summary>
        Phân tích dịch vụ{" "}
        <span>
          {o.hours == null
            ? "Chưa có thời gian xử lý"
            : Number(o.hours).toLocaleString("vi-VN") +
              " giờ trung bình từ tạo đến hoàn tất"}
        </span>
      </summary>
      <div className="rp-deep">
        {bars("Kết quả sửa chữa và bảo hành đã hoàn tất", o.outcomes, {
          RESOLVED: "Xử lý hoàn toàn",
          PARTIALLY_RESOLVED: "Xử lý một phần",
          UNRESOLVED: "Chưa xử lý được",
        })}
        {bars("Loại lệnh tạo trong kỳ", o.types, {
          REPAIR: "Sửa chữa",
          WARRANTY: "Bảo hành",
          MAINTENANCE: "Bảo trì",
          INSPECTION: "Khảo sát",
        })}
        <div>
          <h3>Thiết bị có nhiều yêu cầu nhất</h3>
          {stats?.repeated.map((r) => (
            <button
              className="rp-repeat"
              key={r.equipmentId}
              onClick={() =>
                show({
                  name: "Yêu cầu sửa chữa và bảo hành",
                  key: "repeat",
                  equipment: r.equipmentId,
                })
              }
            >
              <RelatedName
                area="assetM2"
                path={"/equipment/" + r.equipmentId}
              />
              <b>{r.count} lần</b>
            </button>
          ))}
          <small>
            {!stats
              ? "Chưa tải được dữ liệu."
              : stats.repeated.length
                ? "Tối đa 5 máy có từ 2 yêu cầu sửa chữa hoặc bảo hành, trừ hồ sơ hủy và từ chối."
                : "Chưa ghi nhận máy có từ 2 yêu cầu sửa chữa hoặc bảo hành."}
          </small>
        </div>
      </div>
    </details>
  );
}
