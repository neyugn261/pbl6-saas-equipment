import { useState, useRef } from "react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { useWorkspaceData } from "../workspace/workspace-data";
import { RestockEditor } from "./RestockEditor";
import { StatusBadge } from "../../components/Badges";
import { Eye } from "lucide-react";
import TableToolbar from "../workspace/TableToolbar";
import { DirectoryPagination } from "../../routes/registration-shared";
import { WarehouseReceipt } from "./WarehouseReceipt";
import { receiptColumns } from "./warehouse-receipt-data";
import {
  downloadBlob,
  makeXlsxWorkbook,
  type WorkbookSheet,
} from "../equipment/spreadsheet";

export type Part = {
  id?: string;
  sku?: string;
  name: string;
  unit: string;
  groupName?: string;
  manufacturer?: string;
  manufacturerCode?: string;
  specifications?: string;
  trackingMode?: string;
  trackExpiry?: boolean;
  compatibleModels?: string[];
  allowFractional?: boolean;
  description?: string | null;
};
export type Picked = { partId?: string; part: Part; quantity: string };
type Line = {
  id: string;
  partId?: string;
  snapshot: Part;
  requested: string;
  approved: string | null;
  received: string;
  difference: string;
  note?: string;
};
export type Restock = {
  id: string;
  code: string;
  status: string;
  reason: string;
  version: number;
  neededOn?: string;
  createdAt: string;
  lines: Line[];
  discrepancy: boolean;
  history: { action: string; createdAt: string; note?: string }[];
  receipts: {
    id: string;
    receivedOn: string;
    reference?: string;
    entries: {
      sku: string;
      quantity: string;
      shelf: string;
      level: string;
      bin?: string;
      lotNumber?: string;
      serialNumber?: string;
    }[];
  }[];
};
type Warehouse = { id: string; name: string; status: string };
const labels: Record<string, string> = {
  SAVE: "Lưu nháp",
  DRAFT: "Nháp",
  SUBMITTED: "Chờ duyệt",
  RETURNED: "Cần chỉnh sửa",
  WAITING: "Chờ phụ tùng",
  REJECTED: "Đã từ chối",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn tất",
};
const date = (v: string) => new Date(v).toLocaleDateString("vi-VN");
function excel(
  row: Restock,
  warehouse: string,
  mode: "review" | "buy" | "receive",
) {
  const receiving = mode === "receive";
  const lines = row.lines.filter(
    (l) => mode === "review" || Number(l.approved) > 0,
  );
  const info: Record<string, string> = {
    restockCode: row.code,
    warehouse,
    reason: row.reason,
    neededOn: row.neededOn?.slice(0, 10) ?? "",
    status: labels[row.status],
  };
  if (receiving)
    Object.assign(info, {
      receivedOn: new Date().toLocaleDateString("en-CA", {
        timeZone: "Asia/Ho_Chi_Minh",
      }),
      documentReference: row.code,
      note: "",
    });
  const sheet: WorkbookSheet = receiving
    ? {
        name: "Phụ tùng",
        headers: receiptColumns,
        rows: lines.flatMap((l) => {
          const qty = Math.max(
            0,
            Math.round((Number(l.approved) - Number(l.received)) * 100) / 100,
          );
          if (!qty) return [];
          const p = l.snapshot;
          return [
            {
              sku: p.sku!,
              quantity: String(qty),
              name: p.name,
              unit: p.unit,
              groupName: p.groupName ?? "",
              trackingMode: p.trackingMode ?? "NONE",
            },
          ];
        }),
      }
    : {
        name: mode === "buy" ? "Danh sách cần mua" : "Đề xuất",
        headers: [
          "Mã",
          "Phụ tùng",
          "Nhóm",
          "Hãng",
          "Mã hãng",
          "Thông số",
          "Đơn vị",
          ...(mode === "buy"
            ? ["Cần mua"]
            : ["Đề xuất", "Duyệt", "Thực nhập", "Lý do"]),
        ],
        rows: lines.map((l) => {
          const p = l.snapshot;
          const values: Record<string, string> = {
            Mã: p.sku ?? "Mới",
            "Phụ tùng": p.name,
            Nhóm: p.groupName ?? "",
            Hãng: p.manufacturer ?? "",
            "Mã hãng": p.manufacturerCode ?? "",
            "Thông số": p.specifications ?? "",
            "Đơn vị": p.unit,
            "Cần mua": l.approved ?? "",
            "Đề xuất": l.requested,
            Duyệt: l.approved ?? "",
            "Thực nhập": l.received,
            "Lý do": l.note ?? "",
          };
          return values;
        }),
      };
  const bytes = makeXlsxWorkbook([
    {
      name: "Thông tin phiếu",
      headers: ["field", "value"],
      rows: Object.entries(info).map(([field, value]) => ({ field, value })),
    },
    sheet,
  ]);
  downloadBlob(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    row.code + "-" + mode + ".xlsx",
  );
}

