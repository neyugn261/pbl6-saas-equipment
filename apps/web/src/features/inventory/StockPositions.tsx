import { useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useSession, getSessionGeneration } from "../../auth/session";
import { useWorkspaceData } from "../workspace/workspace-data";
import { DataState, Pagination } from "../workspace/WorkspaceUI";
import type { Page } from "../../types/domain";
import { quantityText } from "../workspace/ui-values";
import { StockMutation } from "./stock-mutation";
import { positionLabel, type StockPosition } from "./stock-position-data";
export function PositionSummary({
  positions,
}: {
  positions?: StockPosition[];
}) {
  if (!positions?.length) return <>Chưa có vị trí có hàng</>;
  return (
    <ul className="inventory-position-summary">
      {positions.map((p) => (
        <li key={p.id}>
          {positionLabel(p)}
          {p.traceCode && ` · ${p.traceCode}`}
          <small>
            {quantityText(p.quantity)} hàng tốt
            {Number(p.quarantine) > 0 &&
              ` · ${quantityText(p.quarantine)} cách ly`}
          </small>
        </li>
      ))}
    </ul>
  );
}

export function StockPositions({
  warehouseId,
  partId,
  onSaved,
  manage = true,
  stockId,
}: {
  warehouseId: string;
  partId: string;
  onSaved: () => void;
  manage?: boolean;
  stockId?: string;
}) {
  const { profile } = useSession();
  const [revision, setRevision] = useState(0),
    [mode, setMode] = useState("move"),
    [sourceId, setSourceId] = useState(""),
    [condition, setCondition] = useState("GOOD");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const locked = useRef(false);
  const scope = `${profile?.tenantId}:${profile?.id}:${warehouseId}:${partId}`;
  const generation = getSessionGeneration();
  const mutation = useMemo(
    () => new StockMutation(scope, generation, "positions"),
    [scope, generation],
  );
  const base = `/warehouses/${warehouseId}/parts/${partId}`;
  const positions = useWorkspaceData<StockPosition[]>(
    "inventory",
    `${base}/positions`,
    revision,
  );
  const source = positions.data?.find((p) => p.id === sourceId);
  const reload = () => setRevision((v) => v + 1);
  async function execute(body?: Record<string, unknown>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await mutation.execute(
        body
          ? {
              mode: "SUPPORT",
              path: `${base}/${mode === "move" ? "position-moves" : "count"}`,
              body,
            }
          : undefined,
      );
      setNotice(
        mode === "move"
          ? "Đã chuyển vị trí; tổng tồn kho giữ nguyên."
          : "Đã ghi nhận kết quả kiểm kê.",
      );
      setSourceId("");
      reload();
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể ghi nhận.");
      reload();
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!source) return;
    const f = Object.fromEntries(new FormData(e.currentTarget));
    void execute(
      mode === "move"
        ? {
            sourcePositionId: source.id,
            quantity: String(f.quantity).trim().replace(",", "."),
            expectedQuantity:
              condition === "GOOD" ? source.quantity : source.quarantine,
            condition,
            shelf: String(f.shelf).trim(),
            level: String(f.level).trim(),
            bin: String(f.bin).trim(),
            reason: f.reason,
          }
        : {
            positionId: source.id,
            countedQuantity: String(f.countedQuantity).trim().replace(",", "."),
            expectedQuantity: source.quantity,
            reason: f.reason,
          },
    );
  }
  return (
    <section className="inventory-ops-card">
      <div className="inventory-ops-heading">
        <div>
          <h3>Vị trí lưu trữ</h3>
          <p>
            Số lượng theo từng kệ, tầng, ô và lô/serial. Hàng tốt gồm cả phần
            đang giữ cho phiếu.
          </p>
        </div>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          onClick={reload}
        >
          <RefreshCw size={14} /> Làm mới
        </button>
      </div>
      <DataState {...positions} retry={reload}>
        {positions.data?.length ? (
          <div className="ws-table-wrap">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Vị trí</th>
                  <th>Lô / serial</th>
                  <th>Hàng tốt</th>
                  <th>Cách ly</th>
                </tr>
              </thead>
              <tbody>
                {positions.data.map((p) => (
                  <tr key={p.id}>
                    <td data-label="Vị trí">{positionLabel(p)}</td>
                    <td data-label="Lô / serial">
                      {p.traceCode || "Không theo dõi"}
                    </td>
                    <td data-label="Hàng tốt">{quantityText(p.quantity)}</td>
                    <td data-label="Cách ly">{quantityText(p.quarantine)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="inventory-muted">Chưa có hàng tại vị trí nào.</p>
        )}
      </DataState>
      {stockId && (
        <StockPositionHistory stockId={stockId} revision={revision} />
      )}
      {manage && (
        <details className="inventory-position-editor">
          <summary>Chuyển một phần / kiểm kê tại vị trí</summary>
          <p className="inventory-muted">
            Chuyển vị trí trong cùng kho giữ nguyên lô, serial, tình trạng và
            tổng số lượng.
          </p>
          {mutation.pending && (
            <div className="inventory-warning">
              Lần gửi trước chưa rõ kết quả.{" "}
              <button
                className="ws-button"
                type="button"
                disabled={busy}
                onClick={() => void execute()}
              >
                Gửi lại đúng giao dịch
              </button>
            </div>
          )}
          <form onSubmit={submit}>
            <fieldset
              className="inventory-ops-form"
              disabled={busy || !!mutation.pending || !!mutation.storageError}
            >
              <label>
                Thao tác
                <select
                  value={mode}
                  onChange={(e) => {
                    setMode(e.target.value);
                    setSourceId("");
                  }}
                >
                  <option value="move">Chuyển một phần sang vị trí khác</option>
                  <option value="count">Kiểm kê hàng tốt tại một vị trí</option>
                </select>
              </label>
              <label>
                Vị trí nguồn
                <select
                  required
                  value={sourceId}
                  onChange={(e) => setSourceId(e.target.value)}
                >
                  <option value="">Chọn vị trí và lô/serial</option>
                  {positions.data?.map((p) => (
                    <option key={p.id} value={p.id}>
                      {positionLabel(p)}
                      {p.traceCode && ` · ${p.traceCode}`} · tốt{" "}
                      {quantityText(p.quantity)} / cách ly{" "}
                      {quantityText(p.quarantine)}
                    </option>
                  ))}
                </select>
              </label>
              {mode === "move" ? (
                <>
                  <label>
                    Tình trạng chuyển
                    <select
                      value={condition}
                      onChange={(e) => setCondition(e.target.value)}
                    >
                      <option value="GOOD">Hàng tốt</option>
                      <option value="QUARANTINE">Hàng cách ly</option>
                    </select>
                  </label>
                  <label>
                    Số lượng chuyển
                    <input name="quantity" required inputMode="decimal" />
                    <small>
                      Tại nguồn:{" "}
                      {quantityText(
                        source
                          ? condition === "GOOD"
                            ? source.quantity
                            : source.quarantine
                          : "0",
                      )}
                    </small>
                  </label>
                  <div className="inventory-form-span inventory-position-destination">
                    <ArrowRight size={16} /> Vị trí đích
                  </div>
                  <label>
                    Kệ
                    <input name="shelf" required maxLength={50} />
                  </label>
                  <label>
                    Tầng
                    <input name="level" required maxLength={50} />
                  </label>
                  <label>
                    Ô/ngăn
                    <input name="bin" maxLength={50} />
                  </label>
                </>
              ) : (
                <label>
                  Số đếm hàng tốt
                  <input name="countedQuantity" required inputMode="decimal" />
                  <small>
                    Mốc đối chiếu: {quantityText(source?.quantity ?? "0")}. Nếu
                    số lượng thay đổi, cần tải lại và đếm lại.
                  </small>
                </label>
              )}
              <label className="inventory-form-span">
                Lý do
                <input name="reason" required maxLength={2000} />
              </label>
              <button className="ws-button" disabled={!source}>
                {busy ? "Đang ghi nhận…" : "Xác nhận"}
              </button>
            </fieldset>
          </form>
        </details>
      )}
      {(error || mutation.storageError) && (
        <p role="alert" className="m1-error">
          {error || mutation.storageError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </section>
  );
}

function StockPositionHistory({
  stockId,
  revision,
}: {
  stockId: string;
  revision: number;
}) {
  const [open, setOpen] = useState(false),
    [page, setPage] = useState(1),
    [refresh, setRefresh] = useState(0);
  const history = useWorkspaceData<
    Page<{
      id: string;
      action: string;
      createdAt: string;
      before?: StockPosition;
      after?: {
        quantity?: string;
        condition?: string;
        reason?: string;
        destination?: StockPosition;
      };
    }>
  >(
    "inventory",
    open
      ? `/inventory-audit?entityType=STOCK&entityId=${stockId}&page=${page}&pageSize=20`
      : null,
    revision + refresh,
  );
  return (
    <details
      className="inventory-position-editor"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary>Nhật ký tồn và vị trí</summary>
      <DataState {...history} retry={() => setRefresh((v) => v + 1)}>
        {!history.loading && history.data && !history.data.items.length && (
          <p>Chưa có thay đổi vị trí hoặc cấu hình tồn.</p>
        )}
        <ul className="inventory-position-history">
          {history.data?.items.map((row) => (
            <li key={row.id}>
              <strong>
                {row.action === "POSITION_MOVED"
                  ? "Chuyển một phần"
                  : row.action === "LOCATION_MOVED"
                    ? "Chuyển vị trí"
                    : "Cập nhật cấu hình tồn"}
              </strong>
              <small>
                {new Date(row.createdAt).toLocaleString("vi-VN", {
                  timeZone: "Asia/Ho_Chi_Minh",
                })}
              </small>
              {row.action === "POSITION_MOVED" &&
                row.before &&
                row.after?.destination && (
                  <p>
                    {positionLabel(row.before)} →{" "}
                    {positionLabel(row.after.destination)} ·{" "}
                    {quantityText(row.after.quantity ?? "0")}{" "}
                    {row.after.condition === "QUARANTINE"
                      ? "hàng cách ly"
                      : "hàng tốt"}
                    {row.before.traceCode && ` · ${row.before.traceCode}`}
                  </p>
                )}
              {row.after?.reason && <p>{row.after.reason}</p>}
            </li>
          ))}
        </ul>
        {!!history.data?.total && (
          <Pagination
            page={page}
            total={history.data.total}
            onChange={setPage}
          />
        )}
      </DataState>
    </details>
  );
}
