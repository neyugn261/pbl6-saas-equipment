import { useRef, useState } from "react";
import { Download } from "lucide-react";
import { api } from "../api/client";
import { getSessionGeneration } from "../auth/session";
import { errorText } from "../routes/registration-data";
import {
  downloadBlob,
  makeCsv,
  makeXlsx,
} from "../features/equipment/spreadsheet";
type Area =
  | "identity"
  | "organization"
  | "assetM2"
  | "requestsLive"
  | "workorders"
  | "inventory"
  | "maintenance";
type Column = { key: string; label: string };
function columnText(row: Record<string, unknown>, key: string) {
  const value = key
    .split(".")
    .reduce<unknown>(
      (value, field) =>
        value && typeof value === "object"
          ? (value as Record<string, unknown>)[field]
          : undefined,
      row,
    );
  return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}
export default function DirectoryExport({
  area,
  path,
  columns,
  filename,
  enrich,
}: {
  area: Area;
  path: string;
  columns: Column[];
  filename: string;
  enrich?: (
    rows: Record<string, unknown>[],
  ) => Promise<Record<string, unknown>[]>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    lock = useRef(false);
  async function run(format: "csv" | "xlsx") {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    const generation = getSessionGeneration();
    try {
      const [route, search = ""] = path.split("?"),
        query = new URLSearchParams(search);
      query.set("pageSize", "100");
      let total: number | undefined;
      const rows: Record<string, string>[] = [];
      const seen = new Set<string>();
      for (let page = 1; ; page++) {
        query.set("page", String(page));
        const response = await api[area]<{
          items: Record<string, unknown>[];
          total: number;
        }>(route + "?" + query);
        if (generation !== getSessionGeneration()) return;
        if (total !== undefined && total !== response.total)
          throw Error("Danh sách thay đổi trong lúc xuất. Hãy thử lại.");
        total = response.total;
        const items =
          enrich && response.items.length
            ? await enrich(response.items)
            : response.items;
        if (generation !== getSessionGeneration()) return;
        for (const row of items) {
          if (seen.has(String(row.id)))
            throw Error("Danh sách thay đổi trong lúc xuất. Hãy thử lại.");
          seen.add(String(row.id));
          rows.push(
            Object.fromEntries(
              columns.map((c) => [c.label, columnText(row, c.key)]),
            ),
          );
        }
        if (rows.length >= total) break;
        if (!response.items.length) throw Error("Chưa tải đủ dữ liệu để xuất.");
      }
      const headers = columns.map((x) => x.label);
      downloadBlob(
        new Blob(
          [format === "csv" ? makeCsv(headers, rows) : makeXlsx(headers, rows)],
          {
            type:
              format === "csv"
                ? "text/csv;charset=utf-8"
                : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ),
        filename + "." + format,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="directory-export">
      <button
        className="ws-button ws-button--secondary"
        disabled={busy}
        onClick={() => void run("csv")}
      >
        <Download size={16} />
        {busy ? "Đang xuất…" : "CSV"}
      </button>
      <button
        className="ws-button ws-button--secondary"
        disabled={busy}
        onClick={() => void run("xlsx")}
      >
        Excel
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
