import { shift } from "./report-date";
import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { useBranches } from "./useBranches";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { useDirectory, errorText } from "../../routes/registration-data";
import { DirectoryPagination } from "../../routes/registration-shared";
import { RelatedName } from "../workspace/WorkspaceUI";
import { useSession } from "../../auth/session";
import {
  Overview,
  ExportMenu,
  type Scope,
  type Orders,
  type Stats,
} from "./ReportOverview";
import "./report-hub.css";
import { costMoney } from "../workspace/service-cost-format";
import {
  downloadBlob,
  makeCsv,
  makeXlsxWorkbook,
} from "../equipment/spreadsheet";
import { AdminDialog } from "../../routes/administration-ui";
import { serviceLabels } from "../workspace/service-detail-data";
import { statusNames } from "../workspace/workspace-data";
import type { Page } from "../../types/domain";
import "./service-business-report.css";

type RecordRow = {
  id: string;
  requestNo: string;
  title: string;
  status: string;
  branchId: string | null;
  customerId: string;
  equipmentId: string;
  createdAt: string;
  rating: number | null;
  feedbackAt: string | null;
  costItems: { type: string; description: string; amount: string }[] | null;
  estimateParts:
    { description: string; quantity: number; amount: string }[] | null;
  feedbackComment: string | null;
  internalCost: string | null;
  approvedAmount: string | null;
  estimateRevision: number | null;
  approvedAt: string | null;
};
const base = "/service-requests/reports/business";
const headers = [
  "Yêu cầu",
  "Tiêu đề",
  "Trạng thái",
  "Khách hàng ID",
  "Thiết bị ID",
  "Ngày tạo",
  "Chi nhánh ID",
  "Phiên bản dự toán duyệt",
  "Giá trị khách duyệt (VND)",
  "Chi phí nhân công, di chuyển nội bộ (VND)",
  "Điểm hài lòng",
  "Nhận xét",
];
const csvRow = (x: RecordRow) =>
  Object.fromEntries(
    headers.map((k, i) => [
      k,
      [
        x.requestNo,
        x.title,
        serviceLabels[x.status] ?? statusNames[x.status] ?? x.status,
        x.customerId,
        x.equipmentId,
        new Date(x.createdAt).toLocaleString("vi-VN", {
          timeZone: "Asia/Ho_Chi_Minh",
        }),
        x.branchId ?? "",
        String(x.estimateRevision ?? ""),
        x.approvedAmount ?? "",
        x.internalCost ?? "",
        String(x.rating ?? ""),
        x.feedbackComment ?? "",
      ][i],
    ]),
  );

type BusinessPage = Page<RecordRow> & { summary: Stats };
type Named = { id: string; name: string };
const tabs = ["Tổng quan", "Chi phí dịch vụ", "Phản hồi khách hàng"];
function customer(id: string) {
  return <RelatedName area="organization" path={"/customers/" + id} />;
}

