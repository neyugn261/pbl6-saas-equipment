import { useMemo, useRef, useState } from "react";
import { Download, FileUp } from "lucide-react";
import { Link } from "react-router-dom";
import { api } from "../../api/client";
import { getSessionGeneration, useSession } from "../../auth/session";
import { ExcelImportReview, type ExcelReviewRow } from "../equipment/ExcelImportReview";
import { downloadBlob, makeCsv, makeXlsxWorkbook } from "../equipment/spreadsheet";
import "../equipment/excel-import.css";
import { ReceiptPositions, type Choice } from "./ReceiptPositions";
import { InventoryDialog } from "./InventoryDialog";
import { StockMutation } from "./stock-mutation";
import { partFieldLabels, priceText } from "./prices";
import { readWarehouseReceipt, receiptColumns, receiptLimit } from "./warehouse-receipt-data";

type ReceiptResponse = {
  count: number;
  receivedOn: string;
  createdPartIds?: string[];
  updatedPartIds?: string[];
  movements: {
    id: string;
    partId: string;
    partSnapshot: { sku: string; name: string; unit: string };
    quantity: string;
    shelf?: string | null;
    level?: string | null;
    bin?: string | null;
  }[];
};

type ReceiptFile = Awaited<ReturnType<typeof readWarehouseReceipt>> & { name: string };
type ReceiptPreview = { rows: {
  status: "NEW" | "EXISTING" | "INVALID";
  name?: string;
  unit?: string;
  message?: string;
  changedFields?: string[];
}[] };

function receiptBody(file: ReceiptFile) {
  return {
    receivedOn: file.receivedOn,
    documentReference: file.documentReference?.trim() || undefined,
    note: file.note?.trim() || undefined,
    lines: file.lines.map((line) => ({ ...line, sku: line.sku || undefined })),
  };
}

const today = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Ho_Chi_Minh" });
const dateLabel = (value: string) => value.split("-").reverse().join("/");

function downloadErrors(file: ReceiptFile, details: ExcelReviewRow[]) {
  const rows = details.filter(row => row.issues?.length).map(row => ({
    ...file.sourceRows.get(row.row),
    "Dòng Excel": String(row.row),
    "Lý do lỗi": row.issues!.join(" · "),
  }));
  const csv = makeCsv([...receiptColumns, "Dòng Excel", "Lý do lỗi"], rows);
  downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "phu-tung-loi.csv");
}

function downloadTemplate() {
  const bytes = makeXlsxWorkbook([
    {
      name: "Thông tin phiếu",
      headers: ["field", "value"],
      rows: [
        { field: "receivedOn", value: today() },
        { field: "documentReference", value: "" },
        { field: "note", value: "" },
      ],
    },
    { name: "Phụ tùng", headers: receiptColumns, rows: [] },
  ]);
  downloadBlob(
    new Blob([bytes], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "mau-nhap-phu-tung.xlsx",
  );
}

function receiptFileError(file: ReceiptFile) {
  const date = file.receivedOn ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date || date > today())
    return "Trong sheet Thông tin phiếu, điền ngày thực nhập (receivedOn) theo dạng YYYY-MM-DD và không ở tương lai.";
  if (!file.documentReference?.trim() && !file.note?.trim())
    return "Trong sheet Thông tin phiếu, điền số chứng từ (documentReference) hoặc ghi chú (note).";
  if ((file.documentReference?.trim().length ?? 0) > 150 || (file.note?.trim().length ?? 0) > 2000)
    return "Số chứng từ tối đa 150 ký tự. Ghi chú tối đa 2.000 ký tự.";
  return "";
}

