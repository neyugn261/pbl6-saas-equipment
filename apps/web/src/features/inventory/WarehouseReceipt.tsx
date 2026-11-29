import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { FileUp, PackagePlus } from "lucide-react";
import { Link } from "react-router-dom";
import { getSessionGeneration, useSession } from "../../auth/session";
import {
  downloadBlob,
  makeXlsxWorkbook,
  makeCsv,
} from "../equipment/spreadsheet";
import { InventoryDialog, RequiredMark } from "./InventoryDialog";
import { ReceiptPartPicker, type ReceiptPart } from "./ReceiptPartPicker";
import { StockMutation } from "./stock-mutation";
import {
  readWarehouseReceipt,
  receiptColumns,
  receiptLimit,
  receiptLine,
  type ReceiptLine,
} from "./warehouse-receipt-data";

export function WarehouseReceipt({
  warehouse,
  onSaved,
}: {
  warehouse: { id: string; name: string; status: string };
  onSaved: () => void;
}) {
  const { profile } = useSession();
  const generation = getSessionGeneration();
  const scope = `${profile?.tenantId}:${profile?.id}`;
  const mutation = useMemo(
    () => new StockMutation(scope, generation, "receipts"),
    [scope, generation],
  );
  const path = `/warehouses/${warehouse.id}/receipts`;
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const referenceHintId = useId();
  const [method, setMethod] = useState<"manual" | "file">("manual");
  const [step, setStep] = useState<1 | 2>(1);
  const [tracking, setTracking] = useState("NONE");
  const [expiry, setExpiry] = useState(false);
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [selected, setSelected] = useState<ReceiptPart | null>(null);
  const [newPart, setNewPart] = useState(false);
  const [file, setFile] = useState<{
    name: string;
    lines: ReceiptLine[];
    errors: string[];
  }>();
  const [receivedOn, setReceivedOn] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }),
  );
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [excludeErrors, setExcludeErrors] = useState(false);
  const [review, setReview] = useState<{
    lines: Array<Omit<ReceiptLine, "sku"> & { sku?: string }>;
    receivedOn: string;
    documentReference?: string;
    note?: string;
  } | null>(null);
  const pending = mutation.pending;

  function open(next: "manual" | "file") {
    setReview(null);
    setStep(1);
    setTracking("NONE");
    setExpiry(false);
    setMethod(next);
    setOpened(true);
    setSelected(null);
    setNewPart(false);
    setFile(undefined);
    setError("");
    setResult("");
    setReference("");
    setNote("");
    setReceivedOn(
      new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }),
    );
    dialog.current?.showModal();
  }

  async function loadFile(source?: File) {
    setFile(undefined);
    setExcludeErrors(false);
    setError("");
    if (!source) return;
    setReading(true);
    try {
      const parsed = await readWarehouseReceipt(source);
      setFile({ name: source.name, ...parsed });
      if (parsed.receivedOn) setReceivedOn(parsed.receivedOn);
      if (parsed.documentReference) setReference(parsed.documentReference);
      if (parsed.note) setNote(parsed.note);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không đọc được tệp.");
    } finally {
      setReading(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (review) {
      await execute(review);
      return;
    }
    if (step === 1) {
      setError("");
      if (!reference.trim() && !note.trim()) {
        setError("Nhập mã chứng từ hoặc ghi chú làm căn cứ nhập hàng.");
        return;
      }
      if (
        !receivedOn ||
        receivedOn >
          new Date().toLocaleDateString("en-CA", {
            timeZone: "Asia/Ho_Chi_Minh",
          })
      ) {
        setError("Kiểm tra ngày thực nhập của phiếu.");
        return;
      }
      setStep(2);
      return;
    }
    const values = Object.fromEntries(
      new FormData(event.currentTarget),
    ) as Record<string, string>;
    const documentReference = reference.trim();
    setError("");
    try {
      if (method === "manual" && !newPart && !selected)
        throw new Error("Chọn phụ tùng từ kết quả tìm kiếm.");
      if (!documentReference && !note)
        throw new Error("Nhập mã chứng từ hoặc ghi chú.");
      const lines =
        method === "manual"
          ? [receiptLine(selected ? { ...values, sku: selected.sku } : values)]
          : file?.lines.map((line) =>
              receiptLine(
                Object.fromEntries(
                  Object.entries(line).map(([k, v]) => [k, String(v)]),
                ),
              ),
            );
      if (
        !lines?.length ||
        (method === "file" && file?.errors.length && !excludeErrors)
      )
        throw new Error("Kiểm tra và sửa dữ liệu trong tệp trước khi nhập.");
      if (
        selected &&
        method === "manual" &&
        !selected.allowFractional &&
        !Number.isInteger(Number(lines[0].quantity))
      )
        throw new Error("Phụ tùng này yêu cầu số lượng nguyên.");
      if (
        !receivedOn ||
        receivedOn >
          new Date().toLocaleDateString("en-CA", {
            timeZone: "Asia/Ho_Chi_Minh",
          })
      )
        throw new Error("Ngày thực nhập phải hợp lệ và không ở tương lai.");
      const body = {
        receivedOn,
        lines: lines.map((l) => ({
          ...l,
          ...(!l.sku ? { sku: undefined } : {}),
        })),
        ...(documentReference ? { documentReference } : {}),
        ...(note || (excludeErrors && file?.errors.length)
          ? {
              note: [
                note,
                excludeErrors && file?.errors.length
                  ? `Đã tách ${file.errors.length} dòng lỗi khỏi lần nhập này; chưa ghi tồn các dòng lỗi.`
                  : "",
              ]
                .filter(Boolean)
                .join(" · "),
            }
          : {}),
      };
      if (
        new TextEncoder().encode(JSON.stringify(body)).byteLength >
        100 * 1024
      )
        throw new Error(
          "Dữ liệu nhập vượt giới hạn 100 KB của API. Chia file thành các lô nhỏ hơn.",
        );
      setReview(body);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể nhập kho.");
    }
  }

  async function execute(body?: {
    lines: Array<Omit<ReceiptLine, "sku"> & { sku?: string }>;
    receivedOn: string;
    documentReference?: string;
    note?: string;
  }) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const count =
        body?.lines.length ??
        (Array.isArray(pending?.body.lines) ? pending.body.lines.length : 0);
      await mutation.execute(
        body
          ? { mode: "RECEIVE_BATCH", path, label: warehouse.name, body }
          : undefined,
      );
      setResult(`Đã nhập ${count} dòng phụ tùng vào ${warehouse.name}.`);
      onSaved();
      dialog.current?.close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Không thể nhập kho.");
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const pendingWarehouse = pending?.path.split("/")[2];
  return (
    <div className="warehouse-receipt-actions">
      <div className="ws-actions">
        <button
          type="button"
          className="ws-button"
          aria-haspopup="dialog"
          disabled={
            warehouse.status !== "ACTIVE" ||
            Boolean(pending) ||
            !!mutation.storageError
          }
          onClick={() => open("file")}
        >
          <FileUp size={16} aria-hidden="true" /> Nhập từ file
        </button>
        <button
          type="button"
          className="ws-button ws-button--secondary"
          aria-haspopup="dialog"
          disabled={
            warehouse.status !== "ACTIVE" ||
            Boolean(pending) ||
            !!mutation.storageError
          }
          onClick={() => open("manual")}
        >
          <PackagePlus size={16} aria-hidden="true" /> Nhập phụ tùng, linh kiện
        </button>
      </div>
      {result && (
        <p role="status" className="inventory-feedback">
          {result}
        </p>
      )}
      {mutation.storageError && (
        <p role="alert" className="m1-error">
          {mutation.storageError}
        </p>
      )}
      {pending && (
        <div className="warehouse-receipt-recovery">
          <p role="status">
            Đang chờ xác nhận lần nhập vào {pending.label ?? "kho"}.
          </p>
          {pending.path === path ? (
            <button
              type="button"
              className="ws-button ws-button--secondary"
              disabled={busy}
              onClick={() => void execute()}
            >
              Xác nhận lại giao dịch
            </button>
          ) : (
            <Link
              className="ws-text-link"
              to={`/app/inventory/warehouses/${pendingWarehouse}`}
            >
              Mở kho cần xác nhận
            </Link>
          )}
          {error && (
            <p className="m1-error" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
      <InventoryDialog
        dialogRef={dialog}
        title={
          method === "file" ? "Nhập phụ tùng từ file" : "Nhập phụ tùng, linh kiện"
        }
        context={warehouse.name}
        wide={method === "file" || !!review}
        busy={busy || reading}
        onClose={() => {
          if (dialog.current?.open) return;
          setOpened(false);
          setError("");
        }}
      >
        {opened && (
          <form
            className="inventory-dialog-form"
            onSubmit={(event) => void save(event)}
          >
            <div className="inventory-dialog-body">
              <ol className="inventory-steps" aria-label="Tiến trình nhập kho">
                {["Thông tin phiếu", "Đối chiếu phụ tùng", "Xác nhận nhập"].map(
                  (label, index) => (
                    <li
                      key={label}
                      className={
                        index + 1 < (review ? 3 : step) ? "is-complete" : ""
                      }
                      aria-current={
                        index + 1 === (review ? 3 : step) ? "step" : undefined
                      }
                    >
                      <span>
                        {index + 1 < (review ? 3 : step) ? "✓" : index + 1}
                      </span>
                      {label}
                    </li>
                  ),
                )}
              </ol>
              <fieldset
                className="warehouse-receipt-reference inventory-receipt-step"
                hidden={step !== 1 || !!review}
                disabled={busy || Boolean(pending) || step !== 1 || !!review}
                aria-describedby={referenceHintId}
              >
                <legend>Thông tin phiếu nhập</legend>
                <p className="inventory-muted">
                  Hàng nhận vào nhiều ngày cần tách thành các phiếu riêng.
                </p>
                <div className="ws-form-grid">
                  <label className="ws-label">
                    Ngày thực nhập <RequiredMark />
                    <input
                      type="date"
                      required
                      value={receivedOn}
                      onChange={(e) => setReceivedOn(e.target.value)}
                      max={new Date().toLocaleDateString("en-CA", {
                        timeZone: "Asia/Ho_Chi_Minh",
                      })}
                    />
                  </label>
                  <label className="ws-label">
                    Mã chứng từ
                    <input
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      maxLength={150}
                      placeholder="VD NK-2026-001"
                    />
                  </label>
                </div>
                <label className="ws-label">
                  Ghi chú
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Nguồn hàng, người giao hoặc căn cứ tiếp nhận…"
                  />
                </label>
                <p id={referenceHintId} className="inventory-muted">
                  Điền mã chứng từ hoặc ghi chú để tra lại căn cứ nhập hàng.
                </p>
                {method === "file" && (
                  <button
                    type="button"
                    className="ws-text-link inventory-inline-button"
                    onClick={() => {
                      setStep(2);
                      setError("");
                    }}
                  >
                    Đã có thông tin phiếu trong XLSX? Chọn file trước →
                  </button>
                )}
              </fieldset>
              {step === 2 && !review && (
                <aside className="inventory-receipt-context">
                  <strong>{warehouse.name}</strong>
                  <span>
                    Ngày thực nhập:{" "}
                    {new Date(receivedOn).toLocaleDateString("vi-VN", {
                      timeZone: "UTC",
                    })}
                  </span>
                  <span>
                    {reference
                      ? `Chứng từ ${reference}`
                      : note.trim()
                        ? "Căn cứ theo ghi chú"
                        : "Chưa có mã chứng từ hoặc ghi chú"}
                  </span>
                  <button
                    type="button"
                    className="inventory-inline-button ws-text-link"
                    onClick={() => setStep(1)}
                  >
                    Sửa thông tin phiếu
                  </button>
                </aside>
              )}
              {review && (
                <section className="inventory-receipt-confirm">
                  <header>
                    <h3>Kiểm tra phiếu trước khi ghi tồn</h3>
                    <p>
                      Nhập {review.lines.length} dòng vào{" "}
                      <strong>{warehouse.name}</strong>. Thời điểm ghi hệ thống
                      được lưu riêng.
                    </p>
                  </header>
                  <dl className="inventory-review-facts">
                    <div>
                      <dt>Ngày thực nhập</dt>
                      <dd>
                        {new Date(review.receivedOn).toLocaleDateString(
                          "vi-VN",
                          { timeZone: "UTC" },
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Chứng từ</dt>
                      <dd>{review.documentReference || "Theo ghi chú"}</dd>
                    </div>
                  </dl>
                  {review.note && (
                    <p className="inventory-review-note">{review.note}</p>
                  )}
                  <div className="ws-table-wrap">
                    <table className="ws-table">
                      <thead>
                        <tr>
                          <th>Phụ tùng</th>
                          <th>Số lượng</th>
                          <th>Vị trí nhận</th>
                          <th>Truy vết</th>
                        </tr>
                      </thead>
                      <tbody>
                        {review.lines.map((line, index) => (
                          <tr key={index}>
                            <td data-label="Phụ tùng">
                              <strong>
                                {line.name || selected?.name || line.sku}
                              </strong>
                              <small>
                                {line.sku || "Mã được sinh khi xác nhận"}
                              </small>
                            </td>
                            <td data-label="Số lượng">
                              {line.quantity} {line.unit || selected?.unit}
                            </td>
                            <td data-label="Vị trí">
                              {[line.shelf, line.level, line.bin]
                                .filter(Boolean)
                                .join(" / ")}
                            </td>
                            <td data-label="Truy vết">
                              {line.serialNumber ||
                                line.lotNumber ||
                                "Theo số lượng"}
                              {line.expiresOn && (
                                <small>Hạn dùng: {line.expiresOn}</small>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
              <fieldset
                className="inventory-dialog-content"
                hidden={step !== 2 || !!review}
                disabled={
                  busy || Boolean(pending) || Boolean(review) || step !== 2
                }
              >
                {method === "manual" ? (
                  <>
                    {!newPart && (
                      <ReceiptPartPicker
                        selected={selected}
                        onSelect={setSelected}
                        disabled={busy || Boolean(pending)}
                      />
                    )}
                    <label className="warehouse-receipt-check">
                      <input
                        type="checkbox"
                        checked={newPart}
                        onChange={(event) => {
                          setNewPart(event.target.checked);
                          setSelected(null);
                        }}
                      />
                      Khai báo phụ tùng mới
                    </label>
                    <div className="ws-form-grid">
                      {newPart && (
                        <label className="ws-label">
                          <span>Mã phụ tùng (tự sinh nếu để trống)</span>
                          <input
                            name="sku"
                            maxLength={100}
                            placeholder="Để trống để hệ thống sinh mã"
                          />
                        </label>
                      )}
                      <label className="ws-label">
                        <span>
                          Số lượng nhập <RequiredMark />
                        </span>
                        <input
                          name="quantity"
                          required
                          inputMode="decimal"
                          placeholder="VD 12 hoặc 2,5"
                        />
                      </label>
                    </div>
                    <div className="ws-form-grid">
                      <label className="ws-label">
                        Kệ <RequiredMark />
                        <input
                          name="shelf"
                          required
                          maxLength={50}
                          placeholder="A03"
                        />
                      </label>
                      <label className="ws-label">
                        Tầng <RequiredMark />
                        <input
                          name="level"
                          required
                          maxLength={50}
                          placeholder="02"
                        />
                      </label>
                      <label className="ws-label">
                        Ô/ngăn
                        <input name="bin" maxLength={50} />
                      </label>
                    </div>
                    <div className="ws-form-grid">
                      {(newPart ? tracking : selected?.trackingMode) ===
                        "LOT" && (
                        <label className="ws-label">
                          Mã lô <RequiredMark />
                          <input name="lotNumber" required maxLength={100} />
                        </label>
                      )}
                      {(newPart ? tracking : selected?.trackingMode) ===
                        "SERIAL" && (
                        <label className="ws-label">
                          Serial <RequiredMark />
                          <input name="serialNumber" required maxLength={100} />
                        </label>
                      )}
                      {(newPart ? expiry : selected?.trackExpiry) && (
                        <label className="ws-label">
                          Hạn dùng <RequiredMark />
                          <input type="date" name="expiresOn" required />
                        </label>
                      )}
                    </div>
                    {newPart && (
                      <>
                        <div className="ws-form-grid">
                          <label className="ws-label">
                            <span>
                              Tên phụ tùng <RequiredMark />
                            </span>
                            <input
                              name="name"
                              required
                              maxLength={200}
                              placeholder="VD Vòng bi 6204"
                            />
                          </label>
                          <label className="ws-label">
                            <span>
                              Đơn vị tính <RequiredMark />
                            </span>
                            <input
                              name="unit"
                              required
                              maxLength={30}
                              placeholder="VD cái, bộ, m"
                            />
                          </label>
                        </div>
                        <label className="warehouse-receipt-check">
                          <input
                            type="checkbox"
                            name="allowFractional"
                            value="true"
                          />{" "}
                          Cho phép số lượng lẻ
                        </label>
                        <div className="ws-form-grid">
                          <label className="ws-label">
                            Nhóm phụ tùng
                            <input name="groupName" maxLength={100} />
                          </label>
                          <label className="ws-label">
                            Hãng sản xuất
                            <input name="manufacturer" maxLength={150} />
                          </label>
                          <label className="ws-label">
                            Mã hãng
                            <input name="manufacturerCode" maxLength={100} />
                          </label>
                          <label className="ws-label">
                            Thông số
                            <input name="specifications" maxLength={4000} />
                          </label>
                        </div>
                        <div className="ws-form-grid">
                          <label className="ws-label">
                            Theo dõi phụ tùng
                            <select
                              name="trackingMode"
                              value={tracking}
                              onChange={(e) => setTracking(e.target.value)}
                            >
                              <option value="NONE">Mã + số lượng</option>
                              <option value="LOT">Theo lô</option>
                              <option value="SERIAL">Theo từng serial</option>
                            </select>
                          </label>
                          <label className="warehouse-receipt-check">
                            <input
                              type="checkbox"
                              name="trackExpiry"
                              value="true"
                              checked={expiry}
                              onChange={(e) => setExpiry(e.target.checked)}
                            />{" "}
                            Quản lý hạn dùng
                          </label>
                        </div>
                        <label className="ws-label">
                          Mô tả{" "}
                          <textarea
                            name="description"
                            maxLength={4000}
                            rows={2}
                            placeholder="VD Vòng bi dùng cho động cơ bơm"
                          />
                        </label>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <div className="warehouse-receipt-file inventory-file-picker">
                      <label className="ws-label">
                        <span>
                          File nhập kho <RequiredMark />
                        </span>
                        <input
                          type="file"
                          required
                          accept=".csv,.xlsx"
                          disabled={reading}
                          onChange={(event) =>
                            void loadFile(event.target.files?.[0])
                          }
                        />
                      </label>
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        onClick={() => {
                          const bytes = makeXlsxWorkbook([
                            {
                              name: "Thông tin phiếu",
                              headers: ["field", "value"],
                              rows: [
                                { field: "receivedOn", value: receivedOn },
                                {
                                  field: "documentReference",
                                  value: reference,
                                },
                                { field: "note", value: note },
                              ],
                            },
                            {
                              name: "Phụ tùng",
                              headers: receiptColumns,
                              rows: [],
                            },
                          ]);
                          downloadBlob(
                            new Blob([bytes], {
                              type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                            }),
                            "mau-nhap-phu-tung.xlsx",
                          );
                        }}
                      >
                        Tải mẫu XLSX
                      </button>
                      <button
                        type="button"
                        className="ws-button ws-button--secondary"
                        onClick={() =>
                          downloadBlob(
                            new Blob([makeCsv(receiptColumns, [])], {
                              type: "text/csv;charset=utf-8",
                            }),
                            "mau-nhap-phu-tung.csv",
                          )
                        }
                      >
                        Tải mẫu CSV
                      </button>
                    </div>
                    <p className="inventory-muted">
                      CSV hoặc XLSX, tối đa {receiptLimit} dòng và 2 MB. Mỗi
                      dòng là một mã + lô/serial. Điền tên và đơn vị cho mã mới;
                      đặt cột mã ở dạng văn bản để giữ số 0 đầu. Thông tin phiếu
                      trong XLSX sẽ được nạp lại từ file.
                    </p>
                    {reading && <p role="status">Đang đọc tệp…</p>}
                    {file && (
                      <div className="warehouse-receipt-preview">
                        <p>
                          <strong>{file.name}</strong> · {file.lines.length}{" "}
                          dòng đọc được
                        </p>
                        {file.errors.length > 0 && (
                          <>
                            <ul className="m1-error" role="alert">
                              {file.errors.map((message) => (
                                <li key={message}>{message}</li>
                              ))}
                            </ul>
                            <label className="warehouse-receipt-check">
                              <input
                                type="checkbox"
                                checked={excludeErrors}
                                onChange={(e) =>
                                  setExcludeErrors(e.target.checked)
                                }
                              />
                              Tách {file.errors.length} dòng lỗi khỏi phiếu này;
                              các dòng này chưa được nhập và cần xử lý tiếp.
                            </label>
                          </>
                        )}
                        {file.lines.length > 0 && (
                          <div className="m2-inventory-table">
                            <table>
                              <thead>
                                <tr>
                                  <th>Mã phụ tùng</th>
                                  <th>Tên phụ tùng</th>
                                  <th>Số lượng</th>
                                  <th>Kệ / tầng</th>
                                </tr>
                              </thead>
                              <tbody>
                                {file.lines.map((line, index) => (
                                  <tr key={`${index}`}>
                                    <td>{line.sku || "Tự sinh"}</td>
                                    <td>{line.name || "Theo danh mục"}</td>
                                    <td>
                                      <input
                                        aria-label={`Số lượng dòng ${index + 1}`}
                                        inputMode="decimal"
                                        value={line.quantity}
                                        onChange={(e) =>
                                          setFile((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  lines: prev.lines.map(
                                                    (v, i) =>
                                                      i === index
                                                        ? {
                                                            ...v,
                                                            quantity:
                                                              e.target.value,
                                                          }
                                                        : v,
                                                  ),
                                                }
                                              : prev,
                                          )
                                        }
                                      />
                                      {line.unit}
                                    </td>
                                    <td>
                                      <input
                                        aria-label={`Kệ dòng ${index + 1}`}
                                        placeholder="Kệ"
                                        value={line.shelf ?? ""}
                                        onChange={(e) =>
                                          setFile((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  lines: prev.lines.map(
                                                    (v, i) =>
                                                      i === index
                                                        ? {
                                                            ...v,
                                                            shelf:
                                                              e.target.value,
                                                          }
                                                        : v,
                                                  ),
                                                }
                                              : prev,
                                          )
                                        }
                                      />
                                      <input
                                        aria-label={`Tầng dòng ${index + 1}`}
                                        placeholder="Tầng"
                                        value={line.level ?? ""}
                                        onChange={(e) =>
                                          setFile((prev) =>
                                            prev
                                              ? {
                                                  ...prev,
                                                  lines: prev.lines.map(
                                                    (v, i) =>
                                                      i === index
                                                        ? {
                                                            ...v,
                                                            level:
                                                              e.target.value,
                                                          }
                                                        : v,
                                                  ),
                                                }
                                              : prev,
                                          )
                                        }
                                      />
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </fieldset>
            </div>
            <div className="inventory-dialog-bottom">
              {error && (
                <p role="alert" className="m1-error">
                  {error}
                </p>
              )}
              <footer className="ws-actions inventory-dialog-footer">
                <button
                  type="button"
                  className="ws-button ws-button--secondary"
                  disabled={busy || reading}
                  onClick={() => dialog.current?.close()}
                >
                  Hủy
                </button>
                {(step === 2 || review) && (
                  <button
                    type="button"
                    className="ws-button ws-button--secondary"
                    disabled={busy || reading || !!pending}
                    onClick={() => {
                      if (review) setReview(null);
                      else setStep(1);
                      setError("");
                    }}
                  >
                    Quay lại {review ? "đối chiếu" : "thông tin phiếu"}
                  </button>
                )}
                {pending?.path === path ? (
                  <button
                    type="button"
                    className="ws-button"
                    disabled={busy}
                    onClick={() => void execute()}
                  >
                    Xác nhận lại giao dịch
                  </button>
                ) : (
                  <button
                    type="submit"
                    className="ws-button"
                    disabled={
                      busy ||
                      reading ||
                      !!pending ||
                      (!review &&
                        step === 2 &&
                        ((method === "manual" && !newPart && !selected) ||
                          (method === "file" &&
                            (!file?.lines.length ||
                              (file.errors.length > 0 && !excludeErrors)))))
                    }
                  >
                    {busy
                      ? "Đang nhập…"
                      : review
                        ? `Xác nhận nhập ${review.lines.length} dòng`
                        : step === 1
                          ? "Tiếp tục chọn phụ tùng"
                          : "Xem phiếu trước khi nhập"}
                  </button>
                )}
              </footer>
            </div>
          </form>
        )}
      </InventoryDialog>
    </div>
  );
}
