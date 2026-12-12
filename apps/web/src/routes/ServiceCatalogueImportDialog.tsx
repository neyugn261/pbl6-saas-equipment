import "../features/equipment/excel-import.css";
import { useRef, useState } from "react";
import { AdminDialog } from "./administration-ui";
import { api } from "../api/client";
import { getSessionGeneration, useSession } from "../auth/session";
import { catalogueDemoWorkbook } from "../features/equipment/catalogue-demo";
import { errorText } from "./registration-data";
import { catalogueImportRows } from "../features/equipment/service-catalogue-file";
import {
  downloadBlob,
  makeXlsxWorkbook,
  parseXlsxWorkbook,
} from "../features/equipment/spreadsheet";
import {
  ServiceCatalogueImportResult,
  type CatalogueImportResult,
} from "./ServiceCatalogueImportResult";
function download() {
  downloadBlob(
    new Blob([makeXlsxWorkbook(catalogueDemoWorkbook()) as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
    "SERVIO-01-Model-moi-va-bao-hanh-demo.xlsx",
  );
}
export function ServiceCatalogueImportDialog({
  close,
  onImported,
}: {
  close: () => void;
  onImported: () => void;
}) {
  const { profile } = useSession();
  const canWrite = !!profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const [busy, setBusy] = useState(false),
    [activeAction, setActiveAction] = useState(""),
    [feedbackAction, setFeedbackAction] = useState(""),
    [error, setError] = useState("");
  const [fileName, setFileName] = useState("");
  const [rows, setRows] = useState<ReturnType<
    typeof catalogueImportRows
  > | null>(null);
  const [check, setCheck] = useState<{
    valid: boolean;
    count: number;
    errors: { row: number; message: string }[];
  } | null>(null);

  const [importResult, setImportResult] =
    useState<CatalogueImportResult | null>(null);
  const guard = useRef(false),
    readSequence = useRef(0),
    generation = getSessionGeneration();
  async function action(work: () => Promise<void>, kind = "save") {
    if (guard.current) return;
    guard.current = true;
    setBusy(true);
    setActiveAction(kind);
    setFeedbackAction(kind);
    setError("");
    try {
      await work();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      guard.current = false;
      if (generation === getSessionGeneration()) {
        setBusy(false);
        setActiveAction("");
      }
    }
  }
  async function read(file: File) {
    const sequence = ++readSequence.current;
    setRows(null);
    setCheck(null);
    setImportResult(null);
    setFileName(file.name);
    setFeedbackAction("read");
    setError("");
    if (!file.name.toLowerCase().endsWith(".xlsx") || file.size > 5000000) {
      setError("Chọn file XLSX tối đa 5 MB.");
      return;
    }
    await action(async () => {
      const parsed = catalogueImportRows(await parseXlsxWorkbook(file));
      if (
        sequence !== readSequence.current ||
        generation !== getSessionGeneration()
      )
        return;
      setRows(parsed);
      const result = await api.assetM2<NonNullable<typeof check>>(
        "/service-catalogue/preview",
        { method: "POST", body: { rows: parsed } },
      );
      if (
        sequence === readSequence.current &&
        generation === getSessionGeneration()
      )
        setCheck(result);
    }, "read");
  }

  return (
    <AdminDialog
      title="Nhập model và bảo hành"
      close={close}
      busy={busy}
      className="excel-import-dialog"
    >
      <div className="excel-import-body">
        {!importResult && <>
        <p className="excel-import-intro">File gồm hãng, loại, model và chính sách bảo hành. Chưa cần serial hoặc thông tin khách hàng.</p>
        <label className="excel-import-file">
          <input type="file" aria-label="Chọn file Excel" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy || !canWrite} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''; if (file) void read(file);
          }} />
          <span className="ws-button ws-button--secondary" aria-hidden="true">{fileName ? 'Đổi tệp' : 'Chọn tệp'}</span>
          <span className="excel-import-file-info"><strong>{fileName || 'File Excel model và bảo hành (.xlsx)'}</strong><small>Tối đa 5 MB và 2.000 dòng</small></span>
        </label>
        <div className="excel-import-downloads"><button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={download}>Tải file bảo hành model</button></div>
        </>}
        <>
          {busy && ["read", "import"].includes(activeAction) && (
            <p className="service-catalogue-feedback" role="status">
              {activeAction === "read"
                ? "Đang đọc file và kiểm tra danh mục…"
                : "Đang nhập danh mục, vui lòng chờ kết quả…"}
            </p>
          )}
        </>
        {error && ["read", "import"].includes(feedbackAction) && (
          <p className="m1-error" role="alert">
            {error}
          </p>
        )}
        {check && (
          <>
            <p role="status">
              {check.count} model ·{" "}
              {check.valid
                ? "Đủ điều kiện nhập"
                : `${check.errors.length} lỗi cần sửa`}
            </p>
            {check.errors.length > 0 && (
              <details className="service-catalogue-result" open>
                <summary>{check.errors.length} dòng cần sửa</summary>
                <ul>
                  {check.errors.map((item, index) => (
                    <li key={index}>
                      Dòng {item.row}: {item.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </>
        )}
        {importResult && (
          <ServiceCatalogueImportResult
            result={importResult}
            fileName={fileName}
          />
        )}
      </div>
      <footer className="excel-import-footer">
        <button
          type="button"
          className="ws-button ws-button--secondary"
          disabled={busy}
          onClick={close}
        >
          {importResult ? "Đóng" : "Hủy"}
        </button>
        {!importResult && (
          <>
            <button
              type="button"
              className="ws-button"
              disabled={!check?.valid || busy || !rows || !canWrite}
              onClick={() =>
                void action(async () => {
                  const result = await api.assetM2<CatalogueImportResult>(
                    "/service-catalogue/import",
                    {
                      method: "POST",
                      body: { rows },
                    },
                  );
                  if (generation !== getSessionGeneration()) return;
                  onImported();
                  setImportResult(result);
                  setRows(null);
                  setCheck(null);
                }, "import")
              }
            >
              {activeAction === "import" ? "Đang nhập…" : "Nhập danh mục"}
            </button>
          </>
        )}
      </footer>
    </AdminDialog>
  );
}