export function RestockPanel({
  warehouse,
  rows,
  loading,
  loadError,
  admin,
  refresh,
  picked,
  clear,
  initialCode,
}: {
  initialCode: string | null;
  warehouse: Warehouse;
  rows: Restock[];
  loading?: boolean;
  loadError?: string;
  admin: boolean;
  refresh: () => void;
  picked: Picked[];
  clear: () => void;
}) {
  const path = "/warehouses/" + warehouse.id + "/restocks";
  const [focus, setFocus] = useState("");
  const [editing, setEditing] = useState(false);
  const [reason, setReason] = useState("");
  const [needed, setNeeded] = useState("");
  const [note, setNote] = useState("");
  const [decisions, setDecisions] = useState<
    Record<string, { quantity: string; note: string }>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const guard = useRef(false);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const filtered = rows.filter(
    (r) =>
      (!status || r.status === status) &&
      r.code.toLowerCase().includes(query.toLowerCase()),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / 20)),
  );
  function resetFilters() {
    setQuery("");
    setStatus("");
    setPage(1);
  }

  const row = rows.find((x) =>
    focus ? x.id === focus : !editing && x.code === initialCode,
  );
  const waiting = row?.status === "WAITING";
  const reviewing = admin && row?.status === "SUBMITTED";
  const editable =
    !admin && (!row || ["DRAFT", "RETURNED"].includes(row.status));
  const options = useWorkspaceData<{ groups: string[] }>(
    "inventory",
    editing ? path + "/options" : null,
  );
  function choose(r?: Restock, edit = false) {
    setFocus(r?.id ?? "");
    setEditing(edit);
    setNote("");
    setError("");
    setReason(r?.reason ?? "Bổ sung phụ tùng");
    setNeeded(r?.neededOn?.slice(0, 10) ?? "");
    setDecisions(
      Object.fromEntries(
        (r?.lines ?? []).map((l) => [
          l.id,
          { quantity: l.requested, note: "" },
        ]),
      ),
    );
  }
  async function send(action: string, payload?: object) {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setError("");
    const generation = getSessionGeneration();
    try {
      const saved = await api.inventory<{ id: string }>(
        payload ? path : path + "/" + row!.id + "/action",
        {
          method: "POST",
          body: payload
            ? {
                ...payload,
                id: row?.id,
                version: row?.version,
                reason,
                neededOn: needed || undefined,
              }
            : {
                action,
                version: row!.version,
                note: note.trim() || undefined,
                decisions:
                  action === "approve"
                    ? row!.lines.map((l) => ({
                        id: l.id,
                        ...(decisions[l.id] ?? { quantity: l.requested }),
                      }))
                    : undefined,
              },
        },
      );
      if (generation !== getSessionGeneration()) return;
      resetFilters();
      setFocus(saved.id);
      setEditing(false);
      setNote("");
      setDecisions({});
      if (payload) clear();
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không thể lưu phiếu.");
    } finally {
      guard.current = false;
      setBusy(false);
    }
  }
  const current: Picked[] = (row?.lines ?? []).map((l) => ({
    partId: l.partId,
    part: l.snapshot,
    quantity: l.requested,
  }));
  const merged = current.concat(
    picked.filter((item) => !current.some((l) => l.partId === item.partId)),
  );
  return (
    <section className="m1-card inventory-card restock-panel">
      <div className="restock-heading">
        <h2>Đề xuất bổ sung phụ tùng</h2>
        <div className="restock-tools">
          <button
            type="button"
            className="ws-button ws-button--secondary"
            disabled={busy || editing || loading}
            onClick={refresh}
          >
            {loadError ? "Thử lại" : "Làm mới"}
          </button>
          {!admin && (
            <button
              type="button"
              disabled={busy || editing || loading}
              className="ws-button"
              onClick={() => choose(undefined, true)}
            >
              + Lập phiếu{picked.length ? " (" + picked.length + ")" : ""}
            </button>
          )}
        </div>
      </div>
      {!editing && picked.length > 0 && (
        <div className="restock-selection">
          <div>
            <strong>Đã chọn {picked.length} phụ tùng từ tồn kho</strong>
            {rows.some((item) => item.status === "DRAFT") && (
              <span>Lập phiếu mới hoặc mở phiếu nháp và chọn “Sửa phiếu” để thêm phụ tùng.</span>
            )}
          </div>
          <button type="button" className="ws-button ws-button--secondary" onClick={clear}>
            Bỏ chọn
          </button>
        </div>
      )}
      {(loading || loadError || !rows.length) && (
        <div className="restock-state" role={loadError ? "alert" : "status"}>
          {loading ? (
            "Đang tải danh sách phiếu…"
          ) : loadError ? (
            <>
              <strong>Không tải được danh sách phiếu</strong>
              <span>{loadError}</span>
            </>
          ) : (
            <>
              <strong>Kho chưa có phiếu đề xuất</strong>
              <span>
                {admin
                  ? "Các phiếu do nhân viên kho lập sẽ xuất hiện tại đây."
                  : picked.length > 0
                    ? "Nhấn “Lập phiếu” để tạo phiếu với các phụ tùng đã chọn."
                    : "Chọn phụ tùng từ tab Tồn kho hoặc nhấn “Lập phiếu” để bắt đầu."}
              </span>
            </>
          )}
        </div>
      )}
      {!loading && !loadError && rows.length > 0 && (
        <div className="restock-list">
          <TableToolbar
            query={query}
            onQuery={(value) => {
              setQuery(value);
              setPage(1);
            }}
            placeholder="Tìm mã phiếu…"
            onReset={resetFilters}
          >
            <label className="ws-label">
              Trạng thái
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(labels)
                  .filter(([key]) => key !== "SAVE")
                  .map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
              </select>
            </label>
          </TableToolbar>
          <div
            className="inventory-table-scroll"
            role="region"
            aria-label="Danh sách phiếu đề xuất"
            tabIndex={0}
          >
            <table className="inventory-list-table">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Ngày lập</th>
                  <th>Ngày cần</th>
                  <th>Số dòng</th>
                  <th>Trạng thái</th>
                  <th className="inventory-row-actions" scope="col">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered
                  .slice((currentPage - 1) * 20, currentPage * 20)
                  .map((r) => (
                    <tr key={r.id} aria-selected={row?.id === r.id}>
                      <td>
                        <button
                          className="ws-text-link"
                          disabled={busy}
                          onClick={() => choose(r)}
                        >
                          {r.code}
                        </button>
                      </td>
                      <td>{date(r.createdAt)}</td>
                      <td>{r.neededOn ? date(r.neededOn) : "—"}</td>
                      <td>{r.lines.length}</td>
                      <td>
                        <StatusBadge
                          status={r.status}
                          label={labels[r.status]}
                        />
                        {r.status === "COMPLETED" && r.discrepancy
                          ? " · Có chênh lệch"
                          : ""}
                      </td>
                      <td className="inventory-row-actions">
                        <button
                          type="button"
                          className="row-icon-action"
                          disabled={busy}
                          title={"Xem phiếu " + r.code}
                          aria-label={"Xem phiếu " + r.code}
                          onClick={() => choose(r)}
                        >
                          <Eye size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                {!filtered.length && (
                  <tr>
                    <td colSpan={6}>Không tìm thấy phiếu phù hợp.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 20 && (
            <DirectoryPagination
              page={currentPage}
              total={filtered.length}
              label="phiếu"
              onChange={setPage}
            />
          )}
        </div>
      )}
      {editing && (
        <RestockEditor
          initial={merged}
          groups={options.data?.groups ?? []}
          busy={busy}
          error={error}
          title={row ? "Sửa phiếu " + row.code : "Lập phiếu đề xuất bổ sung"}
          warehouse={warehouse.name}
          reason={reason}
          needed={needed}
          setReason={setReason}
          setNeeded={setNeeded}
          close={() => choose(row)}
          save={(data) => void send("save", data)}
        />
      )}
      {!editing && row && (
        <>
          <div className="restock-row">
            <h3>
              {row.code}{" "}
              <StatusBadge status={row.status} label={labels[row.status]} />
            </h3>
            <div className="restock-tools">
              <button
                type="button"
                className="ws-text-link"
                onClick={() => excel(row, warehouse.name, "review")}
              >
                Xuất Excel đề xuất
              </button>
              {(waiting || row.status === "COMPLETED") && (
                <button
                  className="ws-text-link"
                  onClick={() => excel(row, warehouse.name, "buy")}
                >
                  Danh sách cần mua
                </button>
              )}
              {waiting &&
                !admin &&
                row.lines.some((l) => Number(l.difference) < 0) && (
                  <button
                    className="ws-text-link"
                    onClick={() => excel(row, warehouse.name, "receive")}
                  >
                    Tải Excel nhập kho
                  </button>
                )}
            </div>
          </div>
          <p>{row.reason}</p>
          {reviewing && row.lines.some((l) => !l.partId) && (
            <small>
              Kiểm tra tên, thông số và đơn vị của phụ tùng mới trước khi cấp
              mã.
            </small>
          )}
          <div className="inventory-table-scroll">
            <table className="inventory-list-table">
              <thead>
                <tr>
                  <th>Phụ tùng</th>
                  <th>Đề xuất</th>
                  <th>Duyệt</th>
                  <th>Thực nhập</th>
                  <th>Chênh lệch</th>
                  <th>Lý do</th>
                </tr>
              </thead>
              <tbody>
                {row.lines.map((l) => {
                  const p = l.snapshot;
                  const choice = decisions[l.id] ?? {
                    quantity: l.requested,
                    note: "",
                  };
                  function update(change: Partial<typeof choice>) {
                    setDecisions({
                      ...decisions,
                      [l.id]: { ...choice, ...change },
                    });
                  }
                  return (
                    <tr key={l.id}>
                      <td>
                        <strong>{p.name}</strong>
                        <small>
                          {[
                            p.sku ?? "Mới",
                            p.groupName,
                            p.manufacturer,
                            p.manufacturerCode,
                            p.specifications,
                            p.description,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </td>
                      <td>
                        {l.requested} {p.unit}
                      </td>
                      <td>
                        {reviewing ? (
                          <input
                            aria-label={"Duyệt " + p.name}
                            type="number"
                            min="0"
                            max={l.requested}
                            step="0.01"
                            value={choice.quantity}
                            onChange={(e) =>
                              update({ quantity: e.target.value })
                            }
                          />
                        ) : (
                          (l.approved ?? "—")
                        )}
                      </td>
                      <td>{l.received}</td>
                      <td>
                        {!Number(l.approved)
                          ? "—"
                          : Number(l.difference) > 0
                            ? "Dư " + l.difference
                            : Number(l.difference) < 0
                              ? "Thiếu " + Math.abs(Number(l.difference))
                              : "Đủ"}
                      </td>
                      <td>
                        {reviewing ? (
                          <input
                            aria-label={"Lý do " + p.name}
                            placeholder="Khi giảm SL"
                            value={choice.note}
                            onChange={(e) => update({ note: e.target.value })}
                          />
                        ) : (
                          (l.note ?? "—")
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {reviewing && (
            <p>
              Nhập 0 để từ chối một dòng. Ghi lý do cho mỗi dòng giảm số lượng.
              Duyệt sẽ tạo mã cho phụ tùng mới.
            </p>
          )}
          {waiting && !admin && (
            <WarehouseReceipt
              key={row.id}
              warehouse={warehouse}
              onSaved={refresh}
              requests={[row]}
              fixedId={row.id}
            />
          )}
          {waiting && !admin && !row.receipts.length && (
            <small>Nhập kho theo phiếu trước khi hoàn tất.</small>
          )}
          {waiting && row.discrepancy && !!row.receipts.length && (
            <p>
              Thực nhập khác số lượng duyệt. Có thể nhập tiếp hoặc ghi lý do để
              hoàn tất và thông báo cho quản trị viên.
            </p>
          )}
          {(reviewing || (waiting && !admin)) && (
            <label>
              Ghi chú / lý do
              <input
                maxLength={1000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          )}
          <div className="restock-tools">
            {editable && (
              <>
                <button
                  className="ws-button ws-button--secondary"
                  disabled={busy}
                  onClick={() => choose(row, true)}
                >
                  Sửa phiếu
                </button>
                <button
                  type="button"
                  className="ws-button"
                  disabled={busy}
                  onClick={() => void send("submit")}
                >
                  Gửi duyệt
                </button>
                <button
                  type="button"
                  className="ws-button ws-button--secondary restock-danger"
                  disabled={busy}
                  onClick={() => void send("cancel")}
                >
                  Hủy phiếu
                </button>
              </>
            )}
            {!admin && row.status === "SUBMITTED" && (
              <button
                type="button"
                className="ws-button ws-button--secondary"
                disabled={busy}
                onClick={() => void send("withdraw")}
              >
                Thu hồi
              </button>
            )}
            {reviewing && (
              <>
                <button
                  type="button"
                  className="ws-button"
                  disabled={busy}
                  onClick={() => void send("approve")}
                >
                  Xác nhận duyệt
                </button>
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  disabled={busy || !note.trim()}
                  onClick={() => void send("return")}
                >
                  Yêu cầu sửa
                </button>
                <button
                  type="button"
                  className="ws-button ws-button--secondary restock-danger"
                  disabled={busy || !note.trim()}
                  onClick={() => void send("reject")}
                >
                  Từ chối
                </button>
              </>
            )}
            {!admin && waiting && (
              <button
                type="button"
                className="ws-button"
                disabled={
                  busy ||
                  !row.receipts.length ||
                  (row.discrepancy && !note.trim())
                }
                onClick={() => void send("complete")}
              >
                Hoàn tất phiếu
              </button>
            )}
          </div>
          <details>
            <summary>Lịch sử phiếu và {row.receipts.length} lần nhập</summary>
            {row.history.map((h, index) => (
              <p key={index}>
                {new Date(h.createdAt).toLocaleString("vi-VN")} ·{" "}
                {labels[h.action]} {h.note}
              </p>
            ))}
            {row.receipts.map((r) => (
              <div key={r.id}>
                <strong>
                  {r.reference} · {date(r.receivedOn)}
                </strong>
                {r.entries.map((entry, index) => (
                  <p key={index}>
                    {entry.sku} · SL {entry.quantity} ·{" "}
                    {[
                      entry.shelf,
                      entry.level,
                      entry.bin,
                      entry.lotNumber,
                      entry.serialNumber,
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </p>
                ))}
              </div>
            ))}
          </details>
          {row.history.at(-1)?.note && (
            <p>Ghi chú gần nhất · {row.history.at(-1)?.note}</p>
          )}
        </>
      )}
      {!editing && error && (
        <p className="m1-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