function OrderParts({ order }: { order: { id: string; workOrderNo: string } }) {
  const parts = useDirectory<
    {
      partSnapshot?: { name?: string; sku?: string };
      quantityConfirmedUsed: number | string | null;
    }[]
  >("inventory", "/work-orders/" + order.id + "/parts");
  const used = parts.value?.filter(
    (part) => Number(part.quantityConfirmedUsed) > 0,
  );
  return (
    <div className="rp-parts">
      <Link to={"/app/work-orders/" + order.id}>{order.workOrderNo}</Link>
      {parts.loading ? (
        " · Đang tải…"
      ) : parts.error ? (
        " · Không tải được dữ liệu kho"
      ) : used?.length ? (
        <ul>
          {used.map((part, i) => (
            <li key={i}>
              {part.partSnapshot?.name ?? part.partSnapshot?.sku ?? "Phụ tùng"}{" "}
              × {part.quantityConfirmedUsed}
            </li>
          ))}
        </ul>
      ) : (
        " · Chưa có phụ tùng xác nhận dùng"
      )}
    </div>
  );
}
function Usage({ id }: { id: string }) {
  const [page, turn] = useState(1);
  const orders = useDirectory<Page<{ id: string; workOrderNo: string }>>(
    "workorders",
    "/work-orders?serviceRequestId=" + id + "&pageSize=20&page=" + page,
  );
  return (
    <section>
      <h3>Phụ tùng đã xác nhận dùng</h3>
      {orders.error ||
        (orders.loading
          ? "Đang tải lệnh…"
          : !orders.value?.total
            ? "Chưa có lệnh công việc."
            : orders.value.items.map((order) => (
                <OrderParts key={order.id} order={order} />
              )))}
      {(orders.value?.total ?? 0) > 20 && (
        <DirectoryPagination
          page={page}
          total={orders.value!.total}
          label="lệnh"
          onChange={turn}
        />
      )}
    </section>
  );
}
export default function ServiceBusinessReport({ initial }: { initial: Scope }) {
  const { profile } = useSession();
  const admin = profile?.roles.includes("TENANT_ADMIN");
  const [params, setParams] = useSearchParams();
  const tab =
    params.get("tab") === "feedback" ? 2 : params.get("tab") === "cost" ? 1 : 0;
  const storageKey =
    "servio.reports.v2:" +
    profile?.tenantId +
    ":" +
    profile?.id +
    ":" +
    profile?.roles.join(",");
  const [saved] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") ?? {};
    } catch {
      return {};
    }
  });
  const explicit = ["from", "to", "branchId"].some((k) => params.has(k));
  const remembered =
    !explicit && saved.from && saved.to
      ? { from: saved.from, to: saved.to, branchId: saved.branchId ?? "" }
      : initial;
  const scope = { ...remembered, branchId: admin ? remembered.branchId : "" };
  const company = useDirectory<Named>("organization", "/staff/me/company");
  const companyName = company.value?.name ?? "Servio";
  const [category, setCategory] = useState(saved.category ?? "");
  const [service, setService] = useState(saved.service ?? "");
  const [sort, setSort] = useState(saved.sort ?? "created");
  const [dir, setDir] = useState(saved.dir ?? "desc");
  const [updated, stamp] = useState("");
  const [draft, setDraft] = useState(scope);
  const [custom, setCustom] = useState(false);
  const [revision, reload] = useState(0);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [selected, select] = useState<RecordRow>();
  const scopeKey = JSON.stringify([scope.branchId, scope.from, scope.to]);
  const [previousScope, rememberScope] = useState(scopeKey);
  const [previousTab, rememberTab] = useState(tab);
  if (previousScope !== scopeKey || previousTab !== tab) {
    if (previousScope !== scopeKey) {
      rememberScope(scopeKey);
      setDraft(scope);
      setCustom(false);
    }
    rememberTab(tab);
    setPage(1);
    select(undefined);
  }
  const [advanced, toggle] = useState(false);
  const [q, search] = useState(saved.q ?? "");
  const [term, find] = useState(saved.term ?? "");
  const [customerId, pick] = useState(saved.customerId ?? "");
  const [rating, rate] = useState(saved.rating ?? "rated");
  const [cost, choose] = useState(saved.cost ?? "");
  const categories = useDirectory<Named[]>(
    "assetM2",
    advanced && tab ? "/equipment-catalog/categories?q=" : null,
  );
  useEffect(() => {
    try {
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({
          from: scope.from,
          to: scope.to,
          branchId: scope.branchId,
          q,
          term,
          customerId,
          rating,
          cost,
          service,
          category,
          sort,
          dir,
        }),
      );
    } catch {
      /* Browser storage can be disabled. */
    }
  }, [
    storageKey,
    scope.from,
    scope.to,
    scope.branchId,
    q,
    term,
    customerId,
    rating,
    cost,
    service,
    category,
    sort,
    dir,
  ]);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
  const start = today.slice(0, 7) + "-01",
    last = shift(start, -1);
  const presets: Record<string, [string, string, string]> = {
    month: ["Tháng này", start, today],
    today: ["Hôm nay", today, today],
    yesterday: ["Hôm qua", shift(today, -1), shift(today, -1)],
    week: ["7 ngày qua", shift(today, -6), today],
    recent: ["30 ngày qua", shift(today, -29), today],
    last: ["Tháng trước", last.slice(0, 7) + "-01", last],
    quarter: [
      "Quý này",
      today.slice(0, 5) +
        String(
          1 + 3 * Math.floor((Number(today.slice(5, 7)) - 1) / 3),
        ).padStart(2, "0") +
        "-01",
      today,
    ],
    year: ["Năm nay", today.slice(0, 4) + "-01-01", today],
  };
  const valid =
    scope.from <= scope.to &&
    Number.isFinite(Date.parse(scope.to) - Date.parse(scope.from));
  const branches = useBranches(!!admin, revision);
  const names = new Map<string, string>(
    branches.items.map((x) => [x.id, x.name] as const),
  );

  const customers = useDirectory<Page<Named>>(
    "organization",
    advanced && tab
      ? "/customers?pageSize=100&q=" + encodeURIComponent(term)
      : null,
  );
  function navigate(next: number, filter: Scope) {
    const p = new URLSearchParams({
      ...filter,
      tab: ["overview", "cost", "feedback"][next],
    });
    if (!filter.branchId) p.delete("branchId");
    setParams(p);
    setPage(1);
    setError("");
    select(undefined);
  }
  const query = new URLSearchParams({
    from: scope.from,
    to: scope.to,
    page: String(page),
    pageSize: tab ? "20" : "1",
  });
  if (scope.branchId) query.set("branchId", scope.branchId);
  if (tab && q.trim()) query.set("q", q.trim());
  if (tab && customerId) query.set("customerId", customerId);
  if (tab && category) query.set("categoryId", category);
  if (tab && service) query.set("serviceType", service);
  const activeSort =
    (tab === 1 && ["rating", "feedback"].includes(sort)) ||
    (tab === 2 && ["approved", "internal"].includes(sort))
      ? "created"
      : sort;
  if (tab) {
    query.set("sort", activeSort);
    query.set("direction", dir);
  }
  if (tab === 2) query.set("rating", rating);
  if (tab === 1 && cost) query.set("cost", cost);
  const data = useDirectory<BusinessPage>(
    "requestsLive",
    valid ? base + "?" + query : null,
    revision,
  );
  const woQuery = new URLSearchParams({
    from: scope.from + "T00:00:00+07:00",
    to: (valid ? shift(scope.to, 1) : scope.to) + "T00:00:00+07:00",
  });
  if (scope.branchId) woQuery.set("branchId", scope.branchId);
  const orders = useDirectory<Orders>(
    "workorders",
    !tab && valid ? "/reports/work-orders/summary?" + woQuery : null,
    revision,
  );
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      stamp(data.value && (tab || orders.value)
        ? new Date().toLocaleTimeString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
        : "");
    });
    return () => cancelAnimationFrame(frame);
  }, [tab, data.value, orders.value]);
  const currentOrders =
    orders.value?.types &&
    orders.value.outcomes &&
    orders.value.daily &&
    orders.value.branches
      ? orders.value
      : null;
  const summary =
    data.value?.summary?.repeated && data.value.summary.distribution
      ? data.value.summary
      : undefined;
  if (!admin)
    for (const row of [
      ...(orders.value?.branches ?? []),
      ...(summary?.branchRatings ?? []),
    ])
      if (row.branchId) names.set(row.branchId, "Chi nhánh phụ trách");
  function reset() {
    setCategory("");
    setService("");
    setSort("created");
    setDir("desc");
    search("");
    pick("");
    find("");
    rate("rated");
    choose("");
    setPage(1);
    toggle(false);
  }
  async function exportFile(format: "csv" | "xlsx") {
    if (busy) return;
    setBusy(true);
    setError("");
    const generation = getSessionGeneration();
    try {
      let all: RecordRow[] = [];
      const seen = new Set<string>();
      let total = data.value?.total ?? 0;
      for (let p = 1; all.length < total; p++) {
        const q = new URLSearchParams(query);
        q.set("page", String(p));
        q.set("pageSize", "100");
        const result = await api.requestsLive<BusinessPage>(base + "?" + q);
        if (getSessionGeneration() !== generation) return;
        if (
          result.total !== total ||
          !result.items.length ||
          result.items.some((x) => seen.has(x.id))
        )
          throw Error(
            "Danh sách thay đổi trong lúc xuất. Hãy làm mới và thử lại.",
          );
        result.items.forEach((x) => seen.add(x.id));
        all = all.concat(result.items);
        total = result.total;
      }
      const fields = headers.filter((_, i) =>
        tab === 2 ? i < 7 || i >= 10 : i < 10,
      );
      const rows = all.map(csvRow);
      downloadBlob(
        new Blob(
          [
            format === "csv"
              ? makeCsv(fields, rows)
              : makeXlsxWorkbook([
                  {
                    headers: fields,
                    rows,
                    name: tab === 2 ? "Phản hồi khách hàng" : "Chi phí dịch vụ",
                    report: {
                      company: companyName,
                      period:
                        scope.from +
                        " – " +
                        scope.to +
                        " · " +
                        (names.get(scope.branchId) ??
                          (admin
                            ? "Toàn doanh nghiệp"
                            : "Chi nhánh phụ trách")),
                    },
                  },
                ]),
          ],
          {
            type:
              format === "csv"
                ? "text/csv;charset=utf-8"
                : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ),
        (tab === 2 ? "phan-hoi-" : "chi-phi-") +
          scope.from +
          "-" +
          scope.to +
          "." +
          format,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="ws-page rp service-business-report">
      <div className="rp-row">
        <div>
          <h1>Báo cáo dịch vụ</h1>
          {updated && <small>Cập nhật lúc {updated} · Giờ Việt Nam</small>}
        </div>
        <button
          className="ws-button ws-button--secondary"
          onClick={() => {
            reload((v) => v + 1);
            setError("");
          }}
        >
          Làm mới
        </button>
      </div>
      <form
        className="rp-filter"
        onSubmit={(e) => {
          e.preventDefault();
          navigate(tab, draft);
          reload((v) => v + 1);
        }}
      >
        {admin && (
          <label>
            Chi nhánh
            <select
              value={draft.branchId}
              onChange={(e) => setDraft({ ...draft, branchId: e.target.value })}
            >
              <option value="">Toàn doanh nghiệp</option>
              {draft.branchId && !names.has(draft.branchId) && (
                <option value={draft.branchId}>Chi nhánh đã chọn</option>
              )}
              {branches.items.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Khoảng thời gian
          <select
            value={
              custom
                ? "custom"
                : (Object.keys(presets).find(
                    (k) =>
                      presets[k][1] === draft.from &&
                      presets[k][2] === draft.to,
                  ) ?? "custom")
            }
            onChange={(e) => {
              const k = e.target.value;
              setCustom(k === "custom");
              if (presets[k])
                setDraft({ ...draft, from: presets[k][1], to: presets[k][2] });
            }}
          >
            {Object.entries(presets).map(([k, [label]]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
            <option value="custom">Tùy chọn</option>
          </select>
        </label>
        <label>
          Từ ngày
          <input
            type="date"
            required
            value={draft.from}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label>
          Đến ngày
          <input
            type="date"
            required
            min={draft.from}
            value={draft.to}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <button className="ws-button">Áp dụng</button>
      </form>
      {!valid && (
        <p role="alert">Ngày bắt đầu phải trước hoặc trùng ngày kết thúc.</p>
      )}
      {(scope.from !== draft.from ||
        scope.to !== draft.to ||
        draft.branchId !== scope.branchId) && (
        <small>Đang xem bộ lọc cũ. Nhấn Áp dụng để cập nhật.</small>
      )}
      <nav aria-label="Loại báo cáo">
        {tabs.map((t, i) => (
          <button
            key={t}
            aria-current={i === tab ? "page" : undefined}
            onClick={() => navigate(i, scope)}
          >
            {t}
          </button>
        ))}
      </nav>
      {[branches.error, data.error, orders.error, error].map((message, i) =>
        message ? (
          <p key={i} role="alert">
            {message}
          </p>
        ) : null,
      )}
      {((orders.value && !currentOrders) || (data.value && !summary)) && (
        <p role="alert">
          Dịch vụ báo cáo chưa cập nhật. Hãy khởi động lại backend và làm mới
          trang.
        </p>
      )}
      {!tab && currentOrders && (
        <Overview
          key={scope.from + scope.to + scope.branchId}
          orders={currentOrders}
          company={companyName}
          revision={revision}
          feedback={() => {
            reset();
            navigate(2, scope);
          }}
          stats={summary}
          scope={scope}
          names={names}
        />
      )}
      {(orders.loading || data.loading) && (
        <small role="status">Đang cập nhật số liệu…</small>
      )}
      {tab !== 0 && (
        <>
          <section className="rp-tools">
            <div className="rp-row">
              <input
                aria-label="Tìm yêu cầu"
                type="search"
                placeholder="Mã hoặc tiêu đề yêu cầu…"
                maxLength={200}
                value={q}
                onChange={(e) => {
                  search(e.target.value);
                  setPage(1);
                }}
              />
              {tab === 2 && (
                <select
                  aria-label="Mức đánh giá"
                  value={rating}
                  onChange={(e) => {
                    rate(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="rated">Tất cả đánh giá</option>
                  <option value="low">Đánh giá thấp (1–2 sao)</option>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} sao
                    </option>
                  ))}
                </select>
              )}
              <button
                className="ws-button ws-button--secondary"
                aria-expanded={advanced}
                onClick={() => toggle(!advanced)}
              >
                Lọc nâng cao{" "}
                {category || service || customerId || (tab === 1 && cost)
                  ? "•"
                  : ""}
              </button>
              {(category ||
                service ||
                q ||
                customerId ||
                (tab === 1 ? cost : rating !== "rated")) && (
                <button
                  className="ws-button ws-button--secondary"
                  onClick={reset}
                >
                  Xóa lọc
                </button>
              )}
              <ExportMenu
                disabled={busy || data.loading || !data.value?.total}
                run={exportFile}
              />
            </div>
            {advanced && (
              <div className="rp-extra">
                <label>
                  Loại thiết bị
                  <select
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả loại máy</option>
                    {categories.value?.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Loại dịch vụ
                  <select
                    value={service}
                    onChange={(e) => {
                      setService(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả dịch vụ</option>
                    <option value="REPAIR">Sửa chữa</option>
                    <option value="WARRANTY">Bảo hành</option>
                    <option value="MAINTENANCE">Bảo trì</option>
                    <option value="INSPECTION">Khảo sát</option>
                  </select>
                </label>
                {categories.error && <p role="alert">{categories.error}</p>}
                <label>
                  Tìm khách hàng
                  <input
                    type="search"
                    value={term}
                    maxLength={100}
                    onChange={(e) => {
                      find(e.target.value);
                      pick("");
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  Khách hàng
                  <select
                    value={customerId}
                    onChange={(e) => {
                      pick(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả khách hàng</option>
                    {customers.value?.items.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
                {tab === 1 && (
                  <label>
                    Đối chiếu
                    <select
                      value={cost}
                      onChange={(e) => {
                        choose(e.target.value);
                        setPage(1);
                      }}
                    >
                      <option value="">Mọi hồ sơ</option>
                      <option value="approved">Có dự toán đã duyệt</option>
                      <option value="recorded">Đã ghi chi phí</option>
                      <option value="missing">Chưa ghi chi phí</option>
                    </select>
                  </label>
                )}
                {customers.error && <p role="alert">{customers.error}</p>}
              </div>
            )}
          </section>
          {summary &&
            (tab === 1 ? (
              <div className="rp-metrics rp-cost">
                <div>
                  <span>Dự toán khách đã duyệt</span>
                  <strong>{costMoney(summary.approvedAmount)}</strong>
                  <small>Giá trị duyệt tại yêu cầu, chưa xác nhận thu</small>
                </div>
                <div>
                  <span>Chi phí nội bộ</span>
                  <strong>{costMoney(summary.internalCost)}</strong>
                  <small>Nhân công và di chuyển đã ghi nhận</small>
                </div>
                <div>
                  <span>Hồ sơ có dự toán đã duyệt</span>
                  <strong>{summary.approvedCount}</strong>
                  <small>Trong {data.value?.total} yêu cầu</small>
                </div>
              </div>
            ) : (
              <section className="rp-feedback">
                <div>
                  <h2>Điểm trung bình</h2>
                  <strong>
                    {summary.averageRating
                      ? Number(summary.averageRating).toLocaleString("vi-VN") +
                        " / 5"
                      : "—"}
                  </strong>
                  <small>{summary.feedbackCount} đánh giá phù hợp</small>
                  <p className="rp-coverage">
                    {summary.eligibleCount ? (
                      <>
                        <b>
                          {Math.round(
                            (1000 * summary.ratedCount) / summary.eligibleCount,
                          ) / 10}
                          %
                        </b>{" "}
                        đã phản hồi · {summary.ratedCount}/
                        {summary.eligibleCount} hồ sơ đã đóng
                      </>
                    ) : (
                      "Chưa có hồ sơ đã đóng"
                    )}
                  </p>
                  <button
                    className="rp-alert"
                    aria-pressed={rating === "low"}
                    onClick={() => {
                      rate(rating === "low" ? "rated" : "low");
                      setPage(1);
                    }}
                  >
                    {summary.lowCount} đánh giá 1–2 sao{" "}
                    {rating === "low" ? "· Xem tất cả" : "↗"}
                  </button>
                  <small>
                    Tỷ lệ và số đánh giá thấp tính trên mọi mức sao.
                  </small>
                </div>
                <div>
                  {[5, 4, 3, 2, 1].map((n) => (
                    <div className="rp-line" key={n}>
                      {n} ★
                      <meter
                        min={0}
                        max={summary.feedbackCount || 1}
                        value={summary.distribution[n - 1]}
                        aria-label={n + " sao"}
                      />
                      <b>{summary.distribution[n - 1]}</b>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          <section>
            <div className="rp-row">
              <h2>
                {tab === 1 ? "Đối chiếu chi phí" : "Phản hồi khách hàng"} ·{" "}
                {data.value?.total ?? "—"}
              </h2>
              <small>Theo ngày tạo yêu cầu · Giờ Việt Nam</small>
            </div>
            <div className="rp-scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Yêu cầu",
                      "Khách hàng / Thiết bị",
                      ...(tab === 1
                        ? ["Khách duyệt", "Chi phí nội bộ", "Hồ sơ"]
                        : ["Đánh giá", "Nhận xét"]),
                    ].map((t, i) => {
                      const key = [
                        "created",
                        "",
                        tab === 1 ? "approved" : "rating",
                        tab === 1 ? "internal" : "",
                        "",
                      ][i];
                      return (
                        <th
                          key={t}
                          aria-sort={
                            key === activeSort
                              ? dir === "asc"
                                ? "ascending"
                                : "descending"
                              : undefined
                          }
                        >
                          {key ? (
                            <button
                              onClick={() => {
                                setDir(
                                  activeSort === key && dir === "desc"
                                    ? "asc"
                                    : "desc",
                                );
                                setSort(key);
                                setPage(1);
                              }}
                            >
                              {i === 0 ? "Yêu cầu · Ngày tạo" : t}{" "}
                              {key === activeSort
                                ? dir === "asc"
                                  ? "↑"
                                  : "↓"
                                : "↕"}
                            </button>
                          ) : (
                            t
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {data.value?.items.map((x) => (
                    <tr
                      key={x.id}
                      className={
                        tab === 2 && x.rating && x.rating <= 2
                          ? "rp-concern"
                          : undefined
                      }
                    >
                      <td>
                        <Link to={"/app/service-requests/" + x.id}>
                          {x.requestNo}
                        </Link>
                        <strong>{x.title}</strong>
                        <small>
                          {new Date(x.createdAt).toLocaleDateString("vi-VN", {
                            timeZone: "Asia/Ho_Chi_Minh",
                          })}{" "}
                          ·{" "}
                          {serviceLabels[x.status] ??
                            statusNames[x.status] ??
                            x.status}
                        </small>
                      </td>
                      <td>
                        {customer(x.customerId)}
                        <small>
                          <RelatedName
                            area="assetM2"
                            path={"/equipment/" + x.equipmentId}
                          />
                        </small>
                      </td>
                      {tab === 1 ? (
                        <>
                          <td>
                            {costMoney(x.approvedAmount)}
                            {x.estimateRevision && (
                              <small>Phiên bản {x.estimateRevision}</small>
                            )}
                          </td>
                          <td>{costMoney(x.internalCost)}</td>
                          <td>
                            <button
                              className="ws-button ws-button--secondary"
                              onClick={() => select(x)}
                            >
                              Chi tiết
                            </button>
                          </td>
                        </>
                      ) : (
                        <>
                          <td>
                            <b
                              className={
                                Number(x.rating) <= 2 ? "rp-low" : "rp-score"
                              }
                            >
                              {x.rating} ★
                            </b>
                            <small>
                              {x.feedbackAt &&
                                new Date(x.feedbackAt).toLocaleDateString(
                                  "vi-VN",
                                  { timeZone: "Asia/Ho_Chi_Minh" },
                                )}
                            </small>
                          </td>
                          <td>{x.feedbackComment || "Không có nhận xét"}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {data.value?.total === 0 && (
              <p className="rp-empty">Không có hồ sơ phù hợp với bộ lọc.</p>
            )}
            <DirectoryPagination
              page={page}
              total={data.value?.total ?? 0}
              label="hồ sơ"
              onChange={setPage}
            />
          </section>
        </>
      )}
      {selected && (
        <AdminDialog
          title="Phiếu tổng hợp giá trị dịch vụ"
          close={() => select(undefined)}
        >
          <div className="business-document">
            <p>
              {selected.requestNo} · {selected.title}
            </p>
            <dl>
              <dt>Dự toán được duyệt</dt>
              <dd>
                {selected.estimateRevision
                  ? "Phiên bản " + selected.estimateRevision
                  : "Chưa có"}
              </dd>
              <dt>Khách hàng</dt>
              <dd>{customer(selected.customerId)}</dd>
              <dt>Thiết bị</dt>
              <dd>
                <RelatedName
                  area="assetM2"
                  path={"/equipment/" + selected.equipmentId}
                />
              </dd>
              <dt>Chi phí nội bộ</dt>
              <dd>{costMoney(selected.internalCost)}</dd>
              {selected.costItems?.map((c, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>
                    {serviceLabels[c.type] ?? c.type} · {c.description}
                  </dt>
                  <dd>{costMoney(c.amount)}</dd>
                </div>
              ))}
              {selected.estimateParts?.map((c, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>
                    Phụ tùng dự toán · {c.description} × {c.quantity}
                  </dt>
                  <dd>{costMoney(c.amount)}</dd>
                </div>
              ))}
              <dt>Giá trị khách đã chấp thuận</dt>
              <dd>{costMoney(selected.approvedAmount)}</dd>
              <dt>Thời điểm chấp thuận</dt>
              <dd>
                {selected.approvedAt
                  ? new Date(selected.approvedAt).toLocaleString("vi-VN", {
                      timeZone: "Asia/Ho_Chi_Minh",
                    })
                  : "Chưa ghi nhận"}
              </dd>
              <dt>Trạng thái hồ sơ</dt>
              <dd>
                {serviceLabels[selected.status] ??
                  statusNames[selected.status] ??
                  selected.status}
              </dd>
            </dl>
            <Usage id={selected.id} />
            <p>
              Phiếu dùng để đối chiếu và bàn giao cho bộ phận kế toán. Xem chi
              tiết hạng mục và xác nhận trong hồ sơ dự toán nguồn.
            </p>
            <p>Không phải hóa đơn thuế hoặc xác nhận thanh toán.</p>
            <div className="business-export">
              <Link
                className="ws-button"
                to={"/app/service-requests/" + selected.id}
              >
                Mở hồ sơ nguồn
              </Link>
              <button
                className="ws-button ws-button--secondary"
                onClick={() =>
                  downloadBlob(
                    new Blob([makeCsv(headers, [csvRow(selected)])], {
                      type: "text/csv;charset=utf-8",
                    }),
                    selected.requestNo + "-ban-giao-ke-toan.csv",
                  )
                }
              >
                <Download size={16} />
                Tải phiếu CSV
              </button>
            </div>
          </div>
        </AdminDialog>
      )}
    </div>
  );
}