function ReceiptResult({ result, file }: { result: ReceiptResponse; file?: ReceiptFile }) {
  const distinctParts = new Set(result.movements.map((row) => row.partId)).size;
  const created = result.createdPartIds ? new Set(result.createdPartIds) : null;
  return (
    <section className="warehouse-receipt-result" aria-label="Kết quả nhập phụ tùng">
      <p role="status">
        <strong>Đã nhập {result.count} dòng phụ tùng</strong>
        {file && <> từ {file.name}</>} · Ngày thực nhập {dateLabel(result.receivedOn)}
      </p>
      <div className="inventory-table-scroll" role="region" aria-label="Thống kê kết quả" tabIndex={0}>
        <table className="inventory-list-table warehouse-receipt-summary">
          <caption>Thống kê kết quả</caption>
          <thead><tr><th scope="col">Kết quả</th><th scope="col">Số lượng</th></tr></thead>
          <tbody>
            <tr><th scope="row">Dòng đã nhập</th><td>{result.count}</td></tr>
            {created ? (
              <>
                <tr><th scope="row">Mã phụ tùng tạo mới</th><td>{created.size}</td></tr>
                <tr><th scope="row">Mã phụ tùng đã có được nhập thêm</th><td>{distinctParts - created.size}</td></tr>
              </>
            ) : <tr><th scope="row">Mã phụ tùng đã nhập</th><td>{distinctParts}</td></tr>}
            {file && <tr><th scope="row">Dòng lỗi chưa nhập</th><td>{file.errors.length}</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="inventory-table-scroll" role="region" aria-label="Chi tiết phụ tùng đã nhập" tabIndex={0}>
        <table className="inventory-list-table warehouse-receipt-lines">
          <caption>Chi tiết phụ tùng đã nhập</caption>
          <thead>
            <tr>
              <th scope="col">Phụ tùng</th>
              <th scope="col">Số lượng</th>
              <th scope="col">Vị trí (kệ / tầng / ô)</th>
              {created && <th scope="col">Kết quả</th>}
            </tr>
          </thead>
          <tbody>
            {result.movements.map((row) => (
              <tr key={row.id}>
                <td>{row.partSnapshot.name}<small>{row.partSnapshot.sku}</small></td>
                <td>{Number(row.quantity).toLocaleString("vi-VN")} {row.partSnapshot.unit}</td>
                <td>{[row.shelf, row.level, row.bin].filter(Boolean).join(" / ") || "—"}</td>
                {created && <td>{created.has(row.partId) ? "Tạo mã mới" : result.updatedPartIds?.includes(row.partId) ? "Cập nhật và nhập thêm" : "Bổ sung tồn kho"}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {file && file.errors.length > 0 && <ReceiptErrors errors={file.errors} />}
    </section>
  );
}

function ReceiptErrors({ errors }: { errors: ReceiptFile["errors"] }) {
  return (
    <details className="warehouse-receipt-errors" open>
      <summary>{errors.length} dòng lỗi chưa nhập</summary>
      <ul>{errors.map(({ row, message }) => <li key={row}>Dòng {row}: {message}</li>)}</ul>
    </details>
  );
}

export function WarehouseReceipt({
  warehouse,
  onSaved,
  requests = [], fixedId,
}: {
  warehouse: { id: string; name: string; status: string };
  onSaved: () => void;
  requests?: {id:string;code:string;status:string;hasReceipt?:boolean;receipts?:unknown[]}[]; fixedId?:string;
}) {
  const { profile } = useSession();
  const generation = getSessionGeneration();
  const scope = `${profile?.tenantId}:${profile?.id}`;
  const mutation = useMemo(() => new StockMutation(scope, generation, "receipts"), [scope, generation]);
  const path = `/warehouses/${warehouse.id}/receipts`;
  const pending = mutation.pending;
  const dialog = useRef<HTMLDialogElement>(null);
  const working = useRef(false);
  const [linked,setLinked]=useState(fixedId??"");
  const eligible = requests.filter(r => r.status === "WAITING" && !r.hasReceipt && !r.receipts?.length);
  const unavailable = !!linked && !eligible.some(r => r.id === linked);
  const [positions,setPositions]=useState<{parsed:ReceiptFile;choices:Choice[]}>();
  const [file, setFile] = useState<File>();
  const [review, setReview] = useState<{
    file: ReceiptFile;
    body: ReturnType<typeof receiptBody>;
    details: ExcelReviewRow[];
    valid: boolean;
  }>();
  const [excludeErrors, setExcludeErrors] = useState(false);
  const [reading, setReading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ReceiptResponse>();
  const busy = reading || saving;
  const skipped = review?.details.filter(row => row.issues?.length).length ?? 0;
  const canSubmit = Boolean(!unavailable && review?.valid && (!skipped || excludeErrors));

  function openImport() {
    setPositions(undefined); setLinked(fixedId??"");
    setFile(undefined);
    setReview(undefined);
    setExcludeErrors(false);
    setError("");
    setResult(undefined);
    dialog.current?.showModal();
  }

  function selectFile(source: File) {
    if (working.current) return;
    setReview(undefined);
    setExcludeErrors(false);
    setError("");
    if (!source.name.toLowerCase().endsWith(".xlsx")) {
      setFile(undefined);
      setError("Chọn tệp Excel (.xlsx) theo mẫu nhập phụ tùng.");
      return;
    }
    setFile(source);
  }

  async function checkFile(corrected?:ReceiptFile) {
    if (!file || working.current || pending || unavailable) return;
    working.current = true;
    setReading(true);
    setError("");
    setReview(undefined);
    setExcludeErrors(false);
    try {
      const parsed = corrected ?? { name: file.name, ...await readWarehouseReceipt(file) };
      if (getSessionGeneration() !== generation) return;
      const invalidReference = receiptFileError(parsed);
      if (invalidReference) throw new Error(invalidReference);
      if(parsed.restockCode && !requests.some(r=>r.id===linked&&r.code===parsed.restockCode))
        throw new Error("Hãy chọn đúng phiếu "+parsed.restockCode+" trước khi nhập.");
      if (!corrected && parsed.lines.length) {
        const {positions: choices} = await api.inventory<{positions:Choice[]}>(`/warehouses/${warehouse.id}/restocks/options`);
        if (getSessionGeneration() !== generation) return;
        if (ReceiptPositions.positionIssues(parsed.lines, parsed.rowNumbers, choices).some(Boolean)) {
          setPositions({parsed, choices});
          return;
        }
      }
      const body = {...receiptBody(parsed), ...(linked?{restockId:linked}:{})};
      if (new TextEncoder().encode(JSON.stringify(body)).byteLength > 100 * 1024)
        throw new Error("Dữ liệu vượt 100 KB. Chia file thành các lô nhỏ hơn.");
      const preview = body.lines.length
        ? await api.inventory<ReceiptPreview>(`${path}/preview`, { method: "POST", body })
        : { rows: [] };
      if (getSessionGeneration() !== generation) return;
      if (preview.rows.length !== body.lines.length) throw new Error("Kết quả kiểm tra thiếu dòng. Vui lòng thử lại.");
      const details = preview.rows.map((item, index) => {
        const line = parsed.lines[index];
        const status = item.changedFields?.length ? "Cập nhật và nhập thêm" : item.status === "EXISTING" ? "Bổ sung tồn kho" : item.status === "NEW" ? "Tạo mã mới" : "Cần sửa";
        return {
          row: parsed.rowNumbers[index],
          label: [line.sku || "Mã tự sinh", item.name ?? line.name].filter(Boolean).join(" · "),
          details: [`${line.quantity} ${item.unit ?? line.unit ?? ""}`, [line.shelf, line.level, line.bin].filter(Boolean).join(" / "),
            line.standardPrice && `Giá niêm yết ${priceText(line.standardPrice)}`,
            line.costPrice && `Giá vốn ${priceText(line.costPrice)}`,
            line.compatibleModelCodes?.join(", "),
            item.changedFields?.length && `Thay đổi: ${item.changedFields.map(key => partFieldLabels[key] ?? key).join(", ")}`].filter(Boolean).join(" · "),
          status,
          issues: item.status === "INVALID" ? [item.message ?? "Kiểm tra thông tin phụ tùng."] : undefined,
        };
      });
      body.lines = body.lines.filter((_, index) => !details[index].issues);
      const valid = body.lines.length > 0;
      details.push(...parsed.errors.map((issue) => ({
        row: issue.row,
        label: issue.sku || "Phụ tùng",
        details: "",
        status: "Cần sửa",
        issues: [issue.message],
      })));
      parsed.errors.push(...preview.rows.flatMap((item, index) => item.status === "INVALID"
        ? [{row: parsed.rowNumbers[index], sku: parsed.lines[index].sku, message: item.message ?? "Kiểm tra thông tin phụ tùng."}] : []));
      setPositions(undefined);
      setReview({ file: parsed, body, valid, details: details.sort((a, b) => a.row - b.row) });
    } catch (cause) {
      if (getSessionGeneration() === generation)
        setError(cause instanceof Error ? cause.message : "Không đọc được tệp.");
    } finally {
      working.current = false;
      setReading(false);
    }
  }

  async function save() {
    if (working.current || result || (pending && pending.path !== path)) return;
    const body = !pending && canSubmit ? review?.body : undefined;
    if (!pending && !body) return;
    working.current = true;
    setSaving(true);
    setError("");
    try {
      const response = await mutation.execute<ReceiptResponse>(
        body ? { mode: "RECEIVE_BATCH", path, label: warehouse.name, body } : undefined,
      );
      if (response && generation === getSessionGeneration()) {
        setResult(response);
        if (!fixedId) onSaved();
      }
    } catch (cause) {
      if (generation === getSessionGeneration())
        setError(cause instanceof Error ? cause.message : "Không thể nhập phụ tùng.");
    } finally {
      working.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="warehouse-receipt-actions">
      <div className="ws-actions">
        <button type="button" className="ws-button" aria-haspopup="dialog"
          disabled={warehouse.status !== "ACTIVE" || Boolean(pending) || !!mutation.storageError}
          onClick={openImport}>
          <FileUp size={16} aria-hidden="true" /> {fixedId?"Nhập kho theo phiếu":"Nhập phụ tùng từ file"}
        </button>
      </div>
      {mutation.storageError && <p role="alert" className="m1-error">{mutation.storageError}</p>}
      {pending && (
        <div className="warehouse-receipt-recovery">
          <p role="status">Đang chờ xác nhận lần nhập vào {pending.label ?? "kho"}.</p>
          {pending.path === path ? (
            <button type="button" className="ws-button ws-button--secondary" disabled={busy}
              aria-haspopup="dialog" onClick={() => {
                dialog.current?.showModal();
                void save();
              }}>
              Xác nhận lại giao dịch
            </button>
          ) : (
            <Link className="ws-text-link" to={`/app/inventory/warehouses/${pending.path.split("/")[2]}`}>
              Mở kho cần xác nhận
            </Link>
          )}
        </div>
      )}
      <InventoryDialog dialogRef={dialog} title="Nhập phụ tùng từ file" context={warehouse.name}
        wide busy={busy} onClose={() => {setError(""); if(fixedId && result) onSaved()}}>
        <form className="inventory-dialog-form" onSubmit={(event) => {
          event.preventDefault();
          if (positions) return;
          if (pending || review?.valid) void save();
          else void checkFile();
        }}>
          <div className="excel-import-body">
            {positions ? <fieldset disabled={busy} style={{border:0,minWidth:0}}>
              <ReceiptPositions lines={positions.parsed.lines} numbers={positions.parsed.rowNumbers} choices={positions.choices}
                back={()=>{setPositions(undefined);setError("")}}
                onApply={lines=>void checkFile({...positions.parsed,lines,errors:[...positions.parsed.errors]})}/>
            </fieldset> : result ? <ReceiptResult result={result} file={review?.file} /> : pending ? (
              <p className="excel-import-intro">Xác nhận lại phiếu nhập đang chờ để kiểm tra kết quả.</p>
            ) : (
              <>
                {(eligible.length > 0 || unavailable) && <label>Phiếu đề xuất liên quan
                  <select disabled={busy||!!fixedId} value={linked} onChange={e=>{setLinked(e.target.value);setReview(undefined);setError("")}}>
                    <option value="">Nhập kho độc lập</option>
                    {unavailable && <option value={linked} disabled>Phiếu không còn nhận hàng</option>}
                    {eligible.map(r=><option key={r.id} value={r.id}>{r.code}</option>)}
                  </select></label>}
                {unavailable ? <p role="alert">Phiếu đã nhập kho hoặc không còn chờ phụ tùng. Vui lòng kiểm tra lại phiếu.</p> :
                  linked && <p className="excel-import-intro">Mỗi phiếu chỉ được nhập kho một lần. Hãy kiểm tra tất cả các dòng trước khi xác nhận.</p>}
                <p className="excel-import-intro">
                  Mỗi dòng cần đủ kệ, tầng và ô. Bạn có thể bổ sung vị trí khi kiểm tra file.
                  Điền ngày thực nhập và số chứng từ hoặc ghi chú ở sheet Thông tin phiếu.
                  Ở sheet Phụ tùng, mã đã có được nhập thêm vào tồn kho. Mã mới cần tên và đơn vị.
                  {" "}Cột <strong>compatibleModelCodes</strong> chứa mã model tương thích, cách nhau bằng dấu chấm phẩy
                  (ví dụ DD-AP-SHA-01; DD-AP-XIA-01). Nếu mã trùng giữa các hãng, nhập MÃ_HÃNG:MÃ_MODEL.
                  Danh sách mã đã nhập sẽ thay thế danh sách cũ.
                </p>
                <p className="excel-import-intro">
                  Nhập giá niêm yết ở <strong>standardPrice</strong> và giá vốn ở <strong>costPrice</strong> (VND).
                  Với SKU đã có, ô trống giữ nguyên dữ liệu. Thông tin mới áp dụng cho các lần sử dụng sau tại mọi kho của doanh nghiệp.
                </p>
                <label className="excel-import-file">
                  <input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                    aria-label="Chọn file Excel phụ tùng" disabled={busy}
                    onChange={(event) => {
                      const source = event.target.files?.[0];
                      event.target.value = "";
                      if (source) selectFile(source);
                    }}/>
                  <span className="ws-button ws-button--secondary" aria-hidden="true">{file ? "Đổi tệp" : "Chọn tệp"}</span>
                  <span className="excel-import-file-info">
                    <strong>{file?.name || "File Excel phụ tùng (.xlsx)"}</strong>
                    <small>Tối đa 2 MB và {receiptLimit} dòng</small>
                  </span>
                </label>
                <div className="excel-import-downloads">
                  <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={downloadTemplate}>
                    <Download size={16} aria-hidden="true" /> Tải mẫu Excel
                  </button>
                  <a className="ws-button ws-button--secondary"
                    href={`${import.meta.env.BASE_URL}templates/SERVIO-Nhap-phu-tung-demo.xlsx`} download>
                    <Download size={16} aria-hidden="true" /> Tải Excel demo
                  </a>
                </div>
                {review && (
                  <div className="warehouse-receipt-preview">
                    <ExcelImportReview rows={review.details} />
                    {skipped > 0 && (
                      <button type="button" className="ws-button ws-button--secondary"
                        onClick={() => downloadErrors(review.file, review.details)}>
                        <Download size={16} aria-hidden="true" /> Tải CSV {skipped} dòng lỗi
                      </button>
                    )}
                    {!review.valid && <p>Sửa các dòng lỗi rồi chọn lại file để nhập kho.</p>}
                    {review.valid && skipped > 0 && (
                      <label className="warehouse-receipt-check">
                        <input type="checkbox" checked={excludeErrors} onChange={(event) => setExcludeErrors(event.target.checked)} />
                        Chỉ nhập {review.body.lines.length} dòng hợp lệ, bỏ qua {skipped} dòng lỗi.
                      </label>
                    )}
                  </div>
                )}
              </>
            )}
            {busy && <p role="status">{reading ? "Đang đọc và kiểm tra file…" : "Đang ghi nhận phiếu nhập…"}</p>}
            {error && <p role="alert" className="m1-error">{error}</p>}
          </div>
          <footer className="excel-import-footer">
            <button type="button" className="ws-button ws-button--secondary" disabled={busy}
              onClick={() => dialog.current?.close()}>
              {result || pending ? "Đóng" : "Hủy"}
            </button>
            {!result && !positions && (
              <button type="submit" className="ws-button"
                disabled={busy || (!pending && (unavailable || !file || (!!review?.valid && !canSubmit)))}>
                {saving ? "Đang nhập…" : pending ? "Xác nhận lại giao dịch"
                  : reading ? "Đang kiểm tra…" : review?.valid
                    ? `Xác nhận ${review.body.lines.length} dòng hợp lệ` : "Kiểm tra danh sách"}
              </button>
            )}
          </footer>
        </form>
      </InventoryDialog>
    </div>
  );
}
