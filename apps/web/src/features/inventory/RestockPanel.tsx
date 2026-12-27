import { useState, useRef } from "react";
import { api } from "../../api/client";
import { getSessionGeneration } from "../../auth/session";
import { useWorkspaceData } from "../workspace/workspace-data";
import { InventoryDialog } from "./InventoryDialog";
import { RestockEditor } from "./RestockEditor";
import RestockReviewContext from "./RestockReviewContext";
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
  hasReceipt?: boolean;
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
  RECEIVED: "Đã nhập kho",
  REJECTED: "Đã từ chối",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn tất",
};
const displayStatus = (row: Restock) =>
  row.status === "WAITING" && row.receipts.length ? "RECEIVED" : row.status;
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
    status: labels[displayStatus(row)],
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
  const [focus, setFocus] = useState<string | null>(null);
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
      (!status || displayStatus(r) === status) &&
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
    focus === null ? !editing && x.code === initialCode : x.id === focus,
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
              <span>
                Lập phiếu mới hoặc mở phiếu nháp và chọn “Sửa phiếu” để thêm phụ
                tùng.
              </span>
            )}
          </div>
          <button
            type="button"
            className="ws-button ws-button--secondary"
            onClick={clear}
          >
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
            <table className="inventory-list-table restock-directory">
              <thead>
                <tr>
                  <th>Mã phiếu</th>
                  <th>Ngày lập</th>
                  <th>Ngày cần</th>
                  <th className="inventory-number">Số dòng</th>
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
                    <tr key={r.id}>
                      <td>
                        <button
                          type="button"
                          className="ws-text-link restock-code"
                          aria-haspopup="dialog"
                          disabled={busy}
                          onClick={() => choose(r)}
                        >
                          {r.code}
                        </button>
                      </td>
                      <td>{date(r.createdAt)}</td>
                      <td>{r.neededOn ? date(r.neededOn) : "—"}</td>
                      <td className="inventory-number">{r.lines.length}</td>
                      <td>
                        <StatusBadge
                          status={displayStatus(r)}
                          label={labels[displayStatus(r)]}
                        />
                        {r.status === "COMPLETED" && r.discrepancy
                          ? " · Có chênh lệch"
                          : ""}
                      </td>
                      <td className="inventory-row-actions">
                        <button
                          type="button"
                          className="row-icon-action"
                          aria-haspopup="dialog"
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
                    <td className="restock-no-results" colSpan={6}>
                      Không tìm thấy phiếu phù hợp.
                    </td>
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
        <InventoryDialog
          wide
          title={"Chi tiết phiếu " + row.code}
          context={warehouse.name}
          busy={busy}
          onClose={() => choose()}
        >
          <div className="inventory-dialog-body restock-detail">
            <div className="restock-detail-heading">
              <StatusBadge
                status={displayStatus(row)}
                label={labels[displayStatus(row)]}
              />
              <span>Ngày lập · {date(row.createdAt)}</span>
              <span>Ngày cần · {row.neededOn ? date(row.neededOn) : "—"}</span>
              <div className="restock-tools">
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  onClick={() => excel(row, warehouse.name, "review")}
                >
                  Xuất Excel đề xuất
                </button>
                {(waiting || row.status === "COMPLETED") && (
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    onClick={() => excel(row, warehouse.name, "buy")}
                  >
                    Danh sách cần mua
                  </button>
                )}
                {waiting &&
                  !admin &&
                  !row.receipts.length &&
                  row.lines.some((l) => Number(l.difference) < 0) && (
                    <button
                      type="button"
                      className="ws-button ws-button--secondary"
                      onClick={() => excel(row, warehouse.name, "receive")}
                    >
                      Tải Excel nhập kho
                    </button>
                  )}
              </div>
            </div>
            <p>
              <strong>Lý do đề xuất</strong> · {row.reason}
            </p>
            {admin && (
              <RestockReviewContext
                warehouseId={warehouse.id}
                lines={row.lines}
              />
            )}
            {reviewing && row.lines.some((l) => !l.partId) && (
              <small>
                Kiểm tra tên, thông số và đơn vị của phụ tùng mới trước khi cấp
                mã.
              </small>
            )}
            <div
              className="inventory-table-scroll restock-lines"
              role="region"
              tabIndex={0}
              aria-label="Phụ tùng đề xuất"
            >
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
                Nhập 0 để từ chối một dòng. Ghi lý do cho mỗi dòng giảm số
                lượng. Duyệt sẽ tạo mã cho phụ tùng mới.
              </p>
            )}
            {waiting && !admin && !row.receipts.length && (
              <WarehouseReceipt
                key={row.id}
                warehouse={warehouse}
                onSaved={refresh}
                requests={[row]}
                fixedId={row.id}
              />
            )}
            {waiting && !admin && !row.receipts.length && (
              <small>
                Mỗi phiếu chỉ được nhập kho một lần. Kiểm tra đủ các dòng trước
                khi xác nhận nhập.
              </small>
            )}
            {waiting && !!row.receipts.length && (
              <p className="restock-received" role="status">
                <strong>Đã nhập kho.</strong>{" "}
                {admin
                  ? "Đang chờ thủ kho hoàn tất phiếu."
                  : row.discrepancy
                    ? "Số lượng thực nhập khác số lượng duyệt. Ghi lý do chênh lệch trước khi hoàn tất phiếu."
                    : "Đã nhận đủ phụ tùng. Chọn “Hoàn tất phiếu” để kết thúc."}
              </p>
            )}
            {(reviewing || (waiting && !admin && row.receipts.length > 0)) && (
              <label className="ws-label">
                Ghi chú / lý do
                <input
                  maxLength={1000}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            )}
            {row.history.at(-1)?.note && (
              <p>Ghi chú gần nhất · {row.history.at(-1)?.note}</p>
            )}

            {error && (
              <p className="m1-error" role="alert">
                {error}
              </p>
            )}
          </div>
          <footer className="ws-actions inventory-dialog-footer restock-tools">
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy}
              onClick={() => choose()}
            >
              Đóng
            </button>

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
          </footer>
        </InventoryDialog>
      )}
    </section>
  );
}
