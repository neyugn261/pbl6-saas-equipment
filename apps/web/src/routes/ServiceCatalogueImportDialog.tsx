import "../features/equipment/excel-import.css";
import { useRef, useState } from "react";
import { AdminDialog } from "./administration-ui";
import { api } from "../api/client";
import { getSessionGeneration, useSession } from "../auth/session";
import { catalogueDemoWorkbook } from "../features/equipment/catalogue-demo";
import { ExcelImportReview, type ExcelReviewRow } from "../features/equipment/ExcelImportReview";
import { errorText } from "./registration-data";
import { catalogueImportRows } from "../features/equipment/service-catalogue-file";
import {
  downloadBlob,
  makeXlsxWorkbook,
  parseXlsxWorkbook,
  workbookSourceRow,
} from "../features/equipment/spreadsheet";
import {
  ServiceCatalogueImportResult,
  type CatalogueImportResult,
} from "./ServiceCatalogueImportResult";

type CatalogueRows = ReturnType<typeof catalogueImportRows>;
type CatalogueCheck = { valid: boolean; count: number; errors: { row: number; message: string }[] };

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
  const generation = getSessionGeneration();
  const canWrite = !!profile?.roles.some((role) =>
    ["TENANT_ADMIN", "SERVICE_MANAGER"].includes(role),
  );
  const [active, setActive] = useState<"check" | "import">();
  const [error, setError] = useState("");
  const [file, setFile] = useState<File>();
  const [review, setReview] = useState<{ valid: boolean; rows: CatalogueRows; details: ExcelReviewRow[] }>();
  const [importResult, setImportResult] = useState<CatalogueImportResult>();
  const guard = useRef(false);
  const busy = Boolean(active);

  async function action(kind: "check" | "import", work: () => Promise<void>) {
    if (guard.current || !canWrite) return;
    guard.current = true;
    setActive(kind);
    setError("");
    try {
      await work();
    } catch (cause) {
      if (generation === getSessionGeneration()) setError(errorText(cause));
    } finally {
      guard.current = false;
      setActive(undefined);
    }
  }

  function selectFile(source: File) {
    if (guard.current) return;
    setReview(undefined);
    setError("");
    if (!source.name.toLowerCase().endsWith(".xlsx") || source.size > 5000000) {
      setFile(undefined);
      setError("Chọn file XLSX tối đa 5 MB.");
      return;
    }
    setFile(source);
  }

  async function checkFile() {
    if (!file) return;
    await action("check", async () => {
      setReview(undefined);
      const workbook = await parseXlsxWorkbook(file);
      if (generation !== getSessionGeneration()) return;
      const rows = catalogueImportRows(workbook);
      const check = await api.assetM2<CatalogueCheck>("/service-catalogue/preview", {
        method: "POST", body: { rows },
      });
      if (generation !== getSessionGeneration()) return;
      const errors = new Map<number, string[]>();
      for (const issue of check.errors)
        errors.set(issue.row, [...(errors.get(issue.row) ?? []), issue.message]);
      const source = workbook["Model và bảo hành"];
      const details = rows.map((row, index) => {
        const issues = errors.get(index + 2);
        const entry = source?.[index];
        const line = entry ? workbookSourceRow(entry, index) : index + 2;
        return {
          row: line,
          label: [entry?.modelCode, entry?.modelName].filter(Boolean).join(" · ") || `Model dòng ${line}`,
          details: `Bảo hành ${row.policyCode} · Phiên bản ${row.policyVersion}`,
          status: issues?.length ? "Cần sửa" : "Hợp lệ",
          issues,
        };
      });
      setReview({ valid: check.valid, rows, details });
    });
  }

  async function importFile() {
    if (!review?.valid) return;
    await action("import", async () => {
      const result = await api.assetM2<CatalogueImportResult>("/service-catalogue/import", {
        method: "POST", body: { rows: review.rows },
      });
      if (generation !== getSessionGeneration()) return;
      setImportResult(result);
      setReview(undefined);
      onImported();
    });
  }

  return (
    <AdminDialog title="Nhập model và bảo hành" close={close} busy={busy} className="excel-import-dialog">
      <div className="excel-import-body">
        {!importResult && (
          <>
            <p className="excel-import-intro">File gồm hãng, loại, model và chính sách bảo hành.</p>
            <label className="excel-import-file">
              <input type="file" aria-label="Chọn file Excel"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={busy || !canWrite} onChange={(event) => {
                  const source = event.target.files?.[0];
                  event.target.value = "";
                  if (source) selectFile(source);
                }} />
              <span className="ws-button ws-button--secondary" aria-hidden="true">{file ? "Đổi tệp" : "Chọn tệp"}</span>
              <span className="excel-import-file-info">
                <strong>{file?.name || "File Excel model và bảo hành (.xlsx)"}</strong>
                <small>Tối đa 5 MB và 2.000 dòng</small>
              </span>
            </label>
            <div className="excel-import-downloads">
              <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={download}>
                Tải file bảo hành model
              </button>
            </div>
          </>
        )}
        {active && <p role="status">{active === "check" ? "Đang kiểm tra danh sách…" : "Đang nhập danh mục…"}</p>}
        {error && <p className="m1-error" role="alert">{error}</p>}
        {review && (
          <>
            <ExcelImportReview rows={review.details} />
            {!review.valid && <p>Sửa các dòng lỗi rồi chọn lại file để nhập danh mục.</p>}
          </>
        )}
        {importResult && <ServiceCatalogueImportResult result={importResult} fileName={file?.name ?? ""} />}
      </div>
      <footer className="excel-import-footer">
        <button type="button" className="ws-button ws-button--secondary" disabled={busy} onClick={close}>
          {importResult ? "Đóng" : "Hủy"}
        </button>
        {!importResult && (review?.valid ? (
          <button type="button" className="ws-button" disabled={busy} onClick={() => void importFile()}>
            {active === "import" ? "Đang nhập…" : `Xác nhận ${review.rows.length} dòng hợp lệ`}
          </button>
        ) : (
          <button type="button" className="ws-button" disabled={busy || !file || !canWrite} onClick={() => void checkFile()}>
            {active === "check" ? "Đang kiểm tra…" : "Kiểm tra danh sách"}
          </button>
        ))}
      </footer>
    </AdminDialog>
  );
}
